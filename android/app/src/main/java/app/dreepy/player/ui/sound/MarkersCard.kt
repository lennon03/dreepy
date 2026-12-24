package app.dreepy.player.ui.sound

import androidx.compose.foundation.layout.Column
import app.dreepy.player.ui.common.MoreMenu
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import app.dreepy.player.ui.common.Button
import androidx.compose.material3.MaterialTheme
import app.dreepy.player.ui.common.SoftButton
import androidx.compose.material3.Text
import app.dreepy.player.ui.common.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.core.Marker
import app.dreepy.core.sortedMarkers
import app.dreepy.player.AppGraph
import kotlin.math.roundToInt

private const val START_DB = -50.0
private const val MAX_MARKERS = 20
private const val ZERO_ID = "zero"
val DEFAULT_MARKERS = listOf(Marker(ZERO_ID, "Barely audible", 50.0), Marker("low", "Quiet", 68.0), Marker("high", "Normal", 80.0), Marker("max", "Loudest", 90.0))

/** The marker being measured, and the player volume to go back to. Leaving the page cancels. */
private class Measuring(val id: String, val before: Double)

/** The user's volume markers, found with their own music or the built-in test song. */
@Composable
fun MarkersCard(graph: AppGraph, now: Now) {
    var measuring by remember { mutableStateOf<Measuring?>(null) }
    val s = now.s
    fun end() {
        val m = measuring ?: return
        measuring = null
        graph.player.stopTestSong()
        graph.sound.measuring.value = false
        graph.sound.update { it.copy(playerVolumeDb = m.before) }
    }
    DisposableEffect(Unit) { onDispose { end() } }
    BackHandler(measuring != null) { end() }
    val mark = measuring?.let { m -> marksOf(s.markers).firstOrNull { it.id == m.id } }
    if (mark == null) MarkerList(graph, now) { id ->
        val before = graph.sound.now.playerVolumeDb
        // never starts louder than it was
        graph.sound.update { it.copy(playerVolumeDb = minOf(before, START_DB)) }
        measuring = Measuring(id, before)
        graph.sound.measuring.value = true
        if (!graph.player.state.value.playing) graph.player.playTestSong()
    } else MeasureCard(graph, now, mark, ::end)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MarkerList(graph: AppGraph, now: Now, start: (String) -> Unit) {
    val s = now.s
    val confirm = LocalConfirm.current
    var inDb by remember { mutableStateOf(false) }
    var renaming by remember { mutableStateOf<Mark?>(null) }
    val scale = now.scale
    val span = scale.range.maxDb - scale.range.minDb
    val list = marksOf(s.markers)
    fun edit(id: String, change: (Marker) -> Marker) = graph.sound.update { it.copy(markers = it.markers.map { m -> if (m.id == id) change(m) else m }) }
    Card {
        for (m in list) {
            val (lo, hi) = markerBounds(s.markers, m.id)
            // the quietest marker (0%) and the one that sets flat (the top) are fixed in %: they are measured
            val fixedWhy = when {
                list.first().id == m.id -> "Set with Measure"
                s.gear.flatAtMarker == m.id -> "Top of the scale"
                else -> null
            }
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Dot(markColor(m))
                Text(m.name, Modifier.weight(1f), color = markColor(m), fontWeight = FontWeight.SemiBold)
                MoreMenu("More for ${m.name}", listOf(
                    "Rename" to { renaming = m },
                    "Remove" to {
                        confirm(Confirm("Remove marker", "Remove “${m.name}”?", "Remove") {
                            graph.sound.update { setMarkers(it, it.markers.filter { x -> x.id != m.id }) }
                        })
                    },
                ))
            }
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (inDb) {
                    NumberField(m.db, lo..hi, 1.0, { v -> edit(m.id) { it.copy(db = v.roundToInt().toDouble()) } }, "${m.name}, dB", 0, unit = "dB")
                } else if (fixedWhy != null) {
                    Column {
                        Text(scale.text(m.db), style = MaterialTheme.typography.bodyMedium)
                        Text(fixedWhy, style = Hint)
                    }
                } else {
                    val from = kotlin.math.ceil(scale.pct(lo))
                    val to = maxOf(from, kotlin.math.floor(scale.pct(hi)))
                    NumberField(scale.pct(m.db).roundToInt().toDouble(), from..to, 1.0, { pct ->
                        edit(m.id) { it.copy(db = (Math.round(scale.db(pct) * 10) / 10.0).coerceIn(lo, hi)) }
                    }, "${m.name}, %", 0, unit = "%")
                }
                androidx.compose.foundation.layout.Spacer(Modifier.weight(1f))
                SoftButton(onClick = { start(m.id) }) { Text("Measure") }
            }
            Divider()
        }
        FlowRow(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(enabled = s.markers.size < MAX_MARKERS, onClick = { graph.sound.update { addMarker(it.markers).let { m -> it.copy(markers = it.markers + m) } } }) { Text("Add marker") }
            SoftButton(onClick = {
                confirm(Confirm("Reset markers", "Replace your markers with the defaults?", "Replace") { graph.sound.update { setMarkers(it, DEFAULT_MARKERS) } })
            }) { Text("Reset markers") }
            SoftButton(onClick = { inDb = !inDb }) { Text(if (inDb) "Edit in %" else "Edit in dB") }
        }
        Divider()
        if (inDb) NumberRow("Graphs start under the quietest by", s.lowMarginDb, 0.0..40.0, 1.0, { v -> graph.sound.update { it.copy(lowMarginDb = v) } }, decimals = 0, unit = "dB")
        else NumberRow(
            "Graphs start under the quietest by",
            (s.lowMarginDb / span * 100).roundToInt().toDouble(), 0.0..maxOf(0.0, kotlin.math.floor(40 / span * 100)), 1.0,
            { v -> graph.sound.update { it.copy(lowMarginDb = (Math.round(v / 100 * span * 10) / 10.0).coerceIn(0.0, 40.0)) } },
            decimals = 0, unit = "%",
        )
    }
    renaming?.let { m ->
        NameDialog("Marker name", m.name, { renaming = null }) { name -> edit(m.id) { it.copy(name = name.take(40)) } }
    }
}

