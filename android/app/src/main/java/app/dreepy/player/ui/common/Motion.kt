package app.dreepy.player.ui.common

import android.content.Context
import android.provider.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LifecycleResumeEffect
import app.dreepy.player.ui.sound.UiPrefs

/** Which animations run: the toggles of the Animations page, all off while the phone has its animations removed. */
@Immutable
data class Motion(
    /** The playing song's tile grows into Now Playing and back. */
    val flight: Boolean = false,
    /** Closing goes back into the tile and leaves no mini player over it. */
    val intoTile: Boolean = false,
    /** The mini player comes out of the foot of the screen and goes back into it. */
    val miniSlide: Boolean = false,
    /** Changing a list's density. */
    val zoom: Boolean = false,
)

val LocalMotion = compositionLocalOf { Motion() }

/** Android's "Remove animations". Compose's own animations already end at once then; ours also keep to the plain way. */
fun animationsRemoved(context: Context): Boolean =
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f

@Composable
fun rememberMotion(prefs: UiPrefs): Motion {
    val context = LocalContext.current
    var removed by remember { mutableStateOf(animationsRemoved(context)) }
    LifecycleResumeEffect(context) {
        removed = animationsRemoved(context)
        onPauseOrDispose {}
    }
    return if (removed) Motion() else Motion(
        flight = prefs.animFlight,
        intoTile = prefs.animFlight && prefs.animIntoTile,
        miniSlide = prefs.animMiniSlide,
        zoom = prefs.animZoom,
    )
}
