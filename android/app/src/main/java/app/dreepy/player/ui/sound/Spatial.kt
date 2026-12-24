package app.dreepy.player.ui.sound

import androidx.compose.ui.text.font.FontWeight
import androidx.compose.material3.MaterialTheme
import app.dreepy.player.ui.common.Segments
import androidx.compose.runtime.saveable.rememberSaveable
import app.dreepy.player.ui.head.HeadTracker
import app.dreepy.player.ui.common.open
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import app.dreepy.player.ui.common.SoftButton
import androidx.compose.material3.RadioButton
import app.dreepy.player.ui.common.Switch
import androidx.compose.material3.Text
import app.dreepy.player.ui.common.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.core.AtmosDecoder
import app.dreepy.core.cleanSpatialMode
import app.dreepy.core.impulseResponseInfo
import app.dreepy.core.spatialHrtfId
import app.dreepy.core.spatialModes
import app.dreepy.player.AppGraph
import app.dreepy.player.sound.RoomStore
import app.dreepy.player.ui.theme.Dreepy
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.semantics.Role

/** "+916" at the end of a mode: 9.1.6 virtual speakers. */
fun isWide(mode: String) = mode.endsWith("+916")

/** Stereo has no virtual speakers. */
fun withWide(mode: String, wide: Boolean): String =
    mode.removeSuffix("+916").let { if (wide && it != "stereo") "$it+916" else it }

private class Head(val name: String, val line: String, val size: String? = null)

private val HEADS = mapOf(
    "binaural-dreepy" to Head("Dreepy head", "Natural. Start here"),
    "binaural-ku100" to Head("KU100 head", "Studio dummy head, drier", "18\u00a0MB"),
    "binaural-kemar" to Head("KEMAR head", "Lab dummy head", "18\u00a0MB"),
    "stereo" to Head("Stereo", "No 3D, for speakers"),
)

/** Picks a render; its head model is downloaded when it is not here yet. */
@Composable
fun rememberChooseSpatial(graph: AppGraph): (String) -> Unit = remember(graph) {
    { mode ->
        graph.sound.update { it.copy(spatialMode = mode) }
        spatialHrtfId(mode)?.let { id -> graph.scope.launch { graph.heads.load(id) } }
        Unit
    }
}