/** A new marker: below the quietest, or in the widest gap when there is one. */
fun addMarker(markers: List<Marker>): Marker {
    val v = sortedMarkers(markers)
    var db = if (v.isNotEmpty()) v[0].db - 3 else 67.0
    var widest = 2 - 1e-9
    for (i in 1 until v.size) if (v[i].db - v[i - 1].db > widest) {
        widest = v[i].db - v[i - 1].db
        db = ((v[i].db + v[i - 1].db) / 2).roundToInt().toDouble()
    }
    var id = "m" + System.currentTimeMillis().toString(36)
    while (markers.any { it.id == id }) id += "x"
    return Marker(id, "New marker", maxOf(MARKER_LOW, db))
}

@Composable
private fun MeasureCard(graph: AppGraph, now: Now, mark: Mark, end: () -> Unit) {
    val s = now.s
    val player by graph.player.state.collectAsStateWithLifecycle()
    val sounding = player.playing || player.testing // nothing to mark in silence
    val level = now.live.levelDb
    val (lo, hi) = markerBounds(s.markers, mark.id)
    val isTop = marksOf(s.markers).lastOrNull()?.id == mark.id
    val vol = s.playerVolumeDb
    val help = when {
        isTop -> "Raise slowly to the loudest you enjoy, not the loudest possible."
        mark.id == ZERO_ID -> "Turn down until you can just hear it."
        else -> "Set the volume for “${mark.name}”."
    }
    Card {
        Block {
            Text(mark.name, style = MaterialTheme.typography.titleMedium, color = markColor(mark))
            Text(help, style = MaterialTheme.typography.bodyMedium)
            Text("Test volume", style = Hint)
            ValueSlider("Test volume", vol, PLAYER_MIN_DB..0.0, { v -> graph.sound.update { it.copy(playerVolumeDb = Math.round(v).toDouble()) } }, text = playerVolumeText(vol))
            val scale = now.scale
            if (sounding && level < lo) Note("Raise ${scale.gap(lo - level)}: ${if (isTop) "it must stay above the other markers" else "lowest a marker can be"}.")
            if (sounding && level > hi) Note("Lower ${scale.gap(level - hi)}: ${if (isTop) "highest a marker can be" else "it must be below the loudest"}.")
            if (!sounding) Note("Play a song, or the test song.")
            Button(
                enabled = sounding && vol > PLAYER_MIN_DB && level >= lo && level <= hi,
                onClick = {
                    val db = level.roundToInt().toDouble().coerceIn(lo, hi)
                    graph.sound.update { it.copy(markers = it.markers.map { m -> if (m.id == mark.id) m.copy(db = db) else m }) }
                    end()
                },
                modifier = Modifier.fillMaxWidth(),
            ) { Text("This is ${mark.name}") }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SoftButton(onClick = { if (player.testing) graph.player.stopTestSong() else graph.player.playTestSong() }) {
                    Text(if (player.testing) "Stop test song" else "Play test song")
                }
                SoftButton(onClick = end) { Text("Cancel") }
            }
        }
    }
}
