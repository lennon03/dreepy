package app.dreepy.player;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The phone's media volume, for the page's volume boost (web/android/shims/volume.ts). Read only: nothing here sets it. */
@CapacitorPlugin(name = "PhoneVolume")
public class PhoneVolumePlugin extends Plugin {

    private final Handler main = new Handler(Looper.getMainLooper());
    private AudioManager audio;
    private String last;

    private final Runnable emit = () -> {
        JSObject v = volume();
        if (v.toString().equals(last)) return;
        last = v.toString();
        notifyListeners("change", v);
    };

    // a new route has its own volume, and Android may not use it yet when it says so: look again a little later
    private void changed() {
        main.post(emit);
        main.postDelayed(emit, 500);
    }

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            changed();
        }
    };

    private final AudioDeviceCallback devices = new AudioDeviceCallback() {
        @Override
        public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
            changed();
        }

        @Override
        public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
            changed();
        }
    };

    @Override
    public void load() {
        audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        // not in the SDK, but Android has sent these for every volume and route change for years
        IntentFilter filter = new IntentFilter("android.media.VOLUME_CHANGED_ACTION");
        filter.addAction("android.media.STREAM_MUTE_CHANGED_ACTION");
        filter.addAction("android.media.STREAM_DEVICES_CHANGED_ACTION");
        ContextCompat.registerReceiver(getContext(), receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        audio.registerAudioDeviceCallback(devices, main);
    }

    @Override
    protected void handleOnResume() {
        if (audio != null) changed();
    }

    @Override
    protected void handleOnDestroy() {
        if (audio == null) return;
        main.removeCallbacks(emit);
        getContext().unregisterReceiver(receiver);
        audio.unregisterAudioDeviceCallback(devices);
    }

    @PluginMethod
    public void read(PluginCall call) {
        call.resolve(volume());
    }

    /** shared/types.ts WindowsVolume. */
    private JSObject volume() {
        int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        int index = audio.getStreamVolume(AudioManager.STREAM_MUSIC);
        int device = output();
        boolean muted = index == 0 || audio.isStreamMute(AudioManager.STREAM_MUSIC);
        double floor = db(1, max, device);
        JSObject v = new JSObject();
        v.put("available", max > 0);
        v.put("db", muted ? floor : db(index, max, device));
        v.put("scalar", max > 0 ? (double) index / max : 0);
        v.put("muted", muted);
        v.put("minDb", floor);
        v.put("maxDb", db(max, max, device));
        return v;
    }

    private double db(int index, int max, int device) {
        if (Build.VERSION.SDK_INT >= 28) {
            try {
                float db = audio.getStreamVolumeDb(AudioManager.STREAM_MUSIC, index, device);
                if (!Float.isNaN(db) && !Float.isInfinite(db)) return Math.max(db, -100);
            } catch (IllegalArgumentException e) {
                // a device Android has no curve for
            }
        }
        return curve(max > 0 ? 100.0 * index / max : 0);
    }

    /** Close to AOSP's default media curve (share of the steps in %, dB). */
    private static double curve(double at) {
        double[][] p = {{1, -58}, {20, -40}, {60, -17}, {100, 0}};
        if (at <= p[0][0]) return p[0][1];
        for (int i = 1; i < p.length; i++) {
            if (at <= p[i][0]) return p[i - 1][1] + (p[i][1] - p[i - 1][1]) * (at - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
        }
        return 0;
    }

    /** The type of the device that media plays on. */
    private int output() {
        if (Build.VERSION.SDK_INT >= 33) {
            AudioAttributes media = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build();
            var routed = audio.getAudioDevicesForAttributes(media);
            if (!routed.isEmpty()) return routed.get(0).getType();
        }
        // before Android 13 it cannot be asked: the order Android itself prefers
        int[] order = {
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE
        };
        AudioDeviceInfo[] outputs = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
        for (int type : order) {
            for (AudioDeviceInfo d : outputs) if (d.getType() == type) return type;
        }
        return AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
    }
}
