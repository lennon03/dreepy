package app.dreepy.player.ui.common

import android.content.Context
import android.provider.Settings
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.spring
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

/** The toggles of the Animations page past the first four (reference transition, mini player, zoom), in page order. */
enum class Anim(val key: String, val label: String, val note: String? = null, val default: Boolean = true) {
    PRESS("press", "Press feedback"),
    ICONS("icons", "Icon changes"),
    LIKE("like", "Like"),
    TABS("tabs", "Tab bar"),
    SWIPE("swipe", "Swipe between songs", "On the cover and mini player"),
    SONG("song", "Song change"),
    PAGES("pages", "Covers open pages"),
    BACK("back", "Back gesture", "Android 14 and newer"),
    PANELS("panels", "Player panels", "Cover, lyrics, queue"),
    LYRICS("lyrics", "Lyrics"),
    WAVE("wave", "Waveform"),
    ROWS("rows", "Queue and playlist rows"),
    SELECT("select", "Selection"),
    ADDED("added", "Added to queue"),
    BUBBLE("bubble", "Scroll bubble"),
    SEARCH("search", "Search results"),
    MESSAGES("messages", "Messages", "Errors and prompts"),
    THEATRE("theatre", "Theatre mode"),
    SLIDES("slides", "Page slides"),
    SHEETS("sheets", "Menus and sheets"),
    SETTINGS("settings", "Settings pages"),
    SWITCHES("switches", "Switches"),
    REST("rest", "Cover shrinks while paused"),
    MARQUEE("marquee", "Long titles scroll"),
    COVERS("covers", "Covers fade in", "May cost smoothness", default = false),
}

/** The web app's ease-out. */
val EaseOut = CubicBezierEasing(.22f, 1f, .36f, 1f)

/** Settles without going past; `pace`: see [LocalPace]. */
fun <T> snapSpring(pace: Float, threshold: T? = null): FiniteAnimationSpec<T> = spring(1f, 500f / (pace * pace), threshold)

/** Goes a little past and comes back. */
fun <T> popSpring(pace: Float, threshold: T? = null): FiniteAnimationSpec<T> = spring(.6f, 520f / (pace * pace), threshold)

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
    /** The phone has its animations removed. */
    val still: Boolean = false,
    /** The toggles that are on, whether or not the phone lets things move. */
    val chosen: Set<Anim> = emptySet(),
) {
    /** Is this one to move? */
    operator fun get(a: Anim): Boolean = !still && a in chosen
}

val LocalMotion = compositionLocalOf { Motion() }

/** Android's "Remove animations". Compose's own animations already end at once then; ours also keep to the plain way. */
fun animationsRemoved(context: Context): Boolean =
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f

/** As [ms], and no time at all while this animation is off. */
@Composable
fun ms(full: Int, a: Anim): Int = if (LocalMotion.current[a]) ms(full) else 0

@Composable
fun rememberMotion(prefs: UiPrefs): Motion {
    val context = LocalContext.current
    var removed by remember { mutableStateOf(animationsRemoved(context)) }
    LifecycleResumeEffect(context) {
        removed = animationsRemoved(context)
        onPauseOrDispose {}
    }
    val chosen = Anim.entries.filterTo(HashSet()) { prefs.on(it) }
    return if (removed) Motion(still = true, chosen = chosen) else Motion(
        flight = prefs.animFlight,
        intoTile = prefs.animFlight && prefs.animIntoTile,
        miniSlide = prefs.animMiniSlide,
        zoom = prefs.animZoom,
        chosen = chosen,
    )
}
