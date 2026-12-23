package app.dreepy.player;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

/** The page's navigator.mediaSession (web/android/shims/session.ts), shown and controlled through PlaybackService. */
@CapacitorPlugin(name = "MediaControls")
public class MediaControlsPlugin extends Plugin {

    // PlaybackService is only touched on the main thread
    private final Handler main = new Handler(Looper.getMainLooper());

    private final PlaybackService.Page page = (action, seekTime) -> {
        JSObject o = new JSObject().put("action", action);
        if (seekTime >= 0) o.put("seekTime", seekTime);
        notifyListeners("action", o);
    };

    @Override
    public void load() {
        PlaybackService.page = page;
    }

    @PluginMethod
    public void update(PluginCall call) {
        PlaybackService.Now now = new PlaybackService.Now();
        now.state = call.getString("state", "none");
        now.title = call.getString("title", "");
        now.artist = call.getString("artist", "");
        now.album = call.getString("album", "");
        now.art = call.getString("art", "");
        now.duration = call.getDouble("duration", -1.0);
        now.position = call.getDouble("position", 0.0);
        now.rate = call.getDouble("rate", 0.0);
        JSArray actions = call.getArray("actions", new JSArray());
        try {
            for (int i = 0; i < actions.length(); i++) now.actions.add(actions.getString(i));
        } catch (JSONException e) {
            call.reject("Bad actions");
            return;
        }
        main.post(() -> {
            if (PlaybackService.page == page) PlaybackService.update(getContext(), now);
        });
        call.resolve();
    }

    @PluginMethod
    public void artwork(PluginCall call) {
        String key = call.getString("key", "");
        Bitmap bitmap;
        try {
            byte[] bytes = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException e) {
            bitmap = null;
        }
        if (bitmap == null) {
            call.reject("Not a picture");
            return;
        }
        Bitmap picture = bitmap;
        main.post(() -> {
            if (PlaybackService.page == page) PlaybackService.artwork(key, picture);
        });
        call.resolve();
    }

    /** The page's theatre mode: the system bars go (a swipe brings them back), and the screen stays on while asked. */
    @PluginMethod
    public void theatre(PluginCall call) {
        boolean full = call.getBoolean("full", false);
        boolean awake = call.getBoolean("awake", false);
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            if (awake) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (full) bars.hide(WindowInsetsCompat.Type.systemBars());
            else bars.show(WindowInsetsCompat.Type.systemBars());
        });
        call.resolve();
    }

    // back in front: a start that Android refused from the background works now
    @Override
    protected void handleOnResume() {
        PlaybackService.sync(getContext());
    }

    // the WebView goes with the activity, and the sound with it
    @Override
    protected void handleOnDestroy() {
        if (PlaybackService.page != page) return;
        PlaybackService.page = null;
        PlaybackService.end();
    }
}
