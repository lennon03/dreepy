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
import android.os.SystemClock;
import android.hardware.usb.UsbDevice;
import android.util.Log;
import androidx.annotation.RequiresApi;
import androidx.core.content.ContextCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import app.dreepy.player.usb.DacVolume;
import app.dreepy.player.usb.Engine;
import app.dreepy.player.usb.EngineOutput;
import app.dreepy.player.usb.Formats;
import app.dreepy.player.usb.MixerOutput;
import app.dreepy.player.usb.Pcm;
import app.dreepy.player.usb.Route;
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

    private UsbDriver driver;
    private static UsbOutputPlugin running;
    /** While Android's audio comes and goes because we took or gave back the DAC, that is not a DAC plugged or pulled. */
    private long quietUntil;

    /** The output that is open: Android's mixer (track, device, mixer) or our driver (none of those). */
    private static final class Open {
        Stream stream;
        AudioTrack track;
        AudioDeviceInfo device;
        AudioMixerAttributes mixer; // Android 14 route only
        String name;
        int rate, bits, sourceBits;
        volatile boolean confirmed;
    }

    private final AudioDeviceCallback devices = new AudioDeviceCallback() {
        @Override
        public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
            if (anyUsb(added) && !ours()) notifyListeners("devices", new JSObject());
        }

        @Override
        public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
            for (AudioDeviceInfo d : removed) {
                if (open != null && open.device != null && d.getId() == open.device.getId()) lost("The DAC was unplugged");
            }
            if (anyUsb(removed) && !ours()) notifyListeners("devices", new JSObject());
        }
    };

    // sent before Android moves the sound elsewhere: stop at once. The page is paused by PlaybackService.
    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (open != null && !ours()) open.stream.pause(); // our driver sends to the DAC or nowhere
        }
    };

    @Override
    public void load() {
        audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        audio.registerAudioDeviceCallback(devices, main);
        driver = new UsbDriver(getContext(), new UsbDriver.Events() {
            @Override
            public void attached() {
                notifyListeners("devices", new JSObject());
            }

            @Override
            public void detached(boolean ours) {
                quietUntil = 0;
                if (ours) {
                    lost("The DAC was unplugged");
                    close(); // also with nothing playing
                }
                notifyListeners("devices", new JSObject());
            }

            @Override
            public void allowed() {
                notifyListeners("devices", new JSObject());
            }
        });
        running = this;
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
        driver.destroy();
        running = null;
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

    /** {sdk, problem?, driver?: why our driver cannot run, devices: [{name, formats: [{rate, bits}]}]} (formats: Android's mixer's) */
    @PluginMethod
    public void devices(PluginCall call) {
        main.post(() -> {
            JSObject result = new JSObject().put("sdk", Build.VERSION.SDK_INT);
            JSArray list = new JSArray();
            result.put("devices", list);
            String driverProblem = driver.problem();
            if (driverProblem != null) result.put("driver", driverProblem);
            if (!binary) result.put("problem", OLD_WEBVIEW);
            else if (Build.VERSION.SDK_INT < 34 && driverProblem != null) result.put("problem", driverProblem);
            List<String> names = new ArrayList<>();
            for (AudioDeviceInfo device : usb()) {
                JSArray formats = new JSArray();
                if (Build.VERSION.SDK_INT >= 34) {
                    for (Formats.Format f : offered(device).keySet()) formats.put(new JSObject().put("rate", f.rate).put("bits", f.bits));
                }
                names.add(name(device));
                list.put(new JSObject().put("name", name(device)).put("formats", formats));
            }
            // a DAC our driver holds is gone from Android's list
            for (UsbDevice d : driver.dacs()) {
                if (names.stream().noneMatch(n -> UsbDriver.same(n, UsbDriver.name(d)))) {
                    list.put(new JSObject().put("name", UsbDriver.name(d)).put("formats", new JSArray()));
                }
            }
            call.resolve(result);
        });
    }

    /** {device?, rate, sourceBits, route?} -> {ok: true, ...status} or {ok: false, reason}. sourceBits: 0 for a file without integer samples. */
    @PluginMethod
    public void open(PluginCall call) {
        String wanted = call.getString("device");
        int rate = call.getInt("rate", 0), sourceBits = call.getInt("sourceBits", 0);
        String route = call.getString("route", "auto");
        main.post(() -> {
            String reason;
            try {
                reason = openRoute(wanted, rate, sourceBits, route);
            } catch (RuntimeException e) {
                Log.w(TAG, "USB output not opened", e);
                reason = "Android could not open the DAC: " + e.getMessage();
            }
            if (reason != null) {
                close();
                UsbDevice d = !"mixer".equals(route) && driver.problem() == null ? driver.find(wanted) : null;
                call.resolve(new JSObject().put("ok", false).put("reason", reason).put("needsPermission", d != null && !driver.permitted(d)));
            } else call.resolve(state().put("ok", true));
        });
    }

    /** {forget?}: the user switched it off or chose another DAC, so the next song starts at Android's mixer again. */
    @PluginMethod
    public void close(PluginCall call) {
        boolean forget = Boolean.TRUE.equals(call.getBoolean("forget", false));
        main.post(() -> {
            close();
            if (forget) driver.forget();
            call.resolve();
        });
    }

    /** {device?}: asks Android's USB permission for our driver. Called on something the user did. */
    @PluginMethod
    public void permit(PluginCall call) {
        String wanted = call.getString("device");
        main.post(() -> {
            UsbDevice d = driver.problem() == null ? driver.find(wanted) : null;
            if (d != null && !driver.permitted(d)) driver.ask(d);
            call.resolve();
        });
    }

    /** {db}: the DAC's volume, from the slider. */
    @PluginMethod
    public void volume(PluginCall call) {
        Double db = call.getDouble("db");
        main.post(() -> {
            DacVolume v = driver.volume();
            if (v != null && db != null) chosen(v.snap(db));
            call.resolve(state());
        });
    }

    private void chosen(int q) {
        driver.choose(q);
        PlaybackService.volumeChanged();
        notifyListeners("volume", new JSObject());
    }

    /** A volume key while our driver has a DAC with a volume control: true if it moved that. */
    static boolean volumeKey(int direction) {
        UsbOutputPlugin p = running;
        DacVolume v = p == null ? null : p.driver.volume();
        if (v == null) return false;
        p.chosen(v.step(p.driver.level(), direction));
        return true;
    }

    static boolean hasVolume() {
        return running != null && running.driver.volume() != null;
    }

    /** The sound is on our driver (or just left it): what Android says about its own audio devices is not about it. */
    static boolean driving() {
        return running != null && running.ours();
    }

    private boolean ours() {
        return driver.isOpen() || SystemClock.elapsedRealtime() < quietUntil;
    }

    @PluginMethod
    public void status(PluginCall call) {
        main.post(() -> call.resolve(state()));
    }

    private static final String OLD_WEBVIEW = "This phone's Android System WebView is too old. Update it";

    /**
     * Opens the way to the DAC, or says why not. Automatic: Android 14's bit-perfect mixer first, else our own USB driver, which a DAC
     * that once needed it keeps until unplugged, so one song is not louder than the next. A way the user forced is the only one tried.
     */
    private String openRoute(String wanted, int rate, int sourceBits, String route) {
        if (!binary) return OLD_WEBVIEW;
        return Route.open(
            route,
            driver.needed(wanted),
            () -> Build.VERSION.SDK_INT < 34 ? "Android's bit-perfect mixer needs Android 14 or newer" : tryMixer(wanted, rate, sourceBits),
            (mixer) -> tryDriver(wanted, rate, sourceBits, mixer)
        );
    }

    /** mixer: why Android's could not, when that was tried first. */
    private String tryDriver(String wanted, int rate, int sourceBits, String mixer) {
        String why = driver.problem();
        if (why != null) return mixer == null ? why : mixer + ". " + why;
        UsbDevice device = driver.find(wanted);
        if (device == null) return wanted == null ? "No USB DAC is connected" : wanted + " is not connected";
        if (!driver.permitted(device)) {
            return "Dreepy's own USB driver needs your permission to use " + UsbDriver.name(device) + (mixer == null ? "" : " (" + mixer + ")");
        }
        return openDriver(device, rate, sourceBits);
    }

    private String tryMixer(String wanted, int rate, int sourceBits) {
        AudioDeviceInfo device = null;
        for (AudioDeviceInfo d : usb()) {
            // a chosen DAC that is not there is never replaced by another one
            if (wanted == null || UsbDriver.same(wanted, name(d))) {
                device = d;
                break;
            }
        }
        if (device == null) return wanted == null ? "No USB DAC is connected" : wanted + " is not connected";
        try {
            return openMixer(device, rate, sourceBits);
        } catch (RuntimeException e) { // still worth a try with our driver
            Log.w(TAG, "mixer route not opened", e);
            return "Android could not open the DAC: " + e.getMessage();
        }
    }

    private String openDriver(UsbDevice device, int rate, int sourceBits) {
        // the next song in the same format goes on on the same stream
        if (open != null && open.track == null && driver.holds(device) && open.rate == rate) {
            Formats.Format same = Formats.choose(driver.formats(), rate, sourceBits);
            if (same != null && same.bits == open.bits) {
                open.sourceBits = sourceBits;
                return null;
            }
        }
        closeStream(); // the DAC itself stays claimed over a change of rate
        quietUntil = SystemClock.elapsedRealtime() + 3000;
        String error = driver.open(device);
        if (error != null) return error;
        List<Formats.Format> formats = driver.formats();
        Formats.Format chosen = Formats.choose(formats, rate, sourceBits);
        if (chosen == null) {
            return formats.isEmpty() ? driver.name() + " offers no stereo format the driver can send" : Formats.why(formats, rate, sourceBits, driver.name());
        }
        error = Engine.nativeConfigure(rate, chosen.bits);
        if (error != null) return driver.name() + ": " + error;
        Open next = new Open();
        next.name = driver.name();
        next.rate = rate;
        next.bits = chosen.bits;
        next.sourceBits = sourceBits;
        next.stream = new Stream(new EngineOutput(), rate, 2 * Pcm.bytes(chosen.bits), listener(next));
        open = next;
        driver.keep();
        PlaybackService.remote(remote());
        return null;
    }

    /** The DAC's volume as the media session's, so the volume keys move it with the screen off too. */
    private PlaybackService.Remote remote() {
        DacVolume v = driver.volume();
        if (v == null) return null;
        return new PlaybackService.Remote() {
            @Override
            public int max() {
                return v.steps();
            }

            @Override
            public int current() {
                return v.index(driver.level());
            }

            @Override
            public void set(int index) {
                if (driver.volume() == v) chosen(v.at(index));
            }

            @Override
            public void step(int direction) {
                if (driver.volume() == v) chosen(v.step(driver.level(), direction));
            }
        };
    }

    @RequiresApi(34)
    private String openMixer(AudioDeviceInfo device, int rate, int sourceBits) {
        Map<Formats.Format, AudioMixerAttributes> offered = offered(device);
        List<Formats.Format> formats = new ArrayList<>(offered.keySet());
        Formats.Format chosen = Formats.choose(formats, rate, sourceBits);
        if (chosen == null) return Formats.why(formats, rate, sourceBits, name(device));
        if (open != null && open.device != null && open.device.getId() == device.getId() && open.rate == rate && open.bits == chosen.bits) {
            open.sourceBits = sourceBits;
            return null;
        }
        close();

        AudioMixerAttributes mixer = offered.get(chosen);
        AudioAttributes media = media();
        if (!audio.setPreferredMixerAttributes(media, device, mixer)) return "Android did not accept bit-perfect output for " + name(device);
        Open next = new Open();
        next.device = device;
        next.name = name(device);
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
                if (of.track == null) return true; // our driver: there is nowhere else it could go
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
        closeStream();
        if (!driver.isOpen()) return;
        driver.close(); // Android gets the DAC back
        quietUntil = SystemClock.elapsedRealtime() + 3000;
        PlaybackService.remote(null);
    }

    private void closeStream() {
        if (open == null) return;
        Open was = open;
        open = null;
        was.stream.close();
        if (was.device != null && Build.VERSION.SDK_INT >= 34) audio.clearPreferredMixerAttributes(media(), was.device);
    }

    /** What the page shows and the user reads out. */
    private JSObject state() {
        JSObject s = new JSObject().put("open", open != null).put("sdk", Build.VERSION.SDK_INT);
        if (open == null) return s;
        s.put("route", open.track == null ? "usb" : "mixer");
        s.put("device", open.name).put("rate", open.rate).put("bits", open.bits).put("sourceBits", open.sourceBits);
        s.put("starved", open.stream.starved()).put("dropped", open.stream.framesDropped());
        s.put("written", open.stream.framesWritten()).put("queued", open.stream.queued());
        if (open.track == null) {
            long[] e = Engine.nativeStats();
            // claimed only with the DAC's word for the rate, and transfers that went out
            s.put("confirmed", e[1] != 0 && e[2] > 0);
            s.put("rateRead", e[1] != 0).put("transfers", e[2]).put("errors", e[3]).put("underruns", e[4]).put("feedback", e[6]);
            s.put("report", Engine.nativeReport());
            DacVolume v = driver.volume();
            if (v != null) s.put("volume", new JSObject().put("db", driver.levelDb()).put("min", v.bottomDb()).put("max", v.topDb()));
            return s;
        }
        AudioDeviceInfo routed = open.track.getRoutedDevice();
        s.put("routed", routed == null ? "" : name(routed)).put("underruns", open.track.getUnderrunCount());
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
