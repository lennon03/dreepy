package app.dreepy.player.ui.player

import app.dreepy.player.ui.common.Anim
import android.graphics.Bitmap
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import app.dreepy.player.library.Song
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.common.rememberCover
import kotlin.math.min

private val PLAIN = listOf(Color(0xFF3A4150), Color(0xFF2C3038), Color(0xFF16181D))

/** A cell's colour, its hue strengthened, no brighter than `most`. */
private fun cell(pixel: Int, most: Float): Color {
    val c = floatArrayOf((pixel shr 16 and 255).toFloat(), (pixel shr 8 and 255).toFloat(), (pixel and 255).toFloat())
    val grey = .299f * c[0] + .587f * c[1] + .114f * c[2]
    val k = min(1f, most / (if (grey == 0f) 1f else grey))
    val v = c.map { ((grey + (it - grey) * 1.3f) * k).coerceIn(0f, 255f) / 255f }
    return Color(v[0], v[1], v[2])
}

private fun colorsOf(image: ImageBitmap): List<Color> = try {
    val source = image.asAndroidBitmap()
    val soft = if (source.config == Bitmap.Config.HARDWARE) source.copy(Bitmap.Config.ARGB_8888, false) else source
    val small = Bitmap.createScaledBitmap(soft, 3, 3, true)
    listOf(cell(small.getPixel(0, 0), 92f), cell(small.getPixel(2, 1), 80f), cell(small.getPixel(1, 2), 38f))
} catch (e: IllegalArgumentException) {
    PLAIN
}

/** A cover's colour as a ground for text: its middle, very dark. */
fun tintOf(image: ImageBitmap): Color {
    val c = try {
        val source = image.asAndroidBitmap()
        val soft = if (source.config == Bitmap.Config.HARDWARE) source.copy(Bitmap.Config.ARGB_8888, false) else source
        val small = Bitmap.createScaledBitmap(soft, 3, 3, true)
        val pixels = (0..8).map { small.getPixel(it % 3, it / 3) }
        fun mean(shift: Int) = pixels.sumOf { it shr shift and 255 } / pixels.size
        (mean(16) shl 16) or (mean(8) shl 8) or mean(0)
    } catch (e: IllegalArgumentException) {
        return Color.Black
    }
    return cell(c, 28f)
}

/** Soft colour fields from the cover, behind the player: gradients, nothing to redraw. */
@Composable
fun Backdrop(song: Song?, on: Boolean, modifier: Modifier = Modifier) {
    val image = rememberCover(song.takeIf { on }, 96)
    val colors = remember(image) { image?.let(::colorsOf) ?: PLAIN }
    Crossfade(colors, modifier, animationSpec = tween(ms(160, Anim.SONG)), label = "backdrop") { (a, b, c) ->
        Canvas(Modifier.fillMaxSize()) {
            drawRect(if (on) c else Color(0xFF121213))
            if (!on) return@Canvas
            fun field(color: Color, center: Offset, radius: Float) =
                drawRect(Brush.radialGradient(listOf(color, Color.Transparent), center, radius))
            field(a, Offset(size.width * .15f, 0f), size.width * 1.4f)
            field(b, Offset(size.width, size.height * .45f), size.width * 1.1f)
        }
    }
}
