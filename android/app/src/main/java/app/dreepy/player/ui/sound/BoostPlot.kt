package app.dreepy.player.ui.sound

import app.dreepy.player.ui.theme.LocalPalette
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.conflate
import app.dreepy.core.MathResult
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.LaunchedEffect
import app.dreepy.player.ui.common.LocalCompute
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.dreepy.core.Settings
import app.dreepy.core.TrackLevel
import app.dreepy.player.ui.theme.Dreepy
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** A dot of Set by ear or of a saved result: a boost chosen for one group at one level. */
data class BoostDot(val levelDb: Double, val id: String, val boost: Double)

/** Inside Set by ear: its dots and the curve through them stand in for the profile's curves. */
data class EarView(
    val dots: List<BoostDot>,
    val groups: List<String>,
    val curve: (String, Double) -> Double,
    /** The values now are the curve's, not what plays. */
    val blind: Boolean = false,
    val rings: List<BoostDot> = emptyList(),
    val next: Double? = null,
    val onDrag: ((Double, String, Double) -> Unit)? = null,
)

private class Known(val s: Settings, val track: TrackLevel?, val levels: List<Double>, val out: List<MathResult>) {
    fun fits(s: Settings, track: TrackLevel?, levels: List<Double>) = this.s == s && this.track == track && this.levels == levels
}

/** The last curves worked out: the page that opens next has them at once. */
private var known: Known? = null

/**
 * What the chain does at each level. That is some forty rounds of the core's math, longer than a frame has on a phone: it is
 * done away from the main thread, one at a time and always for the newest settings, so that a slider that is dragged stays
 * with the finger and the curves follow.
 */
@Composable
private fun rememberCurves(s: Settings, track: TrackLevel?, levels: List<Double>): List<MathResult> {
    val on = s.slim().copy(volumeEqEnabled = true)
    val compute = LocalCompute.current
    var out by remember { mutableStateOf(known?.takeIf { it.fits(on, track, levels) }?.out ?: emptyList()) }
    val wanted by rememberUpdatedState(Triple(on, track, levels))
    LaunchedEffect(compute) {
        snapshotFlow { wanted }.conflate().collect { (a, b, c) ->
            out = known?.takeIf { it.fits(a, b, c) }?.out ?: withContext(compute) { atLevels(a, b, c) }.also { known = Known(a, b, c, it) }
        }
    }
    return out
}

/**
 * Boost by volume (web BoostChart), quiet on the left. `hollow`: a result's dots as rings; `fits`: dashed curves of the
 * fitted type by group id. `original`: the curves are flat while the original is held.
 */
