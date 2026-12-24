package app.dreepy.player.ui.sound

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.core.cleanSpatialMode
import app.dreepy.core.spatialModeName
import app.dreepy.core.spatialModes
import app.dreepy.player.AppGraph
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.semantics.Role

/** Spatial audio open in place on the Sound page: how Atmos songs play, and the room file for stereo songs. */
@Composable
fun SpatialRows(graph: AppGraph, now: Now, onAll: () -> Unit) {
    val heads by graph.heads.state.collectAsStateWithLifecycle()
    val picked = cleanSpatialMode(now.s.spatialMode)
    val mode = withWide(picked, false)
    val choices = spatialModes().map { it to spatialModeName(it) } + heads.own.map { "binaural-${it.id}" to it.name }
    val choose = rememberChooseSpatial(graph)
    Column(Modifier.fillMaxWidth().padding(bottom = 4.dp)) {
        Text("Atmos songs", Modifier.padding(horizontal = 16.dp), style = Hint)
        for ((m, name) in choices) {
            SetRow(name, Modifier.selectable(m == mode, role = Role.RadioButton) { choose(withWide(m, isWide(picked))) }, lead = { RadioButton(m == mode, null) }) {
                val p = app.dreepy.core.spatialHrtfId(m)?.let { heads.downloading[it] }
                if (p != null) Text("Downloading ${Math.round(p * 100)}%", style = Hint)
            }
        }
        heads.failed.values.firstOrNull()?.let { Note(it, app.dreepy.player.ui.theme.Dreepy.error, Modifier.padding(horizontal = 16.dp)) }
        Text("Stereo songs", Modifier.padding(horizontal = 16.dp, vertical = 4.dp), style = Hint)
        RoomRows(graph)
        TextButton(onAll, Modifier.align(Alignment.End).padding(end = 8.dp)) { Text("All options ›") }
    }
}
