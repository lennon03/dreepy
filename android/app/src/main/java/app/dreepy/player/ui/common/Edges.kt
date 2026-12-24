package app.dreepy.player.ui.common

import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp

/** A list over the player's colours thins out at its top and bottom, where it would else be cut. */
fun Modifier.fadedEdges(top: Dp, bottom: Dp): Modifier = graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }.drawWithContent {
    drawContent()
    val a = top.toPx()
    val b = bottom.toPx()
    if (a > 0f) drawRect(Brush.verticalGradient(listOf(Color.Transparent, Color.Black), 0f, a), size = Size(size.width, a), blendMode = BlendMode.DstIn)
    if (b > 0f) drawRect(
        Brush.verticalGradient(listOf(Color.Black, Color.Transparent), size.height - b, size.height), Offset(0f, size.height - b), Size(size.width, b),
        blendMode = BlendMode.DstIn,
    )
}

/** A line that may run on past its end thins out there. */
fun Modifier.fadedEnd(by: Dp): Modifier = graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }.drawWithContent {
    drawContent()
    val w = by.toPx()
    drawRect(Brush.horizontalGradient(listOf(Color.Black, Color.Transparent), size.width - w, size.width), Offset(size.width - w, 0f), Size(w, size.height), blendMode = BlendMode.DstIn)
}
