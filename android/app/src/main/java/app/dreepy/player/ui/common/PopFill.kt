package app.dreepy.player.ui.common

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.unit.Dp

/** A chip's fill while it is on: it fades in as it grows the last tenth. */
@Composable
fun Modifier.popFill(on: Boolean, color: Color, corner: Dp): Modifier {
    if (!LocalMotion.current[Anim.ICONS]) return if (on) clip(RoundedCornerShape(corner)).background(color) else this
    val t = remember { Animatable(if (on) 1f else 0f) }
    val length = ms(140)
    LaunchedEffect(on) { t.animateTo(if (on) 1f else 0f, tween(length, easing = EaseOut)) }
    return drawBehind {
        val p = t.value
        if (p > 0f) scale(.9f + .1f * p) { drawRoundRect(color.copy(alpha = color.alpha * p), cornerRadius = CornerRadius(corner.toPx())) }
    }
}
