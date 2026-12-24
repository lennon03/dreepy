package app.dreepy.player.ui.sound

import app.dreepy.player.ui.common.open
import android.content.Context
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import app.dreepy.core.Exported
import app.dreepy.core.LevelInput
import app.dreepy.core.Settings
import app.dreepy.core.builtinProfileId
import app.dreepy.core.computeLevel
import app.dreepy.core.defaultSettings
import app.dreepy.core.exportJson
import app.dreepy.core.readExport
import app.dreepy.core.switchProfile
import app.dreepy.core.unreadSystemDb
import app.dreepy.player.AppGraph
import kotlinx.coroutines.launch
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode

private const val WARN_LIMIT = 100.0

/** Replaces the settings with a file's. Its curves are only added (one that is here already is used); never louder. */
fun importSettings(context: Context, graph: AppGraph, x: Exported) {
    val store = CurveStore(context)
    val here = store.imported()
    val ids = x.curves.associate { c ->
        c.id to (here.firstOrNull { it.name == c.name && it.kind == c.kind && it.points == c.points }?.id ?: store.add(c.name, c.kind, c.points).id)
    }
    val all = store.all().map { it.id }.toSet()
    val defaults = defaultSettings(WARN_LIMIT).gear
    fun mapped(id: String, fallback: String) = ids[id] ?: if (id in all) id else fallback
    fun gear(g: app.dreepy.core.Gear) = g.copy(iemCurveId = mapped(g.iemCurveId, defaults.iemCurveId), targetCurveId = mapped(g.targetCurveId, defaults.targetCurveId))
    val from = graph.sound.now
    val next = x.settings.copy(
        gear = gear(x.settings.gear),
        profiles = x.settings.profiles.map { it.copy(gear = gear(it.gear)) },
        abIds = from.abIds,
        playerVolumeDb = from.playerVolumeDb,
    )
    // another preamp or volume cap: the player volume takes it back
    val volume = graph.sound.volume.value
    fun gain(s: Settings): Double {
        val r = computeLevel(LevelInput(s, if (volume.available && graph.sound.followPhone.value) volume.db else unreadSystemDb(s), TYPICAL, SR))
        return r.replayGainDb + r.playerVolumeDb + r.capCutDb
    }
    val louder = gain(next) - gain(from)
    graph.sound.replace(if (louder > 0) next.copy(playerVolumeDb = maxOf(PLAYER_MIN_DB, next.playerVolumeDb - louder)) else next)
}

/** Back to the built-in profile with default headphones, markers, gain and boost, and the loudness lab off. */
fun resetSettings(graph: AppGraph) = graph.sound.changeProfile { s ->
    val d = defaultSettings(WARN_LIMIT)
    switchProfile(s, builtinProfileId()).copy(
        fixedEnabled = d.fixedEnabled, volumeEqEnabled = d.volumeEqEnabled, boostAmount = d.boostAmount, gear = d.gear, markers = d.markers,
        volumeWarnPercent = d.volumeWarnPercent, preampDb = d.preampDb, loudnessLab = null,
    )
}

@Composable
fun ExportPage(graph: AppGraph) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val confirm = LocalConfirm.current
    var problem by remember { mutableStateOf("") }
    val export = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) scope.launch {
            problem = writeText(context, uri, exportJson(graph.sound.now, CurveStore(context).imported())) ?: ""
        }
    }
    val import = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            problem = ""
            try {
                val x = readExport(readPicked(context, uri, 8 * 1024 * 1024).second.decodeToString(), WARN_LIMIT)
                    ?: throw IllegalArgumentException("not a Dreepy settings file, or damaged.")
                confirm(Confirm("Import settings", "Replace all settings and profiles with this file’s?", "Replace") {
                    try {
                        importSettings(context, graph, x)
                    } catch (e: Exception) {
                        problem = "Import failed: ${e.message}"
                    }
                })
            } catch (e: Exception) {
                problem = "Import failed: ${e.message}"
            }
        }
    }
    Card(Modifier) {
        SetRow("All settings", Modifier.semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }, sub = problem.ifEmpty { null }) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { import.launch(arrayOf("application/json", "application/octet-stream", "text/*")) }) { Text("Import") }
                OutlinedButton(onClick = { export.open(context, "Dreepy settings ${java.time.LocalDate.now()}.json") }) { Text("Export") }
            }
        }
        Divider()
        SetRow("Reset") {
            OutlinedButton(onClick = {
                confirm(Confirm(
                    "Reset to defaults",
                    "Back to “${defaultSettings(WARN_LIMIT).profiles.first().name}” with default headphones, markers, gain and boost, loudness lab off. Other profiles and Set by ear results stay.",
                    "Reset",
                ) { resetSettings(graph) })
            }) { Text("Reset to defaults") }
        }
    }
}
