package app.dreepy.player.ui.sound

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.dreepy.core.CurveData
import app.dreepy.core.CurvePoint
import app.dreepy.core.Filter
import app.dreepy.core.MathResult
import app.dreepy.core.Settings
import app.dreepy.core.TrackLevel
import app.dreepy.core.combinedResponseDb
import app.dreepy.core.interpolateCurve
import app.dreepy.core.logFreqs
import app.dreepy.core.originalLevel
import app.dreepy.core.targetShift
import app.dreepy.player.ui.theme.Dreepy

/** The frequency graphs draw the curves level with this: 60 dB at 500 Hz. */
const val NORM_DB = 60.0
private const val NORM_HZ = 500.0

fun normOffset(iem: CurveData?): Double = if (iem == null) 0.0 else NORM_DB - interpolateCurve(iem.points, listOf(NORM_HZ))[0]

/** The gear's and the target's curves of the settings. */
data class GearCurves(val iem: CurveData?, val target: CurveData?)

@Composable
fun rememberGearCurves(s: Settings): GearCurves {
    val context = LocalContext.current
    return remember(s.gear.iemCurveId, s.gear.targetCurveId) {
        val store = CurveStore(context)
        GearCurves(store.get(s.gear.iemCurveId), store.get(s.gear.targetCurveId))
    }
}

fun response(filters: List<Filter>, freqs: List<Double>): List<Double> =
    if (filters.isEmpty()) freqs.map { 0.0 } else combinedResponseDb(filters, freqs, SR)

private fun allFilters(r: MathResult) = r.fixed + r.groups.flatMap { it.filters }

/**
 * The frequency response preview (web ResponseGraph): the gear's curve with the EQ at `level`, the target, and the same axes
 * whatever the level. `override`: boosts by group id drawn instead of the curves.
 */
@Composable
fun ResponsePlot(
    s: Settings,
    track: TrackLevel?,
    level: Double,
    override: Map<String, Double>? = null,
    original: Boolean = false,
    height: Dp = 200.dp,
) {
    val curves = rememberGearCurves(s)
    val freqs = remember { logFreqs(200u) }
    val strong = Dreepy.text
    val faint = Dreepy.textOff
    val model = remember(s.slim(), track, level, override, original, curves, strong, faint) {
        fun heard(r: MathResult) = if (original) originalLevel(r) else r
        val res = heard(atLevel(s, track, level, override))
        val fixedRes = heard(atLevel(s.copy(volumeEqEnabled = false), track, level, override))
        val iem = curves.iem
        val offset = normOffset(iem)
        val iemY = if (iem == null) freqs.map { NORM_DB } else interpolateCurve(iem.points, freqs).map { it + offset }
        val boosting = offText(s).isEmpty()
        val withY = iemY.zip(response(allFilters(res), freqs), Double::plus)
        val withoutY = iemY.zip(response(allFilters(fixedRes), freqs), Double::plus)
        val lines = buildList {
            if (boosting) add(PlotLine("With boost", withY, strong))
            add(PlotLine("Without", withoutY, faint, thin = true))
            targetLine(curves, freqs, offset, faint)?.let(::add)
        }
        // what each group adds, stacked in its colour; a cut would lay one part over another: then one plain area
        val areas = if (!boosting) emptyList()
        else if (res.groups.any { it.boostDb < -0.05 }) listOf(PlotArea(faint, withoutY, withY))
        else {
            var from = withoutY
            res.groups.mapIndexed { i, g ->
                val to = from.zip(response(g.filters, freqs), Double::plus)
                PlotArea(groupColor(i), from, to).also { from = to }
            }
        }
        // the axes come from both ends of the level slider with all EQ on, so the graph stays put
        val on = s.copy(fixedEnabled = true, volumeEqEnabled = true)
        val (lo, hi) = previewRange(s)
        val ends = listOf(lo, hi).map { db -> iemY.zip(response(allFilters(atLevel(on, track, db)), freqs), Double::plus) }
        Triple(lines, areas, ends)
    }
    FreqPlot(freqs, model.first, model.second, height, model.third)
}

fun targetLine(c: GearCurves, freqs: List<Double>, offset: Double, color: androidx.compose.ui.graphics.Color): PlotLine? {
    val iem = c.iem ?: return null
    val target = c.target ?: return null
    val shift = targetShift(iem.points, target.points)
    return PlotLine("Target", interpolateCurve(target.points, freqs).map { it + shift + offset }, color, dashed = true, thin = true)
}
