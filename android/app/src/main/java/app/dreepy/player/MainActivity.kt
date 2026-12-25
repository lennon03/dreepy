package app.dreepy.player

import android.annotation.SuppressLint
import android.media.AudioManager
import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import app.dreepy.player.ui.Root
import app.dreepy.player.ui.common.Nav
import app.dreepy.player.ui.common.NavStore
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.theme.DreepyTheme

/** Where the user is, kept while the activity is made again (a turned phone). */
class NavModel : ViewModel() {
    var nav: Nav? = null
}

class MainActivity : ComponentActivity() {
    private val graph get() = (application as DreepyApp).graph

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // the volume keys move the media volume, also while nothing plays
        volumeControlStream = AudioManager.STREAM_MUSIC
        val model = ViewModelProvider(this)[NavModel::class.java]
        val nav = model.nav ?: Nav(NavStore.Prefs(applicationContext)).also {
            it.home = UiPrefs.of(applicationContext).homeFirst
            model.nav = it
        }
        setContent { DreepyTheme { Root(graph, nav) { moveTaskToBack(true) } } }
    }

    // a service may only be started from the front: the link with the computer comes back when the app is opened
    override fun onStart() {
        super.onStart()
        graph.link.resume()
    }

    override fun onStop() {
        super.onStop()
        graph.sound.flush()
    }

    // in front, the keys would move the media stream; on a USB DAC with our driver they move the DAC's volume instead
    @SuppressLint("RestrictedApi") // Activity's own method; only androidx's override of it is marked
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val key = event.keyCode
        if (key == KeyEvent.KEYCODE_VOLUME_UP || key == KeyEvent.KEYCODE_VOLUME_DOWN) {
            val taken = if (event.action == KeyEvent.ACTION_DOWN) graph.usb.volumeKey(if (key == KeyEvent.KEYCODE_VOLUME_UP) 1 else -1)
            else graph.usb.remoteVolume.value != null
            if (taken) return true
        }
        return super.dispatchKeyEvent(event)
    }
}
