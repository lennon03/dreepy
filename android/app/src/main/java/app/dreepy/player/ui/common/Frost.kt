package app.dreepy.player.ui.common

import androidx.compose.ui.unit.Dp
import android.os.Build
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlurEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.unit.dp

/** What lies behind the floating parts, kept as a picture they can draw blurred (Android 12 and newer). */
class Behind(val layer: GraphicsLayer) {
    var coordinates: LayoutCoordinates? = null
}

/** Set around the parts that float over moving things; null elsewhere: their fill is then plain. */
val LocalBehind = staticCompositionLocalOf<Behind?> { null }

/** The blur needs RenderEffect. */
val canFrost = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

@Composable
fun rememberBehind(): Behind {
    val layer = rememberGraphicsLayer()
    return remember(layer) { Behind(layer) }
}

/** Draws as ever, and keeps the picture in `behind`. `on`: somebody will look at it. */
fun Modifier.keptAs(behind: Behind, on: Boolean): Modifier = if (!on) this else onGloballyPositioned { behind.coordinates = it }
    .drawWithContent {
        behind.layer.record { this@drawWithContent.drawContent() }
        drawLayer(behind.layer)
    }

/** What is behind this part, blurred, under `tint`; `under` is what shows where nothing lies behind. Clip before this. */
@Composable
fun Modifier.frosted(behind: Behind, tint: Color, radius: Dp = 20.dp, under: () -> Color = { Color.Black }): Modifier {
    val blur = rememberGraphicsLayer()
    var mine by remember { mutableStateOf<LayoutCoordinates?>(null) }
    return onGloballyPositioned { mine = it }.drawWithContent {
        val source = behind.coordinates
        val me = mine
        if (source != null && me != null && source.isAttached && me.isAttached) {
            val at: Offset = source.localPositionOf(me, Offset.Zero)
            val r = radius.toPx()
            blur.renderEffect = BlurEffect(r, r, TileMode.Clamp)
            blur.record {
                drawRect(under())
                translate(-at.x, -at.y) { drawLayer(behind.layer) }
            }
            drawLayer(blur)
        }
        drawRect(tint)
        drawContent()
    }
}
