package app.dreepy.player;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioMixerAttributes;
import android.media.AudioTrack;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import androidx.annotation.RequiresApi;
import androidx.core.content.ContextCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import app.dreepy.player.usb.Formats;
import app.dreepy.player.usb.MixerOutput;
import app.dreepy.player.usb.Pcm;
import app.dreepy.player.usb.Stream;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The app's sound on a USB DAC, not resampled, mixed or turned down by Android (web/android/usb). The page's processed audio arrives as
 * float stereo through the "dreepyPcm" message object, at the song's own rate; the commands come the same way, so they keep their order.
 * Everything here runs on the main thread.
 */
@CapacitorPlugin(name = "UsbOutput")
public class UsbOutputPlugin extends Plugin {

    private static final String TAG = "Dreepy";

    private final Handler main = new Handler(Looper.getMainLooper());
    private AudioManager audio;
    private boolean binary; // the WebView can send us ArrayBuffers
    private Open open;
    private JavaScriptReplyProxy page;
    private float[] floats = new float[0];
    private byte[] pcm = new byte[0];

    /** The output that is open. */
    private static final class Open {
        Stream stream;
        AudioTrack track;
        AudioDeviceInfo device;
        AudioMixerAttributes mixer; // Android 14 route only
        int rate, bits, sourceBits;
        volatile boolean confirmed;
    }

    private final AudioDeviceCallback devices = new AudioDeviceCallback() {
        @Override
        public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
            if (anyUsb(added)) notifyListeners("devices", new JSObject());
        }

