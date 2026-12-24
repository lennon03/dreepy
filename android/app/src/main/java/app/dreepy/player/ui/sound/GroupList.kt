package app.dreepy.player.ui.sound

import app.dreepy.player.ui.theme.Dreepy
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Pick
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import app.dreepy.player.ui.common.SoftButton
import app.dreepy.player.ui.common.Switch
import androidx.compose.material3.Text
import app.dreepy.player.ui.common.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.dreepy.core.CurveKind
import app.dreepy.core.Filter
import app.dreepy.core.FilterType
import app.dreepy.core.VolumeGroup
import app.dreepy.core.boostCurves
import app.dreepy.core.flatAtDb
import app.dreepy.player.AppGraph
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private const val MAX_GROUPS = 20
private fun newFilter() = Filter(1000.0, 1.0, 3.0)

/** The volume groups. `byEar`: inside Set by ear, which has the gains itself: the max gains and the curves are left out. */
@Composable
fun GroupList(graph: AppGraph, now: Now, byEar: Boolean = false) {
    val open = remember { mutableStateOf(setOf<String>()) }
    val s = now.s
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        s.groups.forEachIndexed { index, g ->
            val all = byEar || g.id in open.value
            GroupCard(graph, now, index, g, byEar, all) { open.value = if (g.id in open.value) open.value - g.id else open.value + g.id }
        }
        SoftButton(enabled = s.groups.size < MAX_GROUPS, onClick = {
            val id = "g" + System.currentTimeMillis().toString(36)
            open.value = open.value + id
            graph.sound.update { it.copy(groups = it.groups + VolumeGroup(id, "Group ${it.groups.size + 1}", CurveKind.STEADY, 1.0, fullAtDb = 18.0, filters = listOf(newFilter()))) }
        }) { Text("Add group") }
    }
}

@Composable
private fun GroupCard(graph: AppGraph, now: Now, index: Int, g: VolumeGroup, byEar: Boolean, all: Boolean, toggleOpen: () -> Unit) {
    val s = now.s
    val confirm = LocalConfirm.current
    var renaming by remember { mutableStateOf(false) }
    val still = !g.enabled || !s.volumeEqEnabled
    fun edit(change: (VolumeGroup) -> VolumeGroup) = graph.sound.editGroup(g.id, change)
    Card {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Dot(groupColor(if (g.enabled) index else -1))
                Text(g.name, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (!byEar) TextButton(onClick = toggleOpen, modifier = Modifier.semantics { contentDescription = "${if (all) "Close" else "Edit"} ${g.name}" }) { Text(if (all) "Done" else "Edit") }
                Switch(g.enabled, { on -> edit { it.copy(enabled = on) } }, modifier = Modifier.semantics { contentDescription = "${g.name} on" })
            }
            if (!byEar) GroupSlider(graph, s, g, enabled = !still)
            if (all) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SoftButton(onClick = { renaming = true }) { Text("Rename") }
                    SoftButton(enabled = s.groups.size > 1, onClick = {
                        confirm(Confirm("Remove group", "Remove “${g.name}” and its filters?", "Remove") {
                            graph.sound.update { it.copy(groups = it.groups.filter { x -> x.id != g.id }) }
                        })
                    }) { Text("Remove") }
                }
                if (!byEar) CurveControls(graph, now, g, still)
                g.filters.forEachIndexed { i, f ->
                    Divider(0.dp)
                    FilterRow(f, "${g.name} filter ${i + 1}", byEar, { change -> edit { it.copy(filters = it.filters.mapIndexed { j, x -> if (j == i) change(x) else x }) } }) {
                        confirm(Confirm("Remove filter", "Remove filter ${i + 1} from “${g.name}”?", "Remove") {
                            edit { it.copy(filters = it.filters.filterIndexed { j, _ -> j != i }) }
                        })
                    }
                }
                SoftButton(enabled = g.filters.size < MAX_FILTERS, onClick = { edit { it.copy(filters = it.filters + newFilter()) } }) { Text("Add filter") }
            }
        }
    }
    if (renaming) NameDialog("Group name", g.name, { renaming = false }) { name -> edit { it.copy(name = name) } }
}

