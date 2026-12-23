package app.dreepy.player;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.VolumeProvider;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/**
 * The media session and its notification, in a foreground service so the page keeps playing in the background.
 * It starts when a song first plays (the app is in front then) and stays, paused too, until the queue is empty, the
 * notification is swiped away or the app is: Android would not let it start again from the background, and playback
 * from there needs it (a resume from the lock screen or a headset, the next song).
 *
 * No audio focus here: the WebView takes it for the page's audio, and a second request from the app would take it
 * from the WebView, which would then pause itself. Everything runs on the main thread.
 */
public class PlaybackService extends Service {

    /** Where the buttons go: the page's action handlers. */
    interface Page {
        /** seekTime in seconds, for "seekto"; else -1. */
        void send(String action, double seekTime);
    }

    /** The USB DAC's volume, while our driver has it (UsbOutputPlugin). */
    interface Remote {
        int max();

        int current();

        void set(int index);

        void step(int direction);
    }

    /** What the page says is playing. */
    static final class Now {
        String state = "none", title = "", artist = "", album = "", art = "";
        double duration = -1, position, rate;
        final Set<String> actions = new HashSet<>();
        final long at = SystemClock.elapsedRealtime(); // when the position was read
    }

    private static final String TAG = "Dreepy";
    private static final String CHANNEL = "playback";
    private static final String DISMISS = "dismiss";
    private static final int ID = 1;
    /** How long the CPU is kept awake after a pause: a song change reads as one. */
    private static final long LINGER_MS = 60_000;

    static Page page;
    private static Remote remote;
    private VolumeProvider provider;
    private static Now now = new Now();
    private static Bitmap picture;
    private static String pictureKey = "";
    private static PlaybackService running;

