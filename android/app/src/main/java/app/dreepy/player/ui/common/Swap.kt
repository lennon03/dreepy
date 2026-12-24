package app.dreepy.player.ui.common

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

private class Swap(val from: Ic, val t: Animatable<Float, androidx.compose.animation.core.AnimationVector1D>)

/** An icon that changes into another: the old one shrinks away while the new one grows in its place. */
@Composable
fun SwapIcon(icon: Ic, modifier: Modifier = Modifier, size: Dp, color: Color) {
    val on = LocalMotion.current[Anim.ICONS]
    val before = remember { arrayOf(icon) }
    val swap = remember(icon) {
        val from = before[0]
        before[0] = icon
        Swap(from, Animatable(if (from == icon || !on) 1f else 0f))
    }
    val length = ms(160)
    LaunchedEffect(swap) { swap.t.animateTo(1f, tween(length, easing = EaseOut)) }
    fun Modifier.grow(share: () -> Float) = graphicsLayer {
        val v = share()
        alpha = v
        scaleX = .6f + .4f * v
        scaleY = scaleX
    }
    Box(modifier.size(size)) {
        if (swap.from != icon) Icon(swap.from, Modifier.grow { 1f - swap.t.value }, size, color)
        Icon(icon, Modifier.grow { swap.t.value }, size, color)
    }
}

/** A short hop sideways and back. `at` is in dp: read it in a layer block. */
class Nudge(private val scope: CoroutineScope, private val way: Int, private val pace: Float) {
    var at by mutableFloatStateOf(0f)
        private set
    private val value = Animatable(0f)

    fun run() {
        scope.launch {
            value.animateTo(6f * way, tween((90 * pace).toInt())) { at = this.value }
            value.animateTo(0f, popSpring(pace, .05f)) { at = this.value }
        }
    }
}

@Composable
fun rememberNudge(way: Int): Nudge {
    val scope = rememberCoroutineScope()
    val pace = LocalPace.current
    return remember(way, pace) { Nudge(scope, way, pace) }
}
