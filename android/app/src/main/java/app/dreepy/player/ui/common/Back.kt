package app.dreepy.player.ui.common

import androidx.activity.compose.BackHandler
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.getValue
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.launch

/**
 * Back that shows where it goes while the finger draws it (Android 14 and newer; before that, and with the toggle off, a
 * plain Back). Returns how far it is drawn, 0 to 1, for a layer block. `onMove` hears the same, and 1 once it is done.
 */
@Composable
fun peekBack(enabled: Boolean, onMove: (Float) -> Unit = {}, onBack: () -> Unit): Animatable<Float, AnimationVector1D> {
    val drawn = remember { Animatable(0f) }
    if (!LocalMotion.current[Anim.BACK]) {
        BackHandler(enabled, onBack)
        return drawn
    }
    val scope = rememberCoroutineScope()
    val pace = LocalPace.current
    val length = ms(200)
    val move by rememberUpdatedState(onMove)
    val back by rememberUpdatedState(onBack)
    PredictiveBackHandler(enabled) { events ->
        try {
            var far = false
            events.collect {
                far = true
                drawn.snapTo(it.progress)
                move(it.progress)
            }
            back()
            if (far) {
                move(1f)
                // on into the way out
                scope.launch { drawn.animateTo(1f, tween(length, easing = EaseOut)) }
            }
        } catch (e: CancellationException) {
            move(0f)
            scope.launch { drawn.animateTo(0f, snapSpring(pace, .002f)) }
            throw e
        }
    }
    return drawn
}
