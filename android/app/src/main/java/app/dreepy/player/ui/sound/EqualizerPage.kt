package app.dreepy.player.ui.sound

import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Pick
import app.dreepy.player.ui.common.open
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import app.dreepy.player.ui.common.SoftButton
import app.dreepy.player.ui.common.Slider
import app.dreepy.player.ui.common.Switch
import androidx.compose.material3.Text
import app.dreepy.player.ui.common.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import app.dreepy.core.Filter
import app.dreepy.core.FilterType
import app.dreepy.core.Settings
import app.dreepy.core.builtinProfileId
import app.dreepy.core.formatPeq
import app.dreepy.core.gearName
import app.dreepy.core.interpolateCurve
import app.dreepy.core.logFreqs
import app.dreepy.core.parsePeq
import app.dreepy.player.AppGraph
import app.dreepy.player.ui.theme.Dreepy
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode

/** The steps of Undo and Redo: groups, filters and preamp. Kept outside the page, per profile. */
internal object EqHistory {
    private val history = ArrayList<Pair<List<app.dreepy.core.VolumeGroup>, Pair<List<Filter>, Double>>>()
    private val undone = ArrayList<Pair<List<app.dreepy.core.VolumeGroup>, Pair<List<Filter>, Double>>>()
    private var of: String? = null

    private fun snap(s: Settings) = s.groups to (s.fixedFilters to s.preampDb)
    fun canUndo() = history.size > 1
    fun canRedo() = undone.isNotEmpty()

    /** Another profile starts its own history; forking the built-in one keeps it, so the first edit can be undone. */
    fun follow(s: Settings) {
        if (s.profileId != of) {
            if (of != builtinProfileId() || s.profileId == builtinProfileId()) { history.clear(); undone.clear() }
            of = s.profileId
        }
        record(s)
    }

    fun record(s: Settings) {
        val now = snap(s)
        if (history.lastOrNull() == now) return
        history.add(now)
        if (history.size > 50) history.removeAt(0)
        undone.clear()
    }

    fun undo(s: Settings): Settings {
        record(s)
        if (history.size < 2) return s
        undone.add(history.removeAt(history.lastIndex))
        return apply(s, history.last())
    }

    fun redo(s: Settings): Settings {
        val next = undone.removeLastOrNull() ?: return s
        history.add(next)
        return apply(s, next)
    }

    private fun apply(s: Settings, v: Pair<List<app.dreepy.core.VolumeGroup>, Pair<List<Filter>, Double>>) =
        s.copy(groups = v.first, fixedFilters = v.second.first, preampDb = v.second.second)
}

