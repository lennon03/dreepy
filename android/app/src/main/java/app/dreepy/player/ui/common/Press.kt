package app.dreepy.player.ui.common

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.animation.core.tween
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.node.LayoutModifierNode
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.node.invalidatePlacement
import androidx.compose.ui.unit.Constraints
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/** The source a button shares with [press]; null while press feedback is off, so `clickable` keeps its own. */
@Composable
fun pressSource(): MutableInteractionSource? = if (LocalMotion.current[Anim.PRESS]) remember { MutableInteractionSource() } else null

/** Gives under the finger, to `to` of its size, and pops back. Nothing is made or drawn differently until a first press. */
@Composable
fun Modifier.press(source: InteractionSource?, to: Float): Modifier =
    if (source == null) this else this then PressElement(source, to, LocalPace.current)

private data class PressElement(val source: InteractionSource, val to: Float, val pace: Float) : ModifierNodeElement<PressNode>() {
    override fun create() = PressNode(source, to, pace)

    override fun update(node: PressNode) {
        node.to = to
        node.pace = pace
        node.listen(source)
    }
}

private class PressNode(private var source: InteractionSource, var to: Float, var pace: Float) : Modifier.Node(), LayoutModifierNode {
    private var scale: Animatable<Float, AnimationVector1D>? = null
    private var listening: Job? = null

    override fun onAttach() = start()

    fun listen(next: InteractionSource) {
        if (next === source) return
        source = next
        if (isAttached) start()
    }

    override fun onReset() {
        scale = null
    }

    private fun start() {
        listening?.cancel()
        listening = coroutineScope.launch {
            var down: Job? = null
            var up: Job? = null
            source.interactions.collect { interaction ->
                if (interaction is PressInteraction.Press) {
                    up?.cancel()
                    val s = scale ?: Animatable(1f).also {
                        scale = it
                        invalidatePlacement()
                    }
                    down = launch { s.animateTo(to, tween((80 * pace).toInt())) }
                } else if (interaction is PressInteraction.Release || interaction is PressInteraction.Cancel) {
                    // a quick tap still shows: the way down is finished first
                    up = launch {
                        down?.join()
                        scale?.animateTo(1f, popSpring(pace, .001f))
                    }
                }
            }
        }
    }

    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        val placeable = measurable.measure(constraints)
        return layout(placeable.width, placeable.height) {
            val s = scale
            if (s == null) placeable.place(0, 0)
            else placeable.placeWithLayer(0, 0) {
                scaleX = s.value
                scaleY = s.value
            }
        }
    }
}