        @Override
        public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
            for (AudioDeviceInfo d : removed) {
                if (open != null && d.getId() == open.device.getId()) lost("The DAC was unplugged");
            }
            if (anyUsb(removed)) notifyListeners("devices", new JSObject());
        }
    };

    // sent before Android moves the sound elsewhere: stop at once. The page is paused by PlaybackService.
    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (open != null) open.stream.pause();
        }
    };

    @Override
    public void load() {
        audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        audio.registerAudioDeviceCallback(devices, main);
        ContextCompat.registerReceiver(getContext(), noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED);
        // before the page loads (Capacitor loads plugins first), for the object to be there
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)) {
            String origin = bridge.getScheme() + "://" + bridge.getHost();
            WebViewCompat.addWebMessageListener(bridge.getWebView(), "dreepyPcm", Set.of(origin), (view, message, source, mainFrame, reply) -> {
                if (!mainFrame) return;
                page = reply;
                heard(message);
            });
            binary = true;
        }
    }

    @Override
    protected void handleOnDestroy() {
        close();
        audio.unregisterAudioDeviceCallback(devices);
        getContext().unregisterReceiver(noisy);
    }

    private void heard(WebMessageCompat message) {
        if (open == null) return;
        Stream stream = open.stream;
        if (message.getType() == WebMessageCompat.TYPE_ARRAY_BUFFER) {
            byte[] data = message.getArrayBuffer();
            int count = data.length / 4;
            if (floats.length < count) floats = new float[count];
            if (pcm.length < count * 4) pcm = new byte[count * 4];
            ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(floats, 0, count);
            int length = Pcm.convert(floats, count, pcm, open.bits, open.sourceBits);
            say("q:" + stream.push(pcm, length));
            return;
        }
        String command = message.getData();
        if (command == null) return;
        if (command.equals("play")) stream.play();
        else if (command.equals("pause")) stream.pause();
        else if (command.equals("flush")) stream.flush();
        else if (command.equals("drain")) stream.drain();
        else if (command.startsWith("wake:")) stream.wake(Integer.parseInt(command.substring(5)));
    }

    private void say(String text) {
        if (page != null) page.postMessage(text);
    }

    /** {sdk, problem?, devices: [{name, formats: [{rate, bits}]}]} */
    @PluginMethod
    public void devices(PluginCall call) {
        main.post(() -> {
            JSObject result = new JSObject().put("sdk", Build.VERSION.SDK_INT);
            JSArray list = new JSArray();
            result.put("devices", list);
            String problem = unsupported();
            if (problem != null) result.put("problem", problem);
            for (AudioDeviceInfo device : usb()) {
                JSArray formats = new JSArray();
                if (Build.VERSION.SDK_INT >= 34) {
                    for (Formats.Format f : offered(device).keySet()) formats.put(new JSObject().put("rate", f.rate).put("bits", f.bits));
                }
                list.put(new JSObject().put("name", name(device)).put("formats", formats));
            }
            call.resolve(result);
        });
    }

    /** {device?, rate, sourceBits} -> {ok: true, ...status} or {ok: false, reason}. sourceBits: 0 for a file without integer samples. */
    @PluginMethod
    public void open(PluginCall call) {
        String wanted = call.getString("device");
        int rate = call.getInt("rate", 0), sourceBits = call.getInt("sourceBits", 0);
        main.post(() -> {
            String reason;
            try {
                reason = openRoute(wanted, rate, sourceBits);
            } catch (RuntimeException e) {
                Log.w(TAG, "USB output not opened", e);
                reason = "Android could not open the DAC: " + e.getMessage();
            }
            if (reason != null) {
                close();
                call.resolve(new JSObject().put("ok", false).put("reason", reason));
            } else call.resolve(state().put("ok", true));
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        main.post(() -> {
            close();
            call.resolve();
        });
    }

    @PluginMethod
    public void status(PluginCall call) {
        main.post(() -> call.resolve(state()));
    }

    private String unsupported() {
        if (Build.VERSION.SDK_INT < 34) return "Needs Android 14 or newer";
        if (!binary) return "This phone's Android System WebView is too old. Update it";
        return null;
    }

    /**
     * Opens the way to the DAC, or says why not. A second route (a USB driver of our own, for phones without the bit-perfect mixer)
     * is tried here when this one gives a reason: it only has to make a usb.Output.
     */
    private String openRoute(String wanted, int rate, int sourceBits) {
        String problem = unsupported();
        if (problem != null) return problem;
        AudioDeviceInfo device = null;
        for (AudioDeviceInfo d : usb()) {
            // a chosen DAC that is not there is never replaced by another one
            if (wanted == null || name(d).equals(wanted)) {
                device = d;
                break;
            }
        }
        if (device == null) return wanted == null ? "No USB DAC is connected" : wanted + " is not connected";
        return openMixer(device, rate, sourceBits);
    }

    @RequiresApi(34)
    private String openMixer(AudioDeviceInfo device, int rate, int sourceBits) {
        Map<Formats.Format, AudioMixerAttributes> offered = offered(device);
        List<Formats.Format> formats = new ArrayList<>(offered.keySet());
        Formats.Format chosen = Formats.choose(formats, rate, sourceBits);
        if (chosen == null) return Formats.why(formats, rate, sourceBits, name(device));
        if (open != null && open.device.getId() == device.getId() && open.rate == rate && open.bits == chosen.bits) {
            open.sourceBits = sourceBits;
            return null;
        }
        close();

        AudioMixerAttributes mixer = offered.get(chosen);
        AudioAttributes media = media();
        if (!audio.setPreferredMixerAttributes(media, device, mixer)) return "Android did not accept bit-perfect output for " + name(device);
        Open next = new Open();
        next.device = device;
        next.mixer = mixer;
        next.rate = rate;
        next.bits = chosen.bits;
        next.sourceBits = sourceBits;
        if (!mixer.equals(audio.getPreferredMixerAttributes(media, device))) {
            audio.clearPreferredMixerAttributes(media, device);
            return "Android did not confirm bit-perfect output for " + name(device);
        }
        try {
            AudioFormat format = mixer.getFormat();
            int frame = 2 * Pcm.bytes(chosen.bits);
            int least = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_STEREO, format.getEncoding());
            next.track = new AudioTrack.Builder()
                .setAudioAttributes(media)
                .setAudioFormat(format)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .setBufferSizeInBytes(Math.max(2 * least, rate / 4 * frame))
                .build();
            next.track.setStartThresholdInFrames(1); // also a song shorter than the buffer
            if (!next.track.setPreferredDevice(device)) throw new IllegalStateException("the track cannot be sent to it");
            next.stream = new Stream(new MixerOutput(next.track), rate, frame, listener(next));
        } catch (RuntimeException e) {
            if (next.track != null) next.track.release();
            audio.clearPreferredMixerAttributes(media, device);
            throw e;
        }
        open = next;
        return null;
    }

    private Stream.Listener listener(Open of) {
        return new Stream.Listener() {
            @Override
            public void low(int frames) {
                main.post(() -> {
                    if (open == of) say("low:" + frames);
                });
            }

            @Override
            public void gone() {
                main.post(() -> {
                    if (open == of) lost("The sound could no longer go to the DAC");
                });
            }

            @Override
            public boolean routed() {
                AudioDeviceInfo now = of.track.getRoutedDevice(); // null until Android has decided
                if (now == null) return true;
                if (now.getId() != of.device.getId()) return false;
                of.confirmed = true;
                return true;
            }
        };
    }

    private void lost(String reason) {
        if (open == null) return;
        close();
        notifyListeners("lost", new JSObject().put("reason", reason));
    }

    private void close() {
        if (open == null) return;
        Open was = open;
        open = null;
        was.stream.close();
        if (Build.VERSION.SDK_INT >= 34) audio.clearPreferredMixerAttributes(media(), was.device);
    }

    /** What the page shows and the user reads out. */
    private JSObject state() {
        JSObject s = new JSObject().put("open", open != null).put("sdk", Build.VERSION.SDK_INT);
        if (open == null) return s;
        AudioDeviceInfo routed = open.track.getRoutedDevice();
        s.put("device", name(open.device)).put("rate", open.rate).put("bits", open.bits).put("sourceBits", open.sourceBits);
        s.put("routed", routed == null ? "" : name(routed));
        s.put("underruns", open.track.getUnderrunCount()).put("starved", open.stream.starved()).put("dropped", open.stream.framesDropped());
        s.put("written", open.stream.framesWritten()).put("queued", open.stream.queued());
        s.put("trackRate", open.track.getSampleRate()).put("trackEncoding", open.track.getFormat().getEncoding());
        if (Build.VERSION.SDK_INT >= 34) {
            AudioMixerAttributes now = audio.getPreferredMixerAttributes(media(), open.device);
            boolean kept = now != null && now.equals(open.mixer);
            s.put("accepted", now == null ? "nothing" : (now.getMixerBehavior() == AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT ? "bit-perfect" : "default mixer")
                + ", " + now.getFormat().getSampleRate() + " Hz, encoding " + now.getFormat().getEncoding());
            // said to be bit-perfect only with Android's word on both: the mixer attributes, and where the track really goes
            s.put("bitPerfect", kept && open.confirmed);
        }
        return s;
    }

    private static AudioAttributes media() {
        return new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
    }

    /** The DAC's bit-perfect stereo formats with integer samples. */
    @RequiresApi(34)
    private Map<Formats.Format, AudioMixerAttributes> offered(AudioDeviceInfo device) {
        Map<Formats.Format, AudioMixerAttributes> found = new LinkedHashMap<>();
        for (AudioMixerAttributes a : audio.getSupportedMixerAttributes(device)) {
            if (a.getMixerBehavior() != AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT || a.getFormat().getChannelCount() != 2) continue;
            int encoding = a.getFormat().getEncoding();
            int bits = encoding == AudioFormat.ENCODING_PCM_16BIT ? 16
                : encoding == AudioFormat.ENCODING_PCM_24BIT_PACKED ? 24
                : encoding == AudioFormat.ENCODING_PCM_32BIT ? 32 : 0;
            if (bits > 0) found.put(new Formats.Format(a.getFormat().getSampleRate(), bits), a);
        }
        return found;
    }

    private List<AudioDeviceInfo> usb() {
        List<AudioDeviceInfo> found = new ArrayList<>();
        for (AudioDeviceInfo d : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            if (isUsb(d)) found.add(d);
        }
        return found;
    }

    private static boolean isUsb(AudioDeviceInfo d) {
        return d.getType() == AudioDeviceInfo.TYPE_USB_DEVICE || d.getType() == AudioDeviceInfo.TYPE_USB_HEADSET;
    }

    private static boolean anyUsb(AudioDeviceInfo[] list) {
        for (AudioDeviceInfo d : list) if (isUsb(d)) return true;
        return false;
    }

    private static String name(AudioDeviceInfo d) {
        return String.valueOf(d.getProductName());
    }
}
