package app.dreepy.player.ui.sound

import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.Pick
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import app.dreepy.player.ui.common.Button
import androidx.compose.material3.MaterialTheme
import app.dreepy.player.ui.common.SoftButton
import androidx.compose.material3.Text
import app.dreepy.player.ui.common.TextButton
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.dreepy.core.CurveKind
import app.dreepy.core.EarResult
import app.dreepy.core.EarRow
import app.dreepy.core.Settings
import app.dreepy.core.boostCurves
import app.dreepy.core.earFitAt
import app.dreepy.core.earResultInUse
import app.dreepy.core.earRows
import app.dreepy.core.flatAtDb
import app.dreepy.player.AppGraph
import app.dreepy.player.ui.theme.Dreepy
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.wrapContentHeight

/** The fitted values of the curve, by name ("as it is" when the fit keeps the group's own). */
fun fitWords(s: Settings, row: EarRow, kind: CurveKind, scale: Scale): String {
    val f = row.fit ?: return "No curve: add a quieter dot"
    val specs = boostCurves().first { it.kind == kind }.params
    val values = if (f.kind == CurveKind.LUT) listOf(f.params?.lut?.let { "table of ${it.size} points" } ?: "table as it is")
    else specs.map { p -> "${p.label} " + (f.params?.let { trimNumber(paramValue(it, p.key) ?: p.def) } ?: "as it is") }
    val start = "${sgn(f.gainDb)}\u00a0dB at ${scale.text(flatAtDb(s) - f.spanDb)}"
    return (listOf(start) + values + if (f.exact) emptyList() else listOf("up to ${fixed(f.missDb, 1)}\u00a0dB off the dots")).joinToString(", ")
}

/** One Set by ear result: what was chosen at each volume, "Use this sound" (with Undo), and the curve through it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EarCard(graph: AppGraph, now: Now, r: EarResult, chart: Boolean = false, onEdit: (() -> Unit)? = null, onDelete: (() -> Unit)? = null) {
    val s = now.s
    val scale = now.scale
    val kind = Preview.fitKind
    val rows = remember(s.slim(), r, kind) { earRows(s, r.points, r.names, kind) }
    val used = earResultInUse(s, r, kind)
    val undo = EarSession.used?.takeIf { it.first == r.id && canUndo(it.second, s) }
    var curveOpen by remember { mutableStateOf(false) }
    val playing by graph.player.state.collectAsState()
    fun color(id: String) = groupColor(s.groups.indexOfFirst { it.id == id })
    Card {
        Block {
            Text(r.name?.takeIf { it.isNotEmpty() } ?: r.song.ifEmpty { "Result" }, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(earLabel(r.copy(name = null, song = "")), style = Hint)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                if (used) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(Ic.Check, size = 18.dp, color = Dreepy.good)
                    Text("In use", style = MaterialTheme.typography.labelLarge, color = Dreepy.good)
                }
                else Button(enabled = rows.any { it.sendable }, onClick = { useResult(graph, r) }) { Text("Use this sound") }
                if (undo != null) SoftButton(onClick = { if (graph.sound.undoChange(undo.second)) EarSession.used = null }) { Text("Undo") }
                if (onEdit != null) SoftButton(onClick = onEdit, enabled = playing.current != null) { Text("Edit") }
                if (onDelete != null) TextButton(onClick = onDelete) { Text("Delete") }
            }
            if (chart) {
                val dots = r.points.flatMap { p -> p.boosts.map { BoostDot(p.levelDb, it.key, it.value) } }
                val view = EarView(
                    dots, rows.filter { row -> s.groups.any { it.id == row.id } }.map { it.id },
                    { id, l -> rows.firstOrNull { it.id == id }?.let { earFitAt(s, it, l) } ?: Double.NaN }, blind = true,
                )
                BoostPlot(s, now.track, now.live.levelDb, ear = view, names = true, height = 180.dp)
            }
            // the table of boosts: groups down, volumes across
            Row(Modifier.horizontalScroll(rememberScrollState())) {
                Column(Modifier.padding(end = 16.dp)) {
                    Text(" ", style = Hint)
                    for (row in rows) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Dot(color(row.id), 8.dp)
                        Text(row.name + if (s.groups.none { it.id == row.id }) " (gone)" else "", style = MaterialTheme.typography.bodySmall, maxLines = 1)
                    }
                }
                r.points.forEachIndexed { i, p ->
                    Column(Modifier.padding(end = 16.dp)) {
                        Text(if (p.name == scale.text(p.levelDb) || p.name.isEmpty()) scale.text(p.levelDb) else "${p.name} ${scale.text(p.levelDb)}", style = Hint, maxLines = 1)
                        for (row in rows) Text("${sgn(row.boosts.getOrElse(i) { 0.0 })}\u00a0dB", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            Row(
                Modifier.fillMaxWidth().clickable(role = Role.Button) { curveOpen = !curveOpen }.heightIn(min = 48.dp)
                    .semantics { stateDescription = if (curveOpen) "Shown" else "Hidden" },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Curve", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = Dreepy.text2)
                Chevron(curveOpen)
            }
            if (curveOpen) {
                Pick("Curve type to fit", curveLabels(), kind, { Preview.fitKind = it; Preview.earId = r.id; Preview.showFit = true })
                for (row in rows) Text("${row.name}: ${fitWords(s, row, kind, scale)}", style = Hint)
            }
        }
    }
}

/** The results, newest first (on Volume boost). */
@Composable
fun EarHistory(graph: AppGraph, now: Now, onOpen: () -> Unit) {
    val confirm = LocalConfirm.current
    SectionTitle("Set by ear results")
    if (now.s.earResults.isEmpty()) Card {
        Block {
            Text("No results yet.", style = Hint)
            SoftButton(onClick = onOpen) { Text("Open Set by ear") }
        }
    } else Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        for (r in now.s.earResults) EarCard(graph, now, r, onEdit = { loadResult(graph, r); onOpen() }, onDelete = {
            confirm(Confirm("Delete result", "Delete this Set by ear result?", "Delete") {
                graph.sound.update { it.copy(earResults = it.earResults.filter { x -> x.id != r.id }) }
            })
        })
    }
}