@Composable
private fun CurveControls(graph: AppGraph, now: Now, g: VolumeGroup, still: Boolean) {
    val s = now.s
    fun edit(change: (VolumeGroup) -> VolumeGroup) = graph.sound.editGroup(g.id, change)
    val scale = now.scale
    val flat = flatAtDb(s)
    // Full below: one slider of the volume, which takes a marker when it comes near one
    val below = marksOf(s.markers).filter { it.db < flat }.map { MarkAt(it.id, scale.pct(it.db)) }
    val value = scale.pct(fullLevelOf(g, s))
    val mark = fullMarkOf(g, s)
    val min = min(0.0, floor(value))
    val max = max(floor(scale.pct(flat - 1)), below.maxOfOrNull { kotlin.math.ceil(it.at) } ?: -1000.0)
    Text("Full below ${value.roundToInt().let { if (it < 0) "−${-it}%" else scale.text(fullLevelOf(g, s)) }}${mark?.let { ", ${it.name}" } ?: ""}", style = MaterialTheme.typography.bodyMedium)
    ValueSlider("${g.name} full at", value, min..max, { to ->
        val whole = to.roundToInt().toDouble()
        val id = snapMark(value, whole, below, byKey = false)
        edit { if (id != null) setFullMark(it, id, s) else if (kotlin.math.abs(whole - value) > 1e-6) setFullLevel(it, scale.db(whole)) else it }
    }, enabled = !still, showText = false)
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("Curve", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        Pick("${g.name} curve", curveLabels(), g.curve, { kind -> edit { it.copy(curve = kind) } })
    }
    val info = boostCurves().first { it.kind == g.curve }
    for (p in info.params.sortedByDescending { it.key == "exponent" }) {
        val v = if (p.key == "exponent") g.power else g.params?.let { paramValue(it, p.key) } ?: p.def
        fun set(x: Double) {
            val round = Math.round(x * 10000) / 10000.0
            edit { if (p.key == "exponent") it.copy(power = round) else it.copy(params = withParam(it.params, p.key, round)) }
        }
        LabeledNumber(p.label, v, p.min..p.max, p.step, 4, "${g.name} ${p.label}", enabled = !still, onChange = ::set)
        ValueSlider("${g.name} ${p.label}", v, p.min..p.max, ::set, enabled = !still, showText = false)
    }
    if (g.curve == CurveKind.LUT) Text(
        g.params?.lut?.takeIf { it.isNotEmpty() }?.let { "Table of ${it.size} points from Set by ear" } ?: "No table. Make one with Set by ear.",
        style = Hint,
    )
}

/** One filter: type, frequency, Q and (outside Set by ear) max gain, its switch and remove. */
@Composable
fun FilterRow(f: Filter, name: String, byEar: Boolean, change: ((Filter) -> Filter) -> Unit, remove: () -> Unit) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Pick("$name type", listOf<Pair<FilterType?, String>>(null to "Peaking", FilterType.LSQ to "Low shelf", FilterType.HSQ to "High shelf"), f.kind, { k -> change { it.copy(kind = k) } })
            androidx.compose.foundation.layout.Spacer(Modifier.weight(1f))
            Switch(f.enabled, { on -> change { it.copy(enabled = on) } }, modifier = Modifier.semantics { contentDescription = "$name on" })
            IconBtn(Ic.Trash, "Remove ${name.lowercase()}", remove, iconSize = 18.dp, color = Dreepy.text2)
        }
        LabeledNumber("Frequency", f.freq, 10.0..22000.0, 1.0, 0, "$name frequency in Hz", "Hz") { v -> change { it.copy(freq = v) } }
        LabeledNumber("Q", f.q, 0.1..20.0, 0.01, 2, "$name Q") { v -> change { it.copy(q = v) } }
        if (!byEar) LabeledNumber("Max gain", f.gainDb, -MAX_GAIN..MAX_GAIN, 0.1, 1, "$name max gain in dB", "dB") { v -> change { it.copy(gainDb = v) } }
    }
}

@Composable
fun LabeledNumber(label: String, value: Double, range: ClosedFloatingPointRange<Double>, step: Double, decimals: Int, description: String, unit: String = "", enabled: Boolean = true, onChange: (Double) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        NumberField(value, range, step, onChange, description, decimals, enabled, unit = unit)
    }
}
