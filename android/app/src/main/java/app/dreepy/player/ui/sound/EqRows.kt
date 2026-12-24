package app.dreepy.player.ui.sound

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.dreepy.core.FilterType
import app.dreepy.player.AppGraph

fun kindName(kind: FilterType?) = when (kind) {
    FilterType.LSQ -> "Low shelf"
    FilterType.HSQ -> "High shelf"
    null -> "Peaking"
}

/** The equalizer's filters, open in place on the Sound page: what each is, and its switch. */
@Composable
fun EqRows(graph: AppGraph, now: Now, onFull: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(bottom = 4.dp)) {
        if (now.s.fixedFilters.isEmpty()) SetRow("No filters.")
        now.s.fixedFilters.forEachIndexed { i, f ->
            SwitchRow("${kindName(f.kind)}, ${formatHz(f.freq)}", f.enabled, { on ->
                graph.sound.update { s -> s.copy(fixedFilters = s.fixedFilters.mapIndexed { j, x -> if (j == i) x.copy(enabled = on) else x }) }
            }, sub = formatDb(f.gainDb))
        }
        TextButton(onFull, Modifier.align(Alignment.End).padding(end = 8.dp)) { Text("Full equalizer ›") }
    }
}
