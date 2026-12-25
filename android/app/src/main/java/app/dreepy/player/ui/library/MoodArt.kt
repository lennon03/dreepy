package app.dreepy.player.ui.library

import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope

/** The drawings on the big cards of Home, made from shapes so that there is one for any library. */
enum class Mood(internal val colours: List<Color>) {
    FOLDS(listOf(Color(0xFF241A7A), Color(0xFF6A2BC4), Color(0xFF1F8E8A), Color(0xFF3BC0A0))),
    RAYS(listOf(Color(0xFFD9265B), Color(0xFFF25C3A), Color(0xFFF7A23B), Color(0xFFB01D6E))),
    ORBS(listOf(Color(0xFF0E4D45), Color(0xFF1F9E78), Color(0xFF7ED8A8), Color(0xFF0B332E))),
    PEAKS(listOf(Color(0xFF12245C), Color(0xFF2C62C9), Color(0xFF55B7E8), Color(0xFF0C1738))),
    TILES(listOf(Color(0xFF4A1259), Color(0xFFA12C8F), Color(0xFFF2739B), Color(0xFF2A0A33))),
}

private fun DrawScope.shape(colour: Color, vararg at: Float) {
    val path = Path().apply {
        moveTo(at[0] * size.width, at[1] * size.height)
        for (i in 2 until at.size step 2) lineTo(at[i] * size.width, at[i + 1] * size.height)
        close()
    }
    drawPath(path, colour)
}

@Composable
fun MoodArt(mood: Mood, modifier: Modifier = Modifier) {
    val (a, b, c, d) = mood.colours
    Canvas(modifier) {
        drawRect(Brush.linearGradient(listOf(a, b), Offset.Zero, Offset(size.width, size.height)))
        when (mood) {
            // long folded arrowheads, one inside the other
            Mood.FOLDS -> {
                shape(c.copy(alpha = .9f), 0f, 0f, 1f, .38f, 0f, .76f)
                shape(d.copy(alpha = .75f), 0f, 0f, 1f, .38f, 0f, .30f)
                shape(a, 0f, .14f, .72f, .40f, 0f, .66f)
                shape(b.copy(alpha = .85f), 0f, .14f, .72f, .40f, 0f, .38f)
                shape(c.copy(alpha = .55f), 1f, .02f, 1f, .74f, .62f, .38f)
            }
            Mood.RAYS -> {
                val cuts = floatArrayOf(-.1f, .16f, .30f, .52f, .66f, .9f, 1.1f, 1.4f)
                for (i in 0 until cuts.size - 1) shape(if (i % 2 == 0) c.copy(alpha = .8f - i * .07f) else d.copy(alpha = .65f), 0f, 1f, 1f, cuts[i] - .2f, 1f, cuts[i + 1] - .2f)
                shape(a.copy(alpha = .55f), 0f, 1f, 0f, .12f, .42f, .62f)
            }
            Mood.ORBS -> {
                drawCircle(c.copy(alpha = .9f), size.width * .30f, Offset(size.width * .34f, size.height * .28f))
                drawCircle(d, size.width * .20f, Offset(size.width * .76f, size.height * .42f))
                drawCircle(Color.White.copy(alpha = .16f), size.width * .25f, Offset(size.width * .48f, size.height * .53f))
                drawCircle(c.copy(alpha = .4f), size.width * .10f, Offset(size.width * .83f, size.height * .14f))
            }
            Mood.PEAKS -> {
                shape(c.copy(alpha = .75f), -.1f, .72f, .34f, .16f, .78f, .72f)
                shape(b, .22f, .72f, .66f, .28f, 1.12f, .72f)
                shape(Color.White.copy(alpha = .22f), .34f, .16f, .47f, .33f, .22f, .33f)
                shape(d, -.1f, .72f, .5f, .50f, 1.1f, .78f, 1.1f, 1f, -.1f, 1f)
                drawCircle(Color.White.copy(alpha = .8f), size.width * .07f, Offset(size.width * .78f, size.height * .16f))
            }
            Mood.TILES -> {
                val side = size.width / 3
                for (row in 0..5) for (col in 0..2) {
                    val x = col * side
                    val y = row * side
                    val tone = listOf(c, a, b, d)[(row * 5 + col * 3) % 4]
                    if ((row + col) % 3 == 0) drawArc(tone, 90f * ((row + col * 2) % 4), 180f, true, Offset(x, y), Size(side, side))
                    else {
                        val flip = (row + col) % 2 == 0
                        val path = Path().apply {
                            moveTo(x, if (flip) y else y + side)
                            lineTo(x + side, if (flip) y + side else y)
                            lineTo(x + side, if (flip) y else y + side)
                            close()
                        }
                        drawPath(path, tone.copy(alpha = .9f))
                    }
                }
            }
        }
    }
}
