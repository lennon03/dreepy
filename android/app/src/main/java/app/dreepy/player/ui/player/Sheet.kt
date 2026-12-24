package app.dreepy.player.ui.player

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Rect
import kotlin.math.abs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * Now Playing's way up and down: `p` 0 = the mini player, 1 = the whole screen. The finger takes it (`drag`, `release`) or
 * it goes by itself (`settle`). The mini player's cover grows into the big one.
 */
class NowSheet(private val scope: CoroutineScope) {
    private val value = Animatable(0f)
    val p: Float get() = value.value
    /** The finger has it. */
    var held by mutableStateOf(false)
        private set
    /** Where the mini player and its cover are, in the shell's coordinates. */
    var mini by mutableStateOf(Rect.Zero)
    var miniArt by mutableStateOf(Rect.Zero)
    /** The screen's height, px: how far the finger goes from one end to the other. */
    var height = 0f
    private var from = 0f
    private var moved = 0f

    val travel: Float get() = if (mini.height > 0) mini.top else height

    fun settle(open: Boolean, length: Int) {
        if (held) return
        scope.launch { value.animateTo(if (open) 1f else 0f, tween(length)) }
    }

    fun begin() {
        held = true
        from = p
        moved = 0f
    }

    /** `dy`: pixels the finger moved since the last call, down is positive. */
    fun drag(dy: Float) {
        moved += dy
        val to = (from - moved / travel.coerceAtLeast(1f)).coerceIn(0f, 1f)
        scope.launch { value.snapTo(to) }
    }

    /** True: it goes (or stays) open. `vy`: px per second, down is positive. */
    fun release(vy: Float): Boolean {
        val h = travel.coerceAtLeast(1f)
        val open = p - vy / h * .2f > .5f
        held = false
        scope.launch {
            value.animateTo(if (open) 1f else 0f, spring(dampingRatio = 1f, stiffness = 400f), initialVelocity = (-vy / h).takeIf { abs(it) > .1f } ?: 0f)
        }
        return open
    }
}
