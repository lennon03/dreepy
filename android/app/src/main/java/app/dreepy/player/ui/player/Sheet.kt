package app.dreepy.player.ui.player

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Rect
import app.dreepy.player.ui.common.Spot
import kotlin.math.abs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

private const val LEAVE_AT = .8f

/** How Now Playing comes or goes. */
enum class Way {
    /** A sheet out of the mini player: its cover grows into the big one. */
    MINI,
    /** Out of (into) the playing song's tile: the sheet stays put, cover and texts travel. */
    TILE,
    /** It fades out as it sinks a little; the library and the bars are there under it all along. */
    FADE,
}

/** One journey of Now Playing, decided as it starts from one of its ends. */
class Flight(
    val way: Way = Way.MINI,
    val closing: Boolean = false,
    /** The tile and where its parts are (TILE). */
    val spot: Spot? = null,
    val art: Rect = Rect.Zero,
    val title: Rect? = null,
    val artist: Rect? = null,
    /** The library's size when Now Playing is wholly there (TILE), and the point it grows or shrinks about, as fractions. */
    val libraryScale: Float = 1f,
    val pivotX: Float = .5f,
    val pivotY: Float = .5f,
)

/**
 * Now Playing's way up and down: `p` 0 = the library, 1 = the whole screen. The finger takes it (`drag`, `release`) or
 * it goes by itself (`settle`). Read `p` in layer and draw blocks only: it changes every frame.
 */
class NowSheet(private val scope: CoroutineScope) {
    private val value = Animatable(0f)
    val p: Float get() = value.value
    val running: Boolean get() = value.isRunning
    /** The finger has it. */
    var held by mutableStateOf(false)
        private set
    var flight by mutableStateOf(Flight())
        private set
    /** Decides a journey; the argument: it closes. */
    var plan: (Boolean) -> Flight = { Flight(closing = it) }
    /** Where the mini player and its cover rest, in the shell's coordinates. */
    var mini by mutableStateOf(Rect.Zero)
    var miniArt by mutableStateOf(Rect.Zero)
    /** The screen's height, px. */
    var height = 0f
    /** "Fast animations" halves the times. */
    var pace = 1f
    private var from = 0f
    private var moved = 0f
    private var goal = 0f

    /** How far the sheet itself moves. */
    val travel: Float
        get() = when (flight.way) {
            Way.MINI -> if (mini.height > 0) mini.top else height
            Way.FADE -> height * .25f
            else -> 0f
        }

    /** How far the finger goes from one end to the other. */
    private val reach: Float
        get() = when (flight.way) {
            Way.TILE -> height * .55f
            Way.FADE -> height * .5f
            else -> travel
        }.coerceAtLeast(1f)

    private fun start() {
        if (p <= .01f) flight = plan(false) else if (p >= .99f) flight = plan(true)
    }

    private fun springBack() = spring(dampingRatio = .82f, stiffness = 380f / (pace * pace), visibilityThreshold = .001f)

    /** A tap: it starts gently and lands without going past. A spring, so that a finger or another tap takes over at its speed. */
    private fun springOpen() = spring(dampingRatio = 1f, stiffness = 330f / (pace * pace), visibilityThreshold = .001f)

    fun settle(open: Boolean) {
        val to = if (open) 1f else 0f
        // already on its way there: a finger's spring is not cut short
        if (held || goal == to) return
        goal = to
        start()
        scope.launch {
            if (open) value.animateTo(1f, springOpen())
            // back into the mini player it must not go past: the two are one picture there
            else value.animateTo(0f, if (flight.way == Way.MINI) springOpen() else springBack())
        }
    }

    fun begin() {
        start()
        held = true
        goal = -1f
        from = p.coerceIn(0f, 1f)
        moved = 0f
    }

    /** A Back gesture has it, at `to`. */
    fun peek(to: Float) {
        scope.launch { value.snapTo(to) }
    }

    /** The gesture went through: the way down goes on from here. */
    fun done() {
        held = false
    }

    /** The gesture was given up. */
    fun backUp() {
        held = false
        goal = 1f
        scope.launch { value.animateTo(1f, spring(dampingRatio = 1f, stiffness = 500f / (pace * pace), visibilityThreshold = .001f)) }
    }

    /** `dy`: pixels the finger moved since the last call, down is positive. */
    fun drag(dy: Float) {
        moved += dy
        val to = (from - moved / reach).coerceIn(0f, 1f)
        scope.launch { value.snapTo(to) }
    }

    /** True: it goes (or stays) open. `vy`: px per second, down is positive. */
    fun release(vy: Float): Boolean {
        val h = reach
        val now = (from - moved / h).coerceIn(0f, 1f)
        // leaving asks for a fifth of the way, or a flick; coming back up, for half
        val open = now - vy / h * .2f > if (from > .5f) LEAVE_AT else .5f
        held = false
        goal = if (open) 1f else 0f
        scope.launch {
            value.animateTo(
                goal, if (open) spring(dampingRatio = 1f, stiffness = 400f, visibilityThreshold = .001f) else springBack(),
                initialVelocity = (-vy / h).takeIf { abs(it) > .1f } ?: 0f,
            )
        }
        return open
    }
}
