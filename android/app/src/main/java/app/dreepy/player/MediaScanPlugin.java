package app.dreepy.player;

import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import app.dreepy.player.media.Source;
import app.dreepy.player.media.Tags;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.FileInputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.json.JSONObject;

/** Tags and seek bar levels read here, off the page (web/android/shims/scan.ts). */
@CapacitorPlugin(name = "MediaScan")
public class MediaScanPlugin extends Plugin {

    // a phone's storage does not get faster past a few readers
    private final ExecutorService readers = Executors.newFixedThreadPool(4);
    private final ExecutorService batches = Executors.newSingleThreadExecutor();
    private final ExecutorService waves = Executors.newSingleThreadExecutor();
    private final ExecutorService decoders = Executors.newFixedThreadPool(Snippets.WORKERS);

    /** {files: [{uri, ext}]} -> {results: [tags or null]}, in order. */
    @PluginMethod
    public void tags(PluginCall call) {
        batches.execute(() -> {
            try {
                JSArray files = call.getArray("files");
                List<Future<Object>> all = new ArrayList<>();
                for (int i = 0; i < files.length(); i++) {
                    JSONObject f = files.getJSONObject(i);
                    String uri = f.getString("uri"), ext = f.getString("ext");
                    all.add(readers.submit(() -> read(Uri.parse(uri), ext)));
                }
                JSArray results = new JSArray();
                for (Future<Object> r : all) results.put(r.get());
                call.resolve(new JSObject().put("results", results));
            } catch (Exception e) {
                call.reject("Could not read tags: " + e.getMessage());
            }
        });
    }

    private Object read(Uri uri, String ext) {
        try (
            ParcelFileDescriptor fd = getContext().getContentResolver().openFileDescriptor(uri, "r");
            FileInputStream in = new FileInputStream(fd.getFileDescriptor())
        ) {
            Tags t = Tags.read(new Source(in.getChannel()), ext, false);
            return t == null ? JSONObject.NULL : new JSONObject(t.json());
        } catch (Exception | OutOfMemoryError e) {
            return JSONObject.NULL; // the web reader takes it, and says what is wrong with it
        }
    }

    /** {uri, duration} -> {wave: base64 or absent}. */
    @PluginMethod
    public void wave(PluginCall call) {
        waves.execute(() -> {
            byte[] wave = Snippets.read(getContext(), Uri.parse(call.getString("uri")), call.getDouble("duration", 0.0), decoders);
            JSObject out = new JSObject();
            if (wave != null) out.put("wave", Base64.encodeToString(wave, Base64.NO_WRAP));
            call.resolve(out);
        });
    }

    @PluginMethod
    public void stats(PluginCall call) {
        call.resolve(new JSObject().put("made", Covers.made.get()).put("none", Covers.none.get()).put("ms", Covers.millis.get()));
    }
}
