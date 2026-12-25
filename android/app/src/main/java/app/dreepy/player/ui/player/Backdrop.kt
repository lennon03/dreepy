package app.dreepy.player.ui.player

import app.dreepy.player.ui.sound.BackStyle
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.BlendMode
import app.dreepy.player.ui.common.Anim
import android.graphics.Bitmap
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import app.dreepy.player.library.Song
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.common.rememberCover
import kotlin.math.max
import kotlin.math.min
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize

private val PLAIN = listOf(Color(0xFF3A4150), Color(0xFF2C3038), Color(0xFF16181D))

/** A cell's colour, its hue strengthened, no brighter than `most`. */
private fun cell(pixel: Int, most: Float): Color {
    val c = floatArrayOf((pixel shr 16 and 255).toFloat(), (pixel shr 8 and 255).toFloat(), (pixel and 255).toFloat())
    val grey = .299f * c[0] + .587f * c[1] + .114f * c[2]
    val k = min(1f, most / (if (grey == 0f) 1f else grey))
    val v = c.map { ((grey + (it - grey) * 1.3f) * k).coerceIn(0f, 255f) / 255f }
    return Color(v[0], v[1], v[2])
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

/** The cover, blown up until only its colours are left, under a shade. A tiny picture drawn large: nothing to redraw. */
@Composable
fun Backdrop(song: Song?, style: BackStyle, light: Float, modifier: Modifier = Modifier) {
    val image = rememberCover(song, 96)
    val soft = remember(image) { image?.let(::softened) }
    // how much of the shade there is: as made in the middle of the slider
    val shade = 1.7f - 1.4f * light
    fun dim(a: Float) = Color.Black.copy(alpha = (a * shade).coerceIn(0f, .96f))
    Crossfade(soft, modifier, animationSpec = tween(ms(160, Anim.SONG)), label = "backdrop") { picture ->
        Canvas(Modifier.fillMaxSize()) {
            if (picture == null) {
                drawRect(if (style == BackStyle.DARK) Brush.verticalGradient(listOf(Color(0xFF121213), Color(0xFF121213))) else Brush.verticalGradient(PLAIN))
                return@Canvas
            }
            // larger than the screen, so that the edges' own colours do not sit at the edges
            val side = max(size.width, size.height) * 1.5f
            drawImage(
                picture, dstOffset = IntOffset(((size.width - side) / 2).toInt(), ((size.height - side) / 2).toInt()),
                dstSize = IntSize(side.toInt(), side.toInt()), filterQuality = FilterQuality.High,
            )
            drawRect(
                if (style == BackStyle.DARK) Brush.verticalGradient(0f to dim(.7f), 1f to dim(.9f))
                else Brush.verticalGradient(0f to dim(.22f), .55f to dim(.38f), 1f to dim(.55f)),
            )
        }
    }
}

/** The cover itself over the top of the screen, running out into the colours under the controls. */
@Composable
fun FullCover(song: Song?, modifier: Modifier = Modifier) {
    val image = rememberCover(song, 1024)
    Crossfade(image, modifier, animationSpec = tween(ms(160, Anim.SONG)), label = "cover ground") { picture ->
        Canvas(Modifier.fillMaxSize().graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }) {
            if (picture == null) return@Canvas
            val high = min(size.height * .66f, size.width * 1.4f)
            // cut to fill, about its middle
            val k = max(size.width / picture.width, high / picture.height)
            val w = (size.width / k).toInt().coerceIn(1, picture.width)
            val h = (high / k).toInt().coerceIn(1, picture.height)
            drawImage(
                picture, srcOffset = IntOffset((picture.width - w) / 2, (picture.height - h) / 2), srcSize = IntSize(w, h),
                dstSize = IntSize(size.width.toInt(), high.toInt()), filterQuality = FilterQuality.High,
            )
            drawRect(Brush.verticalGradient(.62f to Color.Black, 1f to Color.Transparent, startY = 0f, endY = high), blendMode = BlendMode.DstIn)
        }
    }
}

/** A 5 by 5 picture of the cover, its colours strengthened and none too bright for white text. */
private fun softened(image: ImageBitmap): ImageBitmap? = try {
    val source = image.asAndroidBitmap()
    val readable = if (source.config == Bitmap.Config.HARDWARE) source.copy(Bitmap.Config.ARGB_8888, false) else source
    val small = Bitmap.createScaledBitmap(readable, 5, 5, true)
    val out = IntArray(25) { cell(small.getPixel(it % 5, it / 5), 105f).toArgb() }
    Bitmap.createBitmap(out, 5, 5, Bitmap.Config.ARGB_8888).asImageBitmap()
} catch (e: IllegalArgumentException) {
    null
}