/** The profile's fixed filters, laid out like a hardware PEQ editor. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EqualizerPage(graph: AppGraph) {
    val now = rememberNow(graph)
    val s = now.s
    val bands = s.fixedFilters
    val context = LocalContext.current
    val confirm = LocalConfirm.current
    val scope = rememberCoroutineScope()
    var message by remember { mutableStateOf("") }
    var depth by remember { mutableIntStateOf(0) } // read so Undo's buttons follow the history
    remember(s.profileId) { EqHistory.follow(s); true } // at once, before the first edit
    // recorded after a short pause, so one drag is one step
    LaunchedEffect(s.groups, s.fixedFilters, s.preampDb) {
        delay(400)
        EqHistory.record(graph.sound.now)
        depth++
    }
    fun bands(change: (List<Filter>) -> List<Filter>) = graph.sound.update { it.copy(fixedFilters = change(it.fixedFilters)) }
    fun edit(i: Int, change: (Filter) -> Filter) = bands { list -> list.mapIndexed { j, f -> if (j == i) change(f) else f } }

    val export = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        if (uri != null) scope.launch {
            message = writeText(context, uri, formatPeq(graph.sound.now.fixedFilters, graph.sound.now.preampDb)) ?: "Saved."
        }
    }
    val import = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            try {
                val r = parsePeq(readPicked(context, uri, 1024 * 1024).second.decodeToString(), MAX_FILTERS.toUInt())
                if (r.filters.isEmpty()) {
                    message = "No peaking or shelf filters in that file."
                } else {
                    EqHistory.record(graph.sound.now)
                    graph.sound.update { it.copy(fixedFilters = r.filters, preampDb = r.preampDb?.coerceIn(-20.0, 20.0) ?: it.preampDb) }
                    message = "Imported ${r.filters.size} bands${if (r.skipped > 0u) "; skipped ${r.skipped} unsupported" else ""}."
                }
            } catch (e: Exception) {
                message = "Import failed: ${e.message}"
            }
        }
    }

    VolumeWarning(graph, now)
    Card { ProfileRow(graph, now) }
    Card(Modifier.padding(top = 12.dp)) {
        SwitchRow("Equalizer", s.fixedEnabled, { v -> graph.sound.update { it.copy(fixedEnabled = v) } })
        Divider()
        Block { EqGraph(now) }
        Divider()
        NumberRow("Preamp", s.preampDb, -20.0..20.0, 0.5, { v -> graph.sound.update { it.copy(preampDb = v) } }, null, 1, "dB")
        if (now.live.clipCutDb < -0.05) Text("Clipping guard: ${fixed(now.live.clipCutDb, 1)}\u00a0dB", Modifier.padding(horizontal = 16.dp), style = Hint)
        FlowRow(Modifier.padding(horizontal = 8.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            val d = depth
            IconBtn(Ic.ArrowBack, "Undo", { graph.sound.update { EqHistory.undo(it) }; depth++ }, enabled = d >= 0 && EqHistory.canUndo())
            IconBtn(Ic.ArrowForward, "Redo", { graph.sound.update { EqHistory.redo(it) }; depth++ }, enabled = d >= 0 && EqHistory.canRedo())
            SoftButton(onClick = { import.launch(arrayOf("text/*", "application/octet-stream")) }) { Text("Import") }
            SoftButton(onClick = {
                export.open(context, "${s.profiles.firstOrNull { it.id == s.profileId }?.name ?: "Fixed"} EQ.txt")
            }) { Text("Export") }
            SoftButton(enabled = bands.isNotEmpty(), onClick = {
                confirm(Confirm("Reset bands", "Remove all bands from this profile?", "Reset") { bands { emptyList() } })
            }) { Text("Reset") }
        }
        Divider()
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            bands.forEachIndexed { i, f ->
                Band(i, f, s.fixedEnabled, { change -> edit(i, change) }) {
                    confirm(Confirm("Remove band", "Remove band ${i + 1} from this profile?", "Remove") { bands { it.filterIndexed { j, _ -> j != i } } })
                }
            }
        }
        SoftButton(enabled = bands.size < MAX_FILTERS, onClick = { bands { it + Filter(1000.0, 1.0, 0.0) } }, modifier = Modifier.padding(start = 16.dp, bottom = 12.dp)) { Text("Add band") }
    }
    if (message.isNotEmpty()) Text(message, Modifier.padding(8.dp).semantics { liveRegion = LiveRegionMode.Polite }, style = Hint)
}

/** Writes a picked document; the problem in words, or null. */
suspend fun writeText(context: android.content.Context, uri: Uri, text: String): String? = withContext(Dispatchers.IO) {
    try {
        (context.contentResolver.openOutputStream(uri, "wt") ?: throw java.io.IOException("The file cannot be written."))
            .use { it.write(text.encodeToByteArray()) }
        null
    } catch (e: Exception) {
        "Export failed: ${e.message}"
    }
}

