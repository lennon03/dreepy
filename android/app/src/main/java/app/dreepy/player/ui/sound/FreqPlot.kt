package app.dreepy.player.ui.sound

import app.dreepy.player.ui.theme.LocalPalette
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.dreepy.player.ui.theme.Dreepy
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

data class PlotLine(val name: String, val ys: List<Double>, val color: Color, val dashed: Boolean = false, val thin: Boolean = false)
data class PlotArea(val color: Color, val from: List<Double>, val to: List<Double>)

private fun logX(f: Double, x0: Float, w: Float) = x0 + (ln(f / 20) / ln(1000.0)).toFloat() * w

/** The frequency response plot (web FreqGraph): tap or drag to read values; the legend is under it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FreqPlot(
    freqs: List<Double>,
    lines: List<PlotLine>,
    areas: List<PlotArea> = emptyList(),
    height: Dp = 200.dp,
    yExtra: List<List<Double>> = emptyList(),
) {
    val measure = rememberTextMeasurer()
    var hover by remember { mutableStateOf<Int?>(null) }
    val all = (lines.flatMap { it.ys } + yExtra.flatten()).filter { it.isFinite() }
    val lo0 = all.minOrNull() ?: 55.0
    val hi0 = all.maxOrNull() ?: 65.0
    val step = niceStep(max(10.0, hi0 - lo0), 4)
    val lo = floor((lo0 - 1) / step) * step
    val hi = ceil((hi0 + 1) / step) * step
    Column {
        val pal = LocalPalette.current
        val axis = AxisStyle
        Canvas(
            Modifier.fillMaxWidth().height(height + 40.dp).semantics { contentDescription = "Frequency response" }
                .pointerInput(freqs) {
                    detectTapGestures { p ->
                        val t = (p.x - 34.dp.toPx()) / (size.width - 50.dp.toPx())
                        hover = if (t in 0f..1f) (t * (freqs.size - 1)).roundToInt().let { if (it == hover) null else it } else null
                    }
                },
        ) {
            val x0 = 34.dp.toPx()
            val top = 18.dp.toPx()
            val w = max(100f, size.width - 50.dp.toPx())
            val h = height.toPx()
            val bottom = top + h
            fun y(v: Double) = top + h - ((v - lo) / (hi - lo)).toFloat() * h
            val xs = freqs.map { logX(it, x0, w) }
            var v = ceil(lo / (step * 2)) * step * 2
            while (v <= hi + 1e-6) {
                drawLine(GridColor, Offset(x0, y(v)), Offset(x0 + w, y(v)))
                label(measure, if (v < 0) dbTick(v) else trimNumber(v, 1), x0 - 6.dp.toPx(), y(v) + 4.dp.toPx(), Anchor.END, style = axis)
                v += step * 2
            }
            label(measure, "dB", x0 - 6.dp.toPx(), top - 6.dp.toPx(), Anchor.END, style = axis)
            for (f in listOf(100.0, 1000.0, 10000.0)) drawLine(GridColor, Offset(logX(f, x0, w), top), Offset(logX(f, x0, w), bottom))
            for ((f, t) in listOf(20.0 to "20", 100.0 to "100\u00a0Hz", 1000.0 to "1\u00a0kHz", 10000.0 to "10\u00a0kHz")) {
                label(measure, t, logX(f, x0, w), bottom + 16.dp.toPx(), style = axis)
            }
            for (a in areas) drawPath(band(xs, a.from.map(::y), a.to.map(::y)), a.color, alpha = 0.32f)
            for ((name, a, b) in listOf(Triple("Bass", 20.0, 250.0), Triple("Mids", 250.0, 4000.0), Triple("Treble", 4000.0, 20000.0))) {
                label(measure, name, (logX(a, x0, w) + logX(b, x0, w)) / 2, bottom - 6.dp.toPx(), style = axis.copy(color = pal.textOff))
            }
            // the first line is drawn last, on top
            for (l in lines.asReversed()) {
                val dash = if (l.dashed) PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 4.dp.toPx())) else null
                drawPath(polyline(xs, l.ys.map(::y)), l.color, style = Stroke((if (l.thin) 1.5.dp else 2.dp).toPx(), pathEffect = dash))
            }
            hover?.takeIf { it < xs.size }?.let { i ->
                drawLine(pal.text2, Offset(xs[i], top), Offset(xs[i], bottom))
                for (l in lines) drawCircle(l.color, 4.dp.toPx(), Offset(xs[i], y(l.ys[i])))
            }
        }
        FlowRow(Modifier.padding(start = 34.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            hover?.takeIf { it < freqs.size }?.let { i -> Text(formatHz(freqs[i]), style = Hint) }
            for (l in lines) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Dot(l.color, 8.dp)
                    Text(l.name + (hover?.takeIf { it < l.ys.size }?.let { " " + fixed(l.ys[it], 1) + " dB" } ?: ""), style = Hint)
                }
            }
        }
    }
}
