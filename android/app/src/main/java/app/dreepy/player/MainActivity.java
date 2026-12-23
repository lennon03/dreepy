package app.dreepy.player;

import android.media.AudioManager;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FoldersPlugin.class);
        registerPlugin(MediaControlsPlugin.class);
        registerPlugin(PhoneVolumePlugin.class);
        registerPlugin(SyncPlugin.class);
        registerPlugin(UsbOutputPlugin.class);
        super.onCreate(savedInstanceState);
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
}
