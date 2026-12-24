package app.dreepy.player.ui.sound

import androidx.compose.ui.text.font.FontWeight
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.layout.Arrangement
import app.dreepy.player.ui.common.Pick
import app.dreepy.player.ui.common.Segments
import app.dreepy.player.ui.common.open
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import app.dreepy.player.ui.common.SoftButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.core.Gear
import app.dreepy.core.GearKind
import app.dreepy.core.MaxFrom
import app.dreepy.core.gearName
import app.dreepy.core.maxFromSpecs
import app.dreepy.core.setEstimated
import app.dreepy.player.AppGraph
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode

private const val DEFAULT_SENS = 112.0
private const val DEFAULT_VRMS = 1.0

/** A picked file: its display name and bytes (at most `max`, else it throws). */
suspend fun readPicked(context: android.content.Context, uri: Uri, max: Int): Pair<String, ByteArray> = withContext(Dispatchers.IO) {
    var name = uri.lastPathSegment?.substringAfterLast('/') ?: "file"
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0)?.let { n -> name = n }
    }
    val bytes = context.contentResolver.openInputStream(uri)?.use { input ->
        val out = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(64 * 1024)
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            out.write(buffer, 0, n)
            require(out.size() <= max) { "The file is larger than ${max / (1024 * 1024)}\u00a0MB." }
        }
        out.toByteArray()
    } ?: throw java.io.IOException("The file cannot be read.")
    name to bytes
}

/** The headphones of the profile: what they are, the curves, and how the level at the ear is estimated. */
@Composable
fun GearCard(graph: AppGraph, now: Now) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val exactUsed by graph.sound.followPhone.collectAsStateWithLifecycle()
    val g = now.s.gear
    val name = gearName(g.kind)
    var imported by remember { mutableIntStateOf(0) }
    var importKind by remember { mutableStateOf("iem") }
    var message by remember { mutableStateOf("") }
    val curves = remember(imported, g.iemCurveId, g.targetCurveId) { CurveStore(context).all() }
    fun gear(change: (Gear) -> Gear) = graph.sound.update { it.copy(gear = change(it.gear)) }
    // the volume cap lets go when the gear or scale changes: the cut is folded into the player volume first
    fun setMax(change: (Gear) -> Gear) = graph.sound.update { foldCap(it, graph.sound.live.value).let { s -> s.copy(gear = change(s.gear)) } }
    val sens = g.sensitivityDb ?: DEFAULT_SENS
    val vrms = g.ampVrms ?: DEFAULT_VRMS
    fun setSpecs(db: Double, v: Double) = setMax { it.copy(sensitivityDb = db, ampVrms = v, startingGainDb = maxFromSpecs(db, v)) }
    fun pickMax(m: MaxFrom?) = graph.sound.update { from ->
        var s = foldCap(from, graph.sound.live.value)
        // "Don’t know" is the user's own choice: turning follow on does not undo it
        if (m == null) return@update setEstimated(s.copy(gear = s.gear.copy(exactLater = false)), true)
        if (s.gear.estimated) s = setEstimated(s, false)
        val start = if (m == MaxFrom.SPECS) maxFromSpecs(s.gear.sensitivityDb ?: DEFAULT_SENS, s.gear.ampVrms ?: DEFAULT_VRMS) else s.gear.startingGainDb
        s.copy(gear = s.gear.copy(maxFrom = m, startingGainDb = start))
    }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        val kind = importKind
        scope.launch {
            try {
                val (file, bytes) = readPicked(context, uri, 4 * 1024 * 1024)
                val curve = CurveStore(context).import(file.substringBeforeLast('.'), kind, bytes.decodeToString())
                gear { if (kind == "iem") it.copy(iemCurveId = curve.id) else it.copy(targetCurveId = curve.id) }
                imported++
                message = "Imported “${curve.name}”."
            } catch (e: Exception) {
                message = "Import failed: ${e.message}"
            }
        }
    }
    Card {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Type", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            Segments(listOf(GearKind.IEM to "IEM", GearKind.HEADPHONES to "Headphones", GearKind.SPEAKERS to "Speakers"), g.kind, { k -> gear { it.copy(kind = k) } })
        }
        Divider()
        fun options(kind: String, selected: String) =
            curves.filter { it.kind == kind }.map { it.id to it.name }.let { if (it.any { p -> p.first == selected }) it else it + (selected to selected) }
        SetRow(name) { Pick(name, options("iem", g.iemCurveId), g.iemCurveId, { id -> gear { it.copy(iemCurveId = id) } }) }
        Divider()
        SetRow("Target") { Pick("Target", options("target", g.targetCurveId), g.targetCurveId, { id -> gear { it.copy(targetCurveId = id) } }) }
        Divider()
        SetRow("Import a file", Modifier.semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }, sub = message.ifEmpty { "Frequency response: CSV or text" }) {
            SoftButton(onClick = { pick.open(context, arrayOf("text/*", "application/octet-stream")) }) { Text("Choose file") }
        }
        Segments(listOf("iem" to name, "target" to "Target"), importKind, { importKind = it }, Modifier.padding(horizontal = 16.dp).padding(bottom = 12.dp))
        Divider()
        if (!exactUsed) {
            SetRow("Max volume", sub = "Estimated. For exact, turn on Follow the phone volume")
        } else {
            val from: MaxFrom? = if (g.estimated) null else g.maxFrom
            Column(Modifier.padding(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Max volume of your gear", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                Segments(listOf<Pair<MaxFrom?, String>>(MaxFrom.SPECS to "Specs", MaxFrom.DB to "dB", null to "Don’t know"), from, ::pickMax)
            }
            when (from) {
                null -> Text("Assumes 90\u00a0dB at your volume limit.", Modifier.padding(start = 16.dp, end = 16.dp, bottom = 14.dp), style = Hint)
                MaxFrom.SPECS -> {
                    NumberRow("$name sensitivity", sens, 0.0..200.0, 0.5, { setSpecs(it, vrms) }, "dB/Vrms, from the spec sheet")
                    NumberRow("Amp output", vrms, 0.01..100.0, 0.1, { setSpecs(sens, it) }, "Vrms at full volume")
                    SetRow("Max volume") { Text("${trimNumber(g.startingGainDb)}\u00a0dB") }
                }
                MaxFrom.DB -> NumberRow("Max volume", g.startingGainDb, 0.0..300.0, 0.5, { v -> setMax { it.copy(startingGainDb = v) } }, "dB SPL")
            }
        }
    }
}
