package app.dreepy.player.ui.sound

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import app.dreepy.core.Settings
import app.dreepy.core.VolumeGroup
import app.dreepy.player.AppGraph
import kotlin.math.abs

/** What the slider wrote last and the share of each filter in it, so 0 and rounding lose nothing. */
private class Share(val wrote: List<Double>, val of: List<Double>, val sign: Int)

private val shares = HashMap<String, Share>()

private fun strongest(g: VolumeGroup) = g.filters.fold(0.0) { m, f -> if (f.enabled && abs(f.gainDb) > abs(m)) f.gainDb else m }

private fun shareOf(g: VolumeGroup): Share {
    val had = shares[g.id]
    if (had != null && had.wrote == g.filters.map { it.gainDb }) return had
    val big = strongest(g)
    return Share(emptyList(), g.filters.map { if (big != 0.0) it.gainDb / big else 1.0 }, if (big < 0) -1 else 1)
}

/** A boost amount an older version left in effect is folded into the gains. */
private fun foldAmount(s: Settings): Settings {
    if (s.boostAmount == 1.0) return s
    fun scale(v: Double) = Math.round(v * s.boostAmount * 10) / 10.0
    return s.copy(boostAmount = 1.0, groups = s.groups.map { g -> g.copy(filters = g.filters.map { it.copy(gainDb = scale(it.gainDb).coerceIn(-MAX_GAIN, MAX_GAIN)) }) })
}

/** One slider of a volume group's boost: the strongest filter's gain, the others keeping their share. */
@Composable
fun GroupSlider(graph: AppGraph, s: Settings, g: VolumeGroup, modifier: Modifier = Modifier, enabled: Boolean = true) {
    val value = Math.round(strongest(g) * s.boostAmount * 10) / 10.0 + 0.0
    val cut = shareOf(g).sign < 0
    ValueSlider(
        "${g.name} boost",
        value,
        if (cut) -MAX_GAIN..0.0 else 0.0..MAX_GAIN,
        { v ->
            val x = Math.round(v * 10) / 10.0
            graph.sound.update { from ->
                val folded = foldAmount(from)
                folded.copy(groups = folded.groups.map { group ->
                    if (group.id != g.id) group else {
                        val k = shareOf(group)
                        val filters = group.filters.mapIndexed { i, f -> f.copy(gainDb = (Math.round(x * k.of[i] * 10) / 10.0).coerceIn(-MAX_GAIN, MAX_GAIN) + 0.0) }
                        shares[group.id] = Share(filters.map { it.gainDb }, k.of, k.sign)
                        group.copy(filters = filters)
                    }
                })
            }
        },
        modifier,
        text = "${sgn(value)}\u00a0dB",
        enabled = enabled && g.filters.isNotEmpty(),
    )
}
