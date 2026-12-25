package app.dreepy.player.ui.common

import android.graphics.Paint
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * A wide, faint shadow around a shape and a little below it. Nothing is drawn under the shape itself, so that glass laid
 * over it stays clear.
 */
fun Modifier.softShadow(shape: Shape, strength: Float = .10f, spread: Dp = 14.dp, drop: Dp = 4.dp): Modifier = drawWithCache {
    val outline = shape.createOutline(size, layoutDirection, this)
    val path = Path().apply {
        when (outline) {
            is Outline.Rectangle -> addRect(outline.rect)
            is Outline.Rounded -> addRoundRect(outline.roundRect)
            is Outline.Generic -> addPath(outline.path)
        }
    }
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        // the shape itself is clipped away; only what spreads from it is seen
        color = android.graphics.Color.BLACK
        setShadowLayer(spread.toPx(), 0f, drop.toPx(), android.graphics.Color.argb((strength * 255).toInt(), 0, 0, 0))
    }
    onDrawBehind {
        clipPath(path, ClipOp.Difference) { drawIntoCanvas { it.nativeCanvas.drawPath(path.asAndroidPath(), paint) } }
    }
}
