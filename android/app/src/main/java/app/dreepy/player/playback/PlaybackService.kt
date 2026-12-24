package app.dreepy.player.playback

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.VolumeProvider
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import app.dreepy.player.AppGraph
import app.dreepy.player.DreepyApp
import app.dreepy.player.MainActivity
import app.dreepy.player.R
import app.dreepy.player.library.Song
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlin.math.abs

/**
 * The media session and its notification, in a foreground service so playback goes on in the background. It starts when a song
 * first plays (the app is in front then) and stays, paused too, until the queue is empty, the notification is swiped away or the
 * app is: Android would not let it start again from the background, and playback from there needs it. Main thread.
 */
class PlaybackService : Service() {
    private val graph: AppGraph by lazy { (application as DreepyApp).graph }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private lateinit var session: MediaSession
    private lateinit var awake: PowerManager.WakeLock
    private var watching: Job? = null
    private var playing = false
    private var cover: Bitmap? = null
    private var coverOf: Long? = null
    private var shown: String? = null
    private var reportedSec = 0.0
    private var reportedAt = 0L
    private var provider: VolumeProvider? = null

    private val noisy = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            // headphones unplugged or out of range: not on the speaker. A DAC our USB output takes is announced the same way,
            // and that output pauses by itself when its DAC leaves
            if ((graph.player as? PlayerImpl)?.external != true) graph.player.pause()
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val channel = NotificationChannel(CHANNEL, "Playback", NotificationManager.IMPORTANCE_LOW)
        channel.setShowBadge(false)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)

        session = MediaSession(this, "Dreepy")
        session.setSessionActivity(open())
        session.setCallback(object : MediaSession.Callback() {
            override fun onPlay() = graph.player.resume()
            override fun onPause() = graph.player.pause()
            override fun onStop() = graph.player.pause()
            override fun onSkipToNext() = graph.player.next()
            override fun onSkipToPrevious() = graph.player.prev()
            override fun onSeekTo(pos: Long) = graph.player.seek(pos / 1000.0)
        })
        session.isActive = true

        awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Dreepy:playback")
        awake.setReferenceCounted(false)
        ContextCompat.registerReceiver(this, noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    @SuppressLint("InlinedApi") // ServiceCompat leaves the type out before Android 10
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) { // a button of the notification
            "previous" -> graph.player.prev()
            "play" -> graph.player.resume()
            "pause" -> graph.player.pause()
            "next" -> graph.player.next()
            DISMISS -> {
                graph.player.pause()
                stop()
                return START_NOT_STICKY
            }
        }
        // startForegroundService demands this, also when there is nothing left to play
        try {
            ServiceCompat.startForeground(this, ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        } catch (e: IllegalStateException) {
            Log.w("Dreepy", "not in the foreground", e)
            stop()
            return START_NOT_STICKY
        } catch (e: SecurityException) {
            Log.w("Dreepy", "not in the foreground", e)
            stop()
            return START_NOT_STICKY
        }
        if (graph.player.state.value.current == null) stop() else watch()
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        graph.player.pause() // swiped out of the recent apps
        stop()
    }

    override fun onDestroy() {
        scope.cancel()
        unregisterReceiver(noisy)
        awake.release()
        session.release()
        super.onDestroy()
    }

    private fun watch() {
        if (watching?.isActive == true) return
        watching = scope.launch {
            launch {
                graph.player.state.collect { s ->
                    if (s.current == null) stop() else show(s)
                }
            }
            launch {
                graph.player.position.collect { p ->
                    // the session moves the position by itself: only a jump needs telling
                    val expected = reportedSec + if (playing) (SystemClock.elapsedRealtime() - reportedAt) / 1000.0 else 0.0
                    if (abs(p.timeSec - expected) > 1.5) graph.player.state.value.let { if (it.current != null) playbackState(it) }
                }
            }
            launch {
                graph.player.state.map { it.current }.distinctUntilChanged { a, b -> a?.id == b?.id }.collectLatest { song ->
                    cover = song?.let { graph.library.cover(it, 512) }
                    coverOf = song?.id
                    graph.player.state.value.let { if (it.current != null) show(it) }
                }
            }
            launch { graph.usb.remoteVolume.collect(::volumeRoute) }
        }
    }

    private fun stop() {
        watching?.cancel()
        watching = null
        playing = false
        awake.release()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    /** The volume keys and the system's slider go to the DAC while it has a volume of its own, else to the phone as ever. */
    private fun volumeRoute(to: RemoteVolume?) {
        if (to == null) {
            provider = null
            session.setPlaybackToLocal(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build())
            return
        }
        val p = object : VolumeProvider(VOLUME_CONTROL_ABSOLUTE, to.max, to.current()) {
            override fun onSetVolumeTo(volume: Int) {
                to.set(volume)
                currentVolume = to.current()
            }

            override fun onAdjustVolume(direction: Int) {
                if (direction != 0) {
                    to.step(Integer.signum(direction))
                    currentVolume = to.current()
                }
            }
        }
        provider = p
        session.setPlaybackToRemote(p)
    }

    @SuppressLint("MissingPermission", "NotificationPermission") // media session notifications need no POST_NOTIFICATIONS
    private fun show(state: PlayerState) {
        val was = playing
        playing = state.playing || state.loading
        if (playing) awake.acquire() else if (was) awake.acquire(LINGER_MS)
        provider?.let { p -> graph.usb.remoteVolume.value?.let { p.currentVolume = it.current() } }
        metadata(state.current!!)
        playbackState(state)
        getSystemService(NotificationManager::class.java).notify(ID, notification())
    }

    private fun metadata(song: Song) {
        val art = cover.takeIf { coverOf == song.id }
        val duration = graph.player.position.value.durationSec
        // only when it changed: the picture is large
        val key = "${song.id}\n${song.title}\n${song.artist}\n${song.album}\n$duration\n${art != null}"
        if (key == shown) return
        shown = key
        val m = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, song.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, song.artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, song.album)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, if (duration > 0) Math.round(duration * 1000) else -1)
        if (art != null) m.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art)
        session.setMetadata(m.build())
    }

    private fun playbackState(state: PlayerState) {
        reportedSec = graph.player.position.value.timeSec
        reportedAt = SystemClock.elapsedRealtime()
        val actions = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_STOP or
            PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SEEK_TO
        session.setPlaybackState(
            PlaybackState.Builder()
                .setActions(actions)
                .setState(
                    if (state.playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
                    Math.round(reportedSec * 1000), if (state.playing) 1f else 0f, reportedAt,
                )
                .build(),
        )
    }

    // the buttons here are for Android 8 to 12; from 13 the system takes them from the session's PlaybackState
    private fun notification(): Notification {
        val state = graph.player.state.value
        val song = state.current
        val buttons = listOf(
            button(android.R.drawable.ic_media_previous, "Previous", "previous"),
            if (state.playing) button(android.R.drawable.ic_media_pause, "Pause", "pause")
            else button(android.R.drawable.ic_media_play, "Play", "play"),
            button(android.R.drawable.ic_media_next, "Next", "next"),
        )
        val builder = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(song?.title ?: "Dreepy")
            .setContentText(song?.artist)
            .setSubText(song?.album?.ifEmpty { null })
            .setLargeIcon(cover.takeIf { coverOf == song?.id })
            .setContentIntent(open())
            .setDeleteIntent(command(DISMISS))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setShowWhen(false)
            .setOnlyAlertOnce(true)
            .setOngoing(state.playing)
            .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1, 2))
        buttons.forEach(builder::addAction)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        return builder.build()
    }

    private fun button(icon: Int, title: String, command: String) =
        Notification.Action.Builder(Icon.createWithResource(this, icon), title, command(command)).build()

    private fun command(command: String): PendingIntent = PendingIntent.getService(
        this, 0, Intent(this, PlaybackService::class.java).setAction(command), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun open(): PendingIntent = PendingIntent.getActivity(
        this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE,
    )

    private companion object {
        const val CHANNEL = "playback"
        const val DISMISS = "dismiss"
        const val ID = 1
        /** How long the CPU is kept awake after a pause: a song change reads as one. */
        const val LINGER_MS = 60_000L
    }
}
