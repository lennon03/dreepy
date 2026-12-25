package app.dreepy.player.ui.sound

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.unit.sp
import app.dreepy.player.ui.theme.Dreepy

// Drawing bits the two plots share. Positions are in px; `dp` turns the web's sizes into them.

val AxisStyle: TextStyle @androidx.compose.runtime.Composable @androidx.compose.runtime.ReadOnlyComposable get() = TextStyle(color = Dreepy.text2, fontSize = 11.sp, fontFeatureSettings = "tnum")
val GridColor = Color(0x33909099)

enum class Anchor { START, MIDDLE, END }

/** `y` is the baseline's middle of the text, as SVG's text has its baseline at y. */
fun DrawScope.label(m: TextMeasurer, text: String, x: Float, y: Float, anchor: Anchor = Anchor.MIDDLE, style: TextStyle) {
    val t = m.measure(text, style, maxLines = 1)
    val left = when (anchor) {
        Anchor.START -> x
        Anchor.MIDDLE -> x - t.size.width / 2f
        Anchor.END -> x - t.size.width
    }
    drawText(t, topLeft = androidx.compose.ui.geometry.Offset(left, y - t.firstBaseline))
}

fun polyline(xs: List<Float>, ys: List<Float>): Path {
    val p = Path()
    var started = false
    for (i in xs.indices) {
        if (!ys[i].isFinite()) continue
        if (started) p.lineTo(xs[i], ys[i]) else p.moveTo(xs[i], ys[i])
        started = true
    }
    return p
}

/** The area between two lines over the same xs. */
fun band(xs: List<Float>, from: List<Float>, to: List<Float>): Path {
    val p = polyline(xs, from)
    for (i in xs.indices.reversed()) p.lineTo(xs[i], to[i])
    p.close()
    return p
}
