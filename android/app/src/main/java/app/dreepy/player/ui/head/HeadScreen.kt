package app.dreepy.player.ui.head

import android.view.WindowManager
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.head.HeadSession
import app.dreepy.player.head.HeadState
import app.dreepy.player.ui.theme.Dreepy
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import app.dreepy.player.ui.common.sideInsets
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.heightIn

/**
 * The phone as a head tracker, over everything else: it listens and streams only while this is in front, and keeps the
 * screen on (dimmed if asked) so the sensor is not stopped.
 */
@Composable
fun HeadTracker(onBack: () -> Unit) {
    Dialog(onDismissRequest = onBack, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        val context = LocalContext.current
        val session = remember { HeadSession(context.applicationContext) }
        val state by session.state.collectAsStateWithLifecycle()
        var dim by rememberSaveable { mutableStateOf(false) }

        val lifecycle = LocalLifecycleOwner.current.lifecycle
        DisposableEffect(lifecycle) {
            val watch = LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_START) session.start()
                else if (event == Lifecycle.Event.ON_STOP) session.stop()
            }
            lifecycle.addObserver(watch)
            onDispose {
                lifecycle.removeObserver(watch)
                session.stop()
            }
        }
        val view = LocalView.current
        DisposableEffect(Unit) {
            view.keepScreenOn = true
            onDispose { view.keepScreenOn = false }
        }
        val window = (view.parent as? DialogWindowProvider)?.window
        DisposableEffect(dim, window) {
            window?.let {
                val own = it.attributes
                own.screenBrightness = if (dim) 0.01f else WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
                it.attributes = own
            }
            onDispose {}
        }

        HeadPage(state, dim, { dim = it }, onBack)
    }
}

@Composable
fun HeadPage(state: HeadState, dim: Boolean, onDim: (Boolean) -> Unit, onBack: () -> Unit) {
    Column(Modifier.fillMaxSize().background(Dreepy.frame).statusBarsPadding().navigationBarsPadding().sideInsets().semantics { paneTitle = "Head tracking" }) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(48.dp).clickable(role = Role.Button, onClick = onBack).semantics { contentDescription = "Back" }, contentAlignment = Alignment.Center) {
                Text("‹", fontSize = 30.sp, color = Dreepy.text2)
            }
            Text("Head tracking", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        }
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            val error = state.error
            if (error != null) Text(error, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, color = Dreepy.error)
            else if (state.address.isEmpty()) Text("Starting…", color = Dreepy.text2)
            else {
                Text("On the computer, connect to", color = Dreepy.text2)
                Text(state.address, fontSize = 28.sp, fontWeight = FontWeight.Bold)
                Text("with the code", color = Dreepy.text2)
                Text(state.code, fontSize = 44.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 6.sp)
                Text(
                    if (state.computer.isEmpty()) "Waiting for the computer" else "Connected to ${state.computer}",
                    color = if (state.computer.isEmpty()) Dreepy.text2 else Dreepy.good,
                    fontWeight = FontWeight.Medium, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                )
            }
            Text(
                "Strap the phone to your head or headphones, then press “I’m facing straight ahead” on the computer. Keep this screen open.",
                color = Dreepy.textOff, fontSize = 13.sp,
            )
            Row(
                Modifier.fillMaxWidth().toggleable(dim, role = Role.Switch, onValueChange = onDim).heightIn(min = 48.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text("Dim the screen")
                Switch(dim, null)
            }
        }
    }
}
