package app.dreepy.player.ui.common

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/**
 * A star's answer to a tap: it pops and throws a ring, or shrinks away. It plays on the tap, never because the star's
 * state changed (a new song).
 */
class Like(private val scope: CoroutineScope, private val haptics: HapticFeedback, private val motion: Motion, private val pace: Float) {
    /** What was tapped: from, to. Shown until the library has it. */
    private var asked by mutableStateOf<Pair<Boolean, Boolean>?>(null)
    var playing by mutableStateOf(false)
        private set
    val fill = Animatable(0f)
    val scale = Animatable(1f)
    /** 0 to 1 while the ring spreads; 1: none. */
    val ring = Animatable(1f)
    private var job: Job? = null

    fun shows(liked: Boolean): Boolean = asked?.takeIf { it.first == liked }?.second ?: liked

    fun tap(liked: Boolean) {
        val to = !shows(liked)
        if (to && Anim.LIKE in motion.chosen) haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        if (!motion[Anim.LIKE]) return
        job?.cancel()
        asked = liked to to
        playing = true
        job = scope.launch {
            if (to) {
                fill.snapTo(1f)
                scale.snapTo(.5f)
                ring.snapTo(0f)
                launch { ring.animateTo(1f, tween((320 * pace).toInt(), easing = EaseOut)) }
                scale.animateTo(1.2f, tween((120 * pace).toInt(), easing = EaseOut))
                scale.animateTo(1f, popSpring(pace, .002f))
            } else {
                ring.snapTo(1f)
                scale.snapTo(1f)
                fill.snapTo(1f)
                launch { scale.animateTo(.6f, tween((140 * pace).toInt())) }
                fill.animateTo(0f, tween((140 * pace).toInt()))
                scale.snapTo(1f)
            }
        }.also { it.invokeOnCompletion { _ -> if (job === it) { playing = false; asked = null } } }
    }
}

@Composable
fun rememberLike(key: Any?): Like {
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val motion = LocalMotion.current
    val pace = LocalPace.current
    return remember(key, motion, pace) { Like(scope, haptics, motion, pace) }
}

/** The star inside a like button. */
@Composable
fun LikeStar(like: Like, liked: Boolean, size: Dp, on: Color, off: Color) {
    val shown = like.shows(liked)
    Box(Modifier.size(size)) {
        Icon(Ic.Star, Modifier.graphicsLayer { alpha = 1f - if (like.playing) like.fill.value else if (shown) 1f else 0f }, size, off)
        Icon(
            Ic.StarFilled,
            Modifier.graphicsLayer {
                alpha = if (like.playing) like.fill.value else if (shown) 1f else 0f
                scaleX = like.scale.value
                scaleY = scaleX
            },
            size, on,
        )
    }
}

/** A like button with room for its ring, which goes past the button's own edge. */
@Composable
fun LikeRing(like: Like, color: Color, modifier: Modifier = Modifier, button: @Composable () -> Unit) {
    Box(modifier, contentAlignment = Alignment.Center) {
        button()
        Box(
            Modifier.matchParentSize().drawBehind {
                val p = like.ring.value
                if (p < 1f) drawCircle(color.copy(alpha = 1f - p), 12.dp.toPx() * (1f + .7f * p), style = Stroke(2.dp.toPx()))
            },
        )
    }
}
