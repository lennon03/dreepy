package app.dreepy.player.ui.head

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.border
import androidx.compose.ui.draw.clip
import app.dreepy.player.ui.common.TopBar
import app.dreepy.player.ui.common.LOCAL_NETWORK_REFUSED
import app.dreepy.player.ui.common.rememberLocalNetwork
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
import app.dreepy.player.ui.common.Switch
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

        val network = rememberLocalNetwork()
        val lifecycle = LocalLifecycleOwner.current.lifecycle
        DisposableEffect(lifecycle, network) {
            val watch = LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_START && network == true) session.start()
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

        HeadPage(if (network == false) HeadState(error = LOCAL_NETWORK_REFUSED) else state, dim, { dim = it }, onBack)
    }
}

@Composable
fun HeadPage(state: HeadState, dim: Boolean, onDim: (Boolean) -> Unit, onBack: () -> Unit) {
    Column(Modifier.fillMaxSize().background(Dreepy.frame).statusBarsPadding().navigationBarsPadding().sideInsets().semantics { paneTitle = "Head tracking" }) {
        TopBar("Head tracking", onBack)
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp).padding(top = 4.dp, bottom = 32.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            val error = state.error
            val side = Modifier.padding(horizontal = 16.dp)
            if (error != null) Text(error, side.semantics { liveRegion = LiveRegionMode.Polite }, color = Dreepy.error)
            else if (state.address.isEmpty()) Text("Starting…", side, color = Dreepy.text2)
            else {
                Text("In Dreepy on your computer, enter this address and code.", side, style = MaterialTheme.typography.bodyMedium)
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Dreepy.bg1).border(1.dp, Dreepy.border, RoundedCornerShape(16.dp)).padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text("Address", style = MaterialTheme.typography.bodySmall, color = Dreepy.text2)
                    Text(state.address, fontSize = 24.sp, lineHeight = 32.sp, fontWeight = FontWeight.SemiBold)
                    Text("Code", Modifier.padding(top = 16.dp), style = MaterialTheme.typography.bodySmall, color = Dreepy.text2)
                    Text(state.code, fontSize = 44.sp, lineHeight = 56.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 2.sp)
                }
                Text(
                    if (state.computer.isEmpty()) "Waiting for the computer…" else "Connected to ${state.computer}", side.semantics { liveRegion = LiveRegionMode.Polite },
                    style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = if (state.computer.isEmpty()) Dreepy.text else Dreepy.good,
                )
            }
            Text(
                "Strap the phone to your head or headphones, then press “I’m facing straight ahead” on the computer. Keep this screen open.",
                side, style = MaterialTheme.typography.bodySmall, color = Dreepy.text2,
            )
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Dreepy.bg1).border(1.dp, Dreepy.border, RoundedCornerShape(16.dp))
                    .toggleable(dim, role = Role.Switch, onValueChange = onDim).heightIn(min = 56.dp).padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text("Dim the screen", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                Switch(dim, null)
            }
        }
    }
}
