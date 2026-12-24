package app.dreepy.player.ui.sound

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Switch
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.AppGraph

/** Volume boost: the preview, the groups, and the Set by ear results. */
@Composable
fun BoostPage(graph: AppGraph, go: (Page) -> Unit) {
    val now = rememberNow(graph)
    val held by graph.sound.holdOriginal.collectAsStateWithLifecycle()
    VolumeWarning(graph, now)
    Card { ProfileRow(graph, now) }
    Card(Modifier.padding(top = 12.dp)) { PreviewCard(graph, now, { go(Page.LOUDNESS) }, original = held) }
    SectionTitle("Bands") {
        androidx.compose.material3.Text("By volume", style = Hint, modifier = Modifier.padding(end = 8.dp))
        Switch(now.s.volumeEqEnabled, { v -> graph.sound.update { it.copy(volumeEqEnabled = v) } }, modifier = Modifier.semantics { contentDescription = "By volume: volume boost" })
    }
    GroupList(graph, now)
    if (now.s.earResults.isNotEmpty()) EarHistory(graph, now) { go(Page.EAR) }
}