@Composable
fun BoostPlot(
    s: Settings,
    track: TrackLevel?,
    level: Double,
    ear: EarView? = null,
    hollow: List<BoostDot> = emptyList(),
    fits: Map<String, (Double) -> Double> = emptyMap(),
    original: Boolean = false,
    override: Map<String, Double>? = null,
    height: Dp = 210.dp,
    names: Boolean = false,
) {
    val measure = rememberTextMeasurer()
    val scale = remember(s.markers, s.gear) { Scale(s) }
    val marks = remember(s.markers) { marksOf(s.markers) }
    val n = 41
    // the level axis grows to hold the preview's level and the dots
    val range = remember(s.markers, s.gear, s.lowMarginDb, level, ear?.dots) {
        val (lo, hi) = chartRange(s)
        var a = lo
        var b = hi
        for (v in listOf(level) + ear?.dots.orEmpty().map { it.levelDb }) {
            if (!v.isFinite()) continue
            if (v < lo) a = min(a, v - min(3.0, lo - v))
            if (v > hi) b = max(b, v + min(3.0, v - hi))
        }
        a to b
    }
    val levels = remember(range) { (0 until n).map { range.first + (range.second - range.first) * it / (n - 1) } }
    // Set by ear brings its own curves
    val all = if (ear != null) emptyList() else rememberCurves(s, track, levels)
    val shownGroups = s.groups.mapIndexed { i, g -> i to g }.filter { ear == null || it.second.id in ear.groups }
    val curves = (if (ear == null && all.isEmpty()) emptyList() else shownGroups).map { (i, g) ->
        Triple(i, g.id, if (ear != null) levels.map { ear.curve(g.id, it) } else all.map { r -> r.groups.getOrNull(i)?.boostDb ?: 0.0 })
    }
    val now = remember(s.slim(), track, level, ear?.blind, override, ear?.curve) {
        atLevel(s.copy(volumeEqEnabled = true), track, level, override).groups.mapIndexed { i, g ->
            Triple(i, g.id, if (ear?.blind == true) ear.curve(g.id, level) else g.boostDb)
        }.filter { ear == null || it.second in ear.groups }
    }
    val fitLines = fits.map { (id, f) -> Triple(s.groups.indexOfFirst { it.id == id }, id, levels.map(f)) }.filter { it.first >= 0 }
    val inside = { d: BoostDot -> d.levelDb >= range.first - 0.01 && d.levelDb <= range.second + 0.01 && d.boost.isFinite() }
    val dots = ear?.dots.orEmpty().filter(inside)
    val wanted = dbScale(
        curves.flatMap { it.third } + now.map { it.third } + fitLines.flatMap { it.third } + hollow.map { it.boost } +
            dots.map { it.boost } + ear?.rings.orEmpty().map { it.boost },
    )
    var held by remember { mutableStateOf<DbScale?>(null) } // the axis stays put while a dot is dragged
    val yr = held ?: wanted
    val index = { id: String -> s.groups.indexOfFirst { it.id == id } }
    var hover by remember { mutableStateOf<Int?>(null) }
    val off = offText(s).isNotEmpty()

    val density = LocalDensity.current
    val t = with(density) { 22.dp.toPx() }
    val left = with(density) { 34.dp.toPx() }
    val right = with(density) { 14.dp.toPx() }
    val ph = with(density) { height.toPx() }
    val state = rememberUpdatedState(Geometry(range, yr, dots, ear?.onDrag, wanted))

    val nameRows = if (names && marks.isNotEmpty()) 2 else 0
    val pal = LocalPalette.current
    val axis = AxisStyle
    Canvas(
        Modifier.fillMaxWidth().height(height + 22.dp + 26.dp + (16 * nameRows).dp)
            .semantics { contentDescription = "Boost by volume" }
            .pointerInput(Unit) {
                detectTapGestures { p ->
                    val w = size.width - left - right
                    val at = (p.x - left) / w
                    hover = if (at in 0f..1f) (at * (n - 1)).roundToInt().let { if (it == hover) null else it } else null
                }
            }
            .pointerInput(ear?.onDrag != null) {
                if (ear?.onDrag == null) return@pointerInput
                var grabbed: BoostDot? = null
                var offset = 0f
                detectDragGestures(
                    onDragStart = { p ->
                        val g = state.value
                        val w = size.width - left - right
                        fun x(l: Double) = left + ((l - g.range.first) / (g.range.second - g.range.first)).toFloat() * w
                        fun y(v: Double) = t + ph - ((v - g.scale.low) / (g.scale.top - g.scale.low)).toFloat() * ph
                        val near = g.dots.minByOrNull { d -> (x(d.levelDb) - p.x).let { it * it } + (y(d.boost) - p.y).let { it * it } }
                        grabbed = near?.takeIf { abs(x(it.levelDb) - p.x) < 24.dp.toPx() && abs(y(it.boost) - p.y) < 28.dp.toPx() }
                        grabbed?.let { offset = y(it.boost) - p.y; held = g.wanted }
                    },
                    onDragEnd = { grabbed = null; held = null },
                    onDragCancel = { grabbed = null; held = null },
                ) { change, _ ->
                    val d = grabbed ?: return@detectDragGestures
                    change.consume()
                    val g = state.value
                    val per = (g.scale.top - g.scale.low) / ph
                    val v = g.scale.top - (change.position.y + offset - t) * per
                    val past = (t - 8.dp.toPx()) * per
                    g.onDrag?.invoke(d.levelDb, d.id, Math.round(v.coerceIn(g.scale.low - past, g.scale.top + past) * 10) / 10.0)
                }
            },
    ) {
        val pw = max(100f, size.width - left - right)
        fun x(l: Double) = left + ((l - range.first) / (range.second - range.first)).toFloat() * pw
        fun y(v: Double) = t + ph - ((v - yr.low) / (yr.top - yr.low)).toFloat() * ph
        fun yc(v: Double) = y(if (original) 0.0 else v)
        val xs = levels.map(::x)
        var v = yr.low
        while (v <= yr.top + 1e-6) {
            drawLine(if (v == 0.0) pal.textOff else GridColor, Offset(left, y(v)), Offset(left + pw, y(v)))
            label(measure, dbTick(v), left - 6.dp.toPx(), y(v) + 4.dp.toPx(), Anchor.END, style = axis)
            v += yr.step
        }
        label(measure, "dB", left - 6.dp.toPx(), t - 8.dp.toPx(), Anchor.END, style = axis)
        val dash = PathEffect.dashPathEffect(floatArrayOf(2.dp.toPx(), 4.dp.toPx()))
        val shownMarks = marks.filter { it.db >= range.first && it.db <= range.second }
        for (m in shownMarks) drawLine(pal.textOff, Offset(x(m.db), t), Offset(x(m.db), t + ph), pathEffect = dash)
        // ticks at round percent values, skipping any whose label would run into the last
        val p0 = scale.pct(range.first)
        val p1 = scale.pct(range.second)
        val step = niceStep(p1 - p0, if (size.width < 480.dp.toPx()) 2 else 5)
        var last = -1000f
        var p = kotlin.math.ceil(p0 / step - 1e-9) * step
        while (p <= p1 + 1e-9) {
            val px = x(scale.db(p))
            if (p > -1e-9 && px - last >= 40.dp.toPx()) {
                label(measure, "${p.roundToInt()}%", min(px, size.width - 14.dp.toPx()), t + ph + 17.dp.toPx(), style = axis)
                last = px
            }
            p += step
        }
        if (nameRows > 0) {
            val cur = passedMark(shownMarks.map { it.db }, level)
            val cw = 3.1.dp.toPx()
            for (name in fitNames(shownMarks.map { NameMark(it.name, x(it.db)) }, cur, left - 8.dp.toPx(), size.width, nameCut(size.width.toDp().value), cw)) {
                label(measure, name.text, name.x, t + ph + 34.dp.toPx() + name.row * 16.dp.toPx(), style = axis.copy(color = if (name.i == cur) pal.text else pal.text2))
            }
        }
        val nowX = x(level.coerceIn(range.first, range.second))
        drawLine(pal.text, Offset(nowX, t), Offset(nowX, t + ph), 1.5.dp.toPx())
        val faint = ear != null && ear.dots.isEmpty()
        val alpha = if (off) 0.45f else if (faint) 0.45f else 1f
        for ((i, _, ys) in curves) drawPath(polyline(xs, ys.map(::yc)), groupColor(i), alpha, Stroke(2.dp.toPx()))
        val long = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx()))
        for ((i, _, ys) in fitLines) drawPath(polyline(xs, ys.map(::y)), groupColor(i), 0.85f, Stroke(2.dp.toPx(), pathEffect = long))
        fun ring(at: Offset, color: androidx.compose.ui.graphics.Color, r: Float = 6.dp.toPx()) {
            drawCircle(pal.bg1, r, at)
            drawCircle(color, r, at, style = Stroke(2.5.dp.toPx()))
        }
        for (d in hollow.filter(inside)) ring(Offset(x(d.levelDb), y(d.boost)), groupColor(index(d.id)))
        ear?.next?.takeIf { it >= range.first && it <= range.second }?.let { next ->
            for ((i, id, _) in curves) {
                drawCircle(groupColor(i), 6.dp.toPx(), Offset(x(next), y(ear.curve(id, next))), style = Stroke(1.5.dp.toPx(), pathEffect = dash))
            }
        }
        for ((i, _, boost) in now) drawCircle(groupColor(i), 5.dp.toPx(), Offset(nowX, yc(boost)), alpha = alpha)
        for (d in ear?.rings.orEmpty().filter(inside)) ring(Offset(x(d.levelDb), y(d.boost)), groupColor(index(d.id)))
        for (d in dots) drawCircle(groupColor(index(d.id)), (if (ear?.onDrag != null) 8 else 6).dp.toPx(), Offset(x(d.levelDb), y(d.boost)))
        hover?.takeIf { it < xs.size }?.let { h ->
            drawLine(pal.text2, Offset(xs[h], t), Offset(xs[h], t + ph))
            val flip = xs[h] > left + pw - 90.dp.toPx()
            val tx = if (flip) xs[h] - 8.dp.toPx() else xs[h] + 8.dp.toPx()
            val anchor = if (flip) Anchor.END else Anchor.START
            label(measure, scale.text(levels[h]), tx, t + 12.dp.toPx(), anchor, style = axis.copy(color = pal.text))
            curves.forEachIndexed { k, (i, _, ys) ->
                drawCircle(groupColor(i), 4.dp.toPx(), Offset(xs[h], y(ys[h])))
                label(measure, "${sgn(ys[h])}\u00a0dB", tx, t + (30 + 16 * k).dp.toPx(), anchor, style = axis.copy(color = groupColor(i)))
            }
        }
    }
}

private class Geometry(
    val range: Pair<Double, Double>,
    val scale: DbScale,
    val dots: List<BoostDot>,
    val onDrag: ((Double, String, Double) -> Unit)?,
    val wanted: DbScale,
)