/** What is heard: the fixed filters and the volume groups at the level now; while the equalizer is off, its bands are dashed. */
@Composable
private fun EqGraph(now: Now) {
    val s = now.s
    val curves = rememberGearCurves(s)
    val freqs = remember { logFreqs(200u, MIN_FREQ, MAX_FREQ) }
    val drawn = now.live.fixed + now.live.groups.flatMap { it.filters }
    val eq = remember(drawn) { response(drawn, freqs) }
    val offset = remember(curves) { normOffset(curves.iem) }
    val iemY = remember(curves) { curves.iem?.let { c -> interpolateCurve(c.points, freqs).map { it + offset } } ?: freqs.map { NORM_DB } }
    val eqY = iemY.zip(eq, Double::plus)
    val offY = if (s.fixedEnabled || s.fixedFilters.isEmpty()) null else iemY.zip(response(s.fixedFilters, freqs), Double::plus)
    val added = listOfNotNull("EQ".takeIf { s.fixedEnabled }, "boost".takeIf { offText(s).isEmpty() }).joinToString(" and ")
    val faint = Dreepy.textOff
    val strong = Dreepy.text
    val caution = Dreepy.warn
    val lines = buildList {
        if (added.isNotEmpty()) add(PlotLine("With $added", eqY, strong))
        add(PlotLine(gearName(s.gear.kind), iemY, faint, thin = true))
        offY?.let { add(PlotLine("With the equalizer on", it, caution, dashed = true)) }
        targetLine(curves, freqs, offset, faint)?.let(::add)
    }
    FreqPlot(freqs, lines, if (added.isNotEmpty()) listOf(PlotArea(faint, iemY, eqY)) else emptyList(), 180.dp)
}

/** A slider standing up: laid out turned a quarter. */
private fun Modifier.vertical(): Modifier = graphicsLayer { rotationZ = -90f }.layout { measurable, constraints ->
    val placeable = measurable.measure(Constraints(constraints.minHeight, constraints.maxHeight, constraints.minWidth, constraints.maxWidth))
    layout(placeable.height, placeable.width) { placeable.place(-(placeable.width - placeable.height) / 2, (placeable.width - placeable.height) / 2) }
}

@Composable
private fun Band(i: Int, f: Filter, eqOn: Boolean, change: ((Filter) -> Filter) -> Unit, remove: () -> Unit) {
    val name = "Band ${i + 1}"
    fun gain(v: Double) = change { it.copy(gainDb = (Math.round(v * 10) / 10.0).coerceIn(-MAX_GAIN, MAX_GAIN)) }
    Column(Modifier.width(92.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Switch(f.enabled, { on -> change { it.copy(enabled = on) } }, modifier = Modifier.semantics { contentDescription = "$name on" })
        Pick("$name type", listOf<Pair<FilterType?, String>>(null to "Peak", FilterType.LSQ to "Low", FilterType.HSQ to "High"), f.kind, { k -> change { it.copy(kind = k) } },
            extra = listOf("Remove ${name.lowercase()}" to remove))
        Column(Modifier.height(150.dp).requiredWidth(92.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            Slider(
                f.gainDb.toFloat(), { gain(it.toDouble()) }, valueRange = -MAX_GAIN.toFloat()..MAX_GAIN.toFloat(),
                enabled = f.enabled && eqOn || !eqOn,
                modifier = Modifier.vertical().width(140.dp).semantics { contentDescription = "$name gain" },
            )
        }
        NumberField(f.gainDb, -MAX_GAIN..MAX_GAIN, 0.1, ::gain, "$name gain in dB", 1, stepper = false, width = 88.dp)
        Text("Hz", style = Hint)
        NumberField(f.freq, MIN_FREQ..MAX_FREQ, 10.0, { v -> change { it.copy(freq = v) } }, "$name frequency in Hz", 0, stepper = false, width = 88.dp)
        Text("Q", style = Hint)
        NumberField(f.q, MIN_Q..MAX_Q, 0.1, { v -> change { it.copy(q = Math.round(v * 100) / 100.0) } }, "$name Q", 2, stepper = false, width = 88.dp)
    }
}