    private MediaSession session;
    private PowerManager.WakeLock awake;
    private boolean playing;
    private String shown; // the metadata the session has

    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            // headphones unplugged or out of range: not on the speaker. A DAC our USB driver takes is announced the same way
            if (!UsbOutputPlugin.driving()) send("pause", -1);
        }
    };

    static void update(Context context, Now next) {
        now = next;
        sync(context);
    }

    static void remote(Remote next) {
        remote = next;
        if (running != null) running.volumeRoute();
    }

    static void volumeChanged() {
        if (remote != null && running != null && running.provider != null) running.provider.setCurrentVolume(remote.current());
    }

    /** The volume keys and the system's slider go to the DAC while it has a volume of its own, else to the phone as ever. */
    private void volumeRoute() {
        Remote to = remote;
        if (to == null) {
            provider = null;
            session.setPlaybackToLocal(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build());
            return;
        }
        provider = new VolumeProvider(VolumeProvider.VOLUME_CONTROL_ABSOLUTE, to.max(), to.current()) {
            @Override
            public void onSetVolumeTo(int volume) {
                to.set(volume);
            }

            @Override
            public void onAdjustVolume(int direction) {
                if (direction != 0) to.step(Integer.signum(direction));
            }
        };
        session.setPlaybackToRemote(provider);
    }

    static void artwork(String key, Bitmap bitmap) {
        pictureKey = key;
        picture = bitmap;
        if (running != null) running.show();
    }

    static void sync(Context context) {
        if (running != null) {
            if (now.state.equals("none")) running.stop();
            else running.show();
        } else if (now.state.equals("playing")) {
            try {
                context.startForegroundService(new Intent(context, PlaybackService.class));
            } catch (IllegalStateException | SecurityException e) {
                Log.w(TAG, "playback service not started", e); // in the background: again on the next change
            }
        }
    }

    /** The page is gone. */
    static void end() {
        now = new Now();
        picture = null;
        pictureKey = "";
        if (running != null) running.stop();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Playback", NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);

        session = new MediaSession(this, TAG);
        session.setSessionActivity(open());
        session.setCallback(
            new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    send("play", -1);
                }

                @Override
                public void onPause() {
                    send("pause", -1);
                }

                @Override
                public void onStop() {
                    send("stop", -1);
                }

                @Override
                public void onSkipToNext() {
                    send("nexttrack", -1);
                }

                @Override
                public void onSkipToPrevious() {
                    send("previoustrack", -1);
                }

                @Override
                public void onSeekTo(long ms) {
                    send("seekto", ms / 1000.0);
                }

                @Override
                public void onRewind() {
                    send("seekbackward", -1);
                }

                @Override
                public void onFastForward() {
                    send("seekforward", -1);
                }
            }
        );
        session.setActive(true);
        if (remote != null) volumeRoute();

        awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Dreepy:playback");
        awake.setReferenceCounted(false);
        ContextCompat.registerReceiver(this, noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    @SuppressLint("InlinedApi") // ServiceCompat leaves the type out before Android 10
    public int onStartCommand(Intent intent, int flags, int startId) {
        String command = intent == null ? null : intent.getAction();
        if (command != null) { // a button of the notification
            if (command.equals(DISMISS)) {
                send("pause", -1);
                stop();
            } else {
                send(command, -1);
                if (running == null) stopSelf(); // left over from a service that is gone
            }
            return START_NOT_STICKY;
        }
        running = this;
        // startForegroundService demands this, also when there is nothing left to play
        try {
            apply();
            ServiceCompat.startForeground(this, ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } catch (IllegalStateException | SecurityException e) {
            Log.w(TAG, "not in the foreground", e);
            stop();
            return START_NOT_STICKY;
        }
        if (now.state.equals("none")) stop();
        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        end(); // swiped out of the recent apps
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (running == this) running = null;
        unregisterReceiver(noisy);
        awake.release();
        session.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void stop() {
        if (running == this) running = null;
        playing = false;
        awake.release();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void send(String action, double seekTime) {
        if (page == null) stop();
        else page.send(action, seekTime);
    }

    @SuppressLint({"MissingPermission", "NotificationPermission"}) // media session notifications need no POST_NOTIFICATIONS
    private void show() {
        apply();
        getSystemService(NotificationManager.class).notify(ID, notification());
    }

    @SuppressLint("WakelockTimeout") // held as long as the music plays
    private void apply() {
        boolean was = playing;
        playing = now.state.equals("playing");
        if (playing) awake.acquire();
        else if (was) awake.acquire(LINGER_MS);

        // only when it changed: the picture is large
        String key = now.title + '\n' + now.artist + '\n' + now.album + '\n' + now.duration + '\n' + now.art + '\n' + (cover() != null);
        if (!Objects.equals(key, shown)) {
            shown = key;
            MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, now.title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, now.artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, now.album)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, now.duration < 0 ? -1 : Math.round(now.duration * 1000));
            if (cover() != null) metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover());
            session.setMetadata(metadata.build());
        }

        long actions = 0;
        if (now.actions.contains("play")) actions |= PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PLAY_PAUSE;
        if (now.actions.contains("pause")) actions |= PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE;
        if (now.actions.contains("stop")) actions |= PlaybackState.ACTION_STOP;
        if (now.actions.contains("previoustrack")) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
        if (now.actions.contains("nexttrack")) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
        if (now.actions.contains("seekto")) actions |= PlaybackState.ACTION_SEEK_TO;
        if (now.actions.contains("seekbackward")) actions |= PlaybackState.ACTION_REWIND;
        if (now.actions.contains("seekforward")) actions |= PlaybackState.ACTION_FAST_FORWARD;
        session.setPlaybackState(
            new PlaybackState.Builder()
                .setActions(actions)
                .setState(
                    playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                    Math.round(now.position * 1000),
                    (float) now.rate,
                    now.at
                )
                .build()
        );
    }

    private static Bitmap cover() {
        return pictureKey.equals(now.art) ? picture : null;
    }

    // the buttons here are for Android 8 to 12; from 13 the system takes them from the session's PlaybackState
    private Notification notification() {
        List<Notification.Action> buttons = new ArrayList<>();
        if (now.actions.contains("previoustrack")) buttons.add(button(android.R.drawable.ic_media_previous, "Previous", "previoustrack"));
        buttons.add(
            playing
                ? button(android.R.drawable.ic_media_pause, "Pause", "pause")
                : button(android.R.drawable.ic_media_play, "Play", "play")
        );
        if (now.actions.contains("nexttrack")) buttons.add(button(android.R.drawable.ic_media_next, "Next", "nexttrack"));
        int[] compact = new int[buttons.size()];
        for (int i = 0; i < compact.length; i++) compact[i] = i;

        Notification.Builder builder = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(now.title)
            .setContentText(now.artist)
            .setSubText(now.album.isEmpty() ? null : now.album)
            .setLargeIcon(cover())
            .setContentIntent(open())
            .setDeleteIntent(command(DISMISS))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setShowWhen(false)
            .setOnlyAlertOnce(true)
            .setOngoing(playing)
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(compact));
        for (Notification.Action b : buttons) builder.addAction(b);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return builder.build();
    }

    private Notification.Action button(int icon, String title, String command) {
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), title, command(command)).build();
    }

    private PendingIntent command(String command) {
        Intent intent = new Intent(this, PlaybackService.class).setAction(command);
        return PendingIntent.getService(this, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private PendingIntent open() {
        Intent intent = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }
}
