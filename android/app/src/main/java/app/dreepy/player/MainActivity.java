package app.dreepy.player;

import android.media.AudioManager;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FoldersPlugin.class);
        registerPlugin(MediaScanPlugin.class);
        registerPlugin(MediaControlsPlugin.class);
        registerPlugin(PhoneVolumePlugin.class);
        registerPlugin(SongIndexPlugin.class);
        registerPlugin(SyncPlugin.class);
        registerPlugin(UsbOutputPlugin.class);
        super.onCreate(savedInstanceState);
        // covers are pictures the app makes when the page asks for them (Covers)
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse cover = Covers.serve(getApplicationContext(), request);
                return cover != null ? cover : super.shouldInterceptRequest(view, request);
            }
        });
        EdgeToEdge.enable(this);
        // the volume keys move the media volume, also while nothing plays
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        // Back closes what is open on the page. With nothing open the app only goes to the background: before Android 12 the
        // default finishes the activity, and the music would stop with it.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                bridge.getWebView().evaluateJavascript("!!window.dreepyBack && window.dreepyBack()", closed -> {
                    if (!"true".equals(closed)) moveTaskToBack(true);
                });
            }
        });
    }

    // in front, the keys would move the media stream; on a USB DAC with our driver they move the DAC's volume instead
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int key = event.getKeyCode();
        if (key == KeyEvent.KEYCODE_VOLUME_UP || key == KeyEvent.KEYCODE_VOLUME_DOWN) {
            boolean down = event.getAction() == KeyEvent.ACTION_DOWN;
            if (down ? UsbOutputPlugin.volumeKey(key == KeyEvent.KEYCODE_VOLUME_UP ? 1 : -1) : UsbOutputPlugin.hasVolume()) return true;
        }
        return super.dispatchKeyEvent(event);
    }
}
