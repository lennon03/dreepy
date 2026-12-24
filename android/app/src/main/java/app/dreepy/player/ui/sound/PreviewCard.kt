package app.dreepy.player.ui.sound

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.dreepy.core.earResultInUse
import app.dreepy.core.earRows
import app.dreepy.core.earFitAt
import app.dreepy.player.AppGraph
import kotlin.math.max
import kotlin.math.min
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.layout.heightIn

/** The level the preview shows: the slider's, or the live one when it follows the playing volume. */
fun previewLevel(now: Now): Double {
    val slider = Preview.slider
    if (Preview.follow || slider == null) return now.live.levelDb
    val (lo, hi) = previewRange(now.s)
    return slider.coerceIn(min(lo, hi), hi)
}

/** The one row of numbers above a graph: the volume, then each group with its colour, name and boost there. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BoostNumbers(now: Now, level: Double, word: String = "Volume", override: Map<String, Double>? = null, secret: Boolean = false, original: Boolean = false) {
    val off = offText(now.s)
    val groups = atLevel(now.s.copy(volumeEqEnabled = true), now.track, level, override).groups
    FlowRow(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("$word ${now.scale.text(level)}", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
        if (off.isNotEmpty()) Text(off, style = Hint)
        else groups.forEachIndexed { i, g ->
            Row(Modifier.semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Dot(groupColor(i), 8.dp)
                Text(g.name, style = Hint, maxLines = 1)
                if (!secret) Text("${signed(if (original) 0.0 else g.boostDb)}\u00a0dB", style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

/** The preview: boost by volume or the frequency response, and the level slider. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PreviewCard(graph: AppGraph, now: Now, onMarkers: () -> Unit, original: Boolean = false, height: Dp = 200.dp) {
    val s = now.s
    val level = previewLevel(now)
    val (lo, hi) = previewRange(s)
    // the slider gives the preview back to the playing volume when that moves
    LaunchedEffect(Math.round(now.live.levelDb * 10)) { Preview.slider = null }
    val ear = s.earResults.firstOrNull { it.id == Preview.earId }
    val tooLoud = !Preview.follow && now.live.levelDb > hi + 0.05
    Column(Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Segments(listOf("volume" to "By volume", "response" to "Frequencies"), Preview.view, { Preview.view = it })
        BoostNumbers(now, level, original = original)
        if (Preview.view == "response") {
            ResponsePlot(s, now.track, level, original = original, height = height)
        } else {
            val hollow = ear?.points.orEmpty().flatMap { p -> p.boosts.map { BoostDot(p.levelDb, it.key, it.value) } }
                .filter { d -> s.groups.any { it.id == d.id && it.enabled } }
            val fits: Map<String, (Double) -> Double> =
                if (ear != null && Preview.showFit && !earResultInUse(s, ear, Preview.fitKind)) {
                    earRows(s, ear.points, ear.names, Preview.fitKind).filter { row -> row.fit != null && s.groups.any { it.id == row.id && it.enabled } }
                        .associate { row -> row.id to { db: Double -> earFitAt(s, row, db) } }
                } else emptyMap()
            BoostPlot(s, now.track, level, hollow = hollow, fits = fits, original = original, height = height)
        }
        Text("Volume", style = Hint)
        ValueSlider(
            "Preview level", level, min(lo, hi)..max(lo, hi),
            { v ->
                if (Preview.follow) graph.sound.update { atPlayerLevel(it, graph.sound.live.value, v) } else Preview.slider = v
            },
            text = now.scale.text(level),
        )
        val marks = marksOf(s.markers)
        if (marks.isEmpty()) TextButton(onClick = onMarkers) { Text("Set markers") }
        else FlowRow(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            for (m in marks.filter { it.db >= lo - 0.05 && it.db <= hi + 0.05 }) {
                TextButton(onClick = {
                    if (Preview.follow) graph.sound.update { atPlayerLevel(it, graph.sound.live.value, m.db) } else Preview.slider = m.db
                }) { Text(m.name, color = markColor(m), style = MaterialTheme.typography.labelMedium, maxLines = 1) }
            }
        }
        if (s.gear.estimated || s.gear.maxFrom == app.dreepy.core.MaxFrom.DB) {
            Text("Level is estimated.", style = Hint)
        }
        if (Preview.view == "volume" && s.earResults.isNotEmpty()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Set by ear dots", Modifier.weight(1f), style = Hint)
                Pick("Set by ear dots", listOf<Pair<String?, String>>(null to "None") + s.earResults.map { it.id to earLabel(it) }, ear?.id, { Preview.earId = it })
            }
            if (ear != null) Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Fit", Modifier.weight(1f), style = Hint)
                Pick(
                    "Fit",
                    listOf<Pair<app.dreepy.core.CurveKind?, String>>(null to "None") + curveLabels(),
                    if (Preview.showFit) Preview.fitKind else null,
                    { Preview.showFit = it != null; if (it != null) Preview.fitKind = it },
                )
            }
        }
        Row(
            Modifier.fillMaxWidth().toggleable(Preview.follow, !tooLoud, Role.Switch) { Preview.follow = it }.heightIn(min = 48.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text("Follow what plays", style = MaterialTheme.typography.bodySmall)
                Text(if (tooLoud) "Playing volume is above the slider." else "Slider sets the player volume.", style = Hint)
            }
            Switch(Preview.follow, null, enabled = !tooLoud)
        }
    }
}

fun curveLabels() = app.dreepy.core.boostCurves().map { it.kind to it.label }

/** What a Set by ear result is called: its name, else the date and the song. */
fun earLabel(r: app.dreepy.core.EarResult): String = r.name?.takeIf { it.isNotEmpty() }
    ?: (java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT).format(java.util.Date(r.at.toLong())) +
        if (r.song.isNotEmpty()) " · ${r.song}" else "")