/** How Atmos songs play, and the room file for stereo songs. */
@Composable
fun SpatialPage(graph: AppGraph) {
    val now = rememberNow(graph)
    val heads by graph.heads.state.collectAsStateWithLifecycle()
    val songs by graph.library.songs.collectAsStateWithLifecycle()
    val player by graph.player.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val choose = rememberChooseSpatial(graph)
    val confirm = LocalConfirm.current
    val picked = cleanSpatialMode(now.s.spatialMode)
    val mode = withWide(picked, false)
    val wide = isWide(picked)
    var checking by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf("") }
    val sofa = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        checking = true
        problem = ""
        scope.launch {
            try {
                val (name, bytes) = readPicked(context, uri, 64 * 1024 * 1024)
                val id = app.dreepy.core.sofaId(bytes)
                // the decoder is made from it, so a file it cannot use is refused here
                withContext(Dispatchers.Default) { AtmosDecoder("binaural-$id", bytes).close() }
                graph.heads.importOwn(name.substringBeforeLast('.'), bytes)
                choose(withWide("binaural-$id", wide))
            } catch (e: Exception) {
                problem = "That SOFA file cannot be used: ${e.message}"
            }
            checking = false
        }
    }
    SectionTitle("Atmos songs", "3D on headphones")
    Card {
        fun says(m: String): String {
            val id = spatialHrtfId(m) ?: return ""
            heads.downloading[id]?.let { return "Downloading ${Math.round(it * 100)}%" }
            if (m == mode && player.binaural) return "Playing now"
            val size = HEADS[m]?.size
            return if (id !in heads.ready && size != null) "Downloads $size once" else ""
        }
        @Composable
        fun row(m: String, name: String, line: String, end: @Composable () -> Unit = {}) {
            val say = says(m)
            SetRow(
                name, sub = if (say.isEmpty()) line else "$line · $say",
                lead = { RadioButton(m == mode, null) }, modifier = Modifier.selectable(m == mode, role = Role.RadioButton) { choose(withWide(m, wide)) },
            ) { end() }
        }
        for (m in spatialModes()) HEADS[m]?.let { row(m, it.name, it.line) }
        for (h in heads.own) row("binaural-${h.id}", h.name, "Your SOFA file") {
            TextButton(onClick = {
                confirm(Confirm("Remove head model", "Remove “${h.name}”?", "Remove") {
                    if (mode == "binaural-${h.id}") choose(withWide("binaural-dreepy", wide))
                    graph.heads.remove(h.id)
                })
            }, modifier = Modifier.semantics { contentDescription = "Remove ${h.name}" }) { Text("Remove") }
        }
        Divider()
        SetRow("Your own head", sub = "A SOFA file (SimpleFreeFieldHRIR)") {
            SoftButton(enabled = !checking, onClick = { sofa.open(context, arrayOf("*/*")) }) { Text(if (checking) "Checking…" else "Load .sofa") }
        }
        if (mode != "stereo") {
            Divider()
            Column(Modifier.padding(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Column {
                    Text("Virtual speakers", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                    Text("9.1.6 is experimental", style = Hint)
                }
                Segments(listOf(false to "7.1.4", true to "9.1.6"), wide, { choose(withWide(mode, it)) })
            }
        }
    }
    val id = spatialHrtfId(mode)
    val failed = id?.let { heads.failed[it] }
    if (problem.isNotEmpty()) Note(problem, Dreepy.error)
    if (failed != null) {
        Note(failed, Dreepy.error)
        if (id !in heads.ready) TextButton(onClick = { choose(picked) }) { Text("Try again") }
    } else if (songs.isNotEmpty() && songs.none { it.spatial }) Text("No Atmos songs yet.", Modifier.padding(horizontal = 16.dp, vertical = 8.dp), style = Hint)
    var tracking by rememberSaveable { mutableStateOf(false) }
    Card(Modifier.padding(top = 12.dp)) {
        SetRow("Head tracking for a computer", sub = "Wear the phone on your head") {
            SoftButton(onClick = { tracking = true }, modifier = Modifier.semantics { contentDescription = "Head tracking" }) { Text("Start") }
        }
    }
    if (tracking) HeadTracker { tracking = false }
    SectionTitle("Stereo songs", "Also Atmos played as Stereo")
    Card { RoomRows(graph) }
}

/** The room file: stereo convolution with a BRIR WAV, 4 channels or 2. */
@Composable
fun RoomRows(graph: AppGraph) {
    val room by graph.room.room.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var problem by remember { mutableStateOf("") }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            problem = ""
            try {
                val (name, wav) = readPicked(context, uri, RoomStore.MAX_BYTES)
                withContext(Dispatchers.Default) { impulseResponseInfo(wav) }
                graph.room.set(name, wav)
            } catch (e: Exception) {
                problem = e.message ?: "That file cannot be used."
            }
        }
    }
    val confirm = LocalConfirm.current
    SetRow(
        "Room file",
        Modifier.toggleable(room.enabled, room.name != null, Role.Switch) { graph.room.setEnabled(it) },
        sub = room.name ?: "BRIR WAV, 4 or 2 channels",
    ) {
        Switch(room.enabled, null, enabled = room.name != null)
    }
    androidx.compose.foundation.layout.Row(Modifier.padding(start = 16.dp, bottom = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        SoftButton(onClick = { pick.open(context, arrayOf("audio/wav", "audio/x-wav", "audio/*")) }) { Text("Load file") }
        if (room.name != null) TextButton(onClick = { confirm(Confirm("Remove room file", "Remove “${room.name}”?", "Remove") { graph.room.remove() }) }) { Text("Remove") }
    }
    if (problem.isNotEmpty()) Note(problem, Dreepy.error, Modifier.padding(horizontal = 16.dp))
}
