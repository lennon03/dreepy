package app.dreepy.player.ui.sound

import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.FilterChip
import app.dreepy.player.ui.common.SoftButton
import androidx.compose.material3.Text
import app.dreepy.player.ui.common.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.AppGraph
import app.dreepy.player.library.Song
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.IconBtn
import androidx.compose.ui.semantics.heading

/** "Compare songs" holds this many at most (web/player/actions.ts addToAb). */
const val AB_MAX = 12

/** The list with `add` joined to it: each song once, in the order added, no more than [AB_MAX]. */
fun addToAb(ids: List<Long>, add: List<Long>): List<Long> = (ids + add).distinct().take(maxOf(AB_MAX, ids.size))

/**
 * Compare songs: a short list to switch between with one tap while tuning (web/eq/AbStrip.svelte). Always there in Set by ear
 * (`always`), elsewhere once it has a song. Songs join from their menu ("Compare while tuning") or from here.
 */
@Composable
fun AbStrip(graph: AppGraph, always: Boolean = false) {
    val now = rememberNow(graph)
    val ids = now.s.abIds
    val songs by graph.library.songs.collectAsStateWithLifecycle()
    val player by graph.player.state.collectAsStateWithLifecycle()
    val byId = remember(songs) { songs.associateBy { it.id } }
    val list = ids.mapNotNull(byId::get)
    if (list.isEmpty() && !always) return
    var edit by remember { mutableStateOf(false) }
    fun set(change: (List<Long>) -> List<Long>) = graph.sound.update { it.copy(abIds = change(it.abIds)) }
    // the queue becomes the list, so the player's next and previous compare too; the song starts over
    fun play(i: Int) {
        if (player.queue.map { it.id } == list.map(Song::id)) graph.player.jumpTo(i) else graph.player.play(list, i)
    }
    Card(Modifier.padding(bottom = 12.dp)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 16.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Compare songs", Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleSmall)
            if (list.isNotEmpty()) TextButton({ edit = !edit }) { Text(if (edit) "Done" else "Edit") }
        }
        if (list.isEmpty()) Text("Add songs to switch between while tuning", Modifier.padding(start = 16.dp, end = 16.dp, bottom = 12.dp), style = Hint)
        else Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            list.forEachIndexed { i, s ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val letter = 'A' + i
                    FilterChip(
                        selected = player.current?.id == s.id, onClick = { play(i) },
                        label = { Text("$letter  ${s.title}", Modifier.widthIn(max = 180.dp), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                        modifier = Modifier.semantics { contentDescription = "Compare $letter: ${s.title}" },
                    )
                    if (edit) {
                        fun swap(to: Int) = set { all ->
                            val a = all.indexOf(s.id)
                            val b = all.indexOf(list[to].id)
                            all.toMutableList().also { it[a] = all[b]; it[b] = all[a] }
                        }
                        IconBtn(Ic.ChevronLeft, "Move ${s.title} left", { swap(i - 1) }, iconSize = 16.dp, enabled = i > 0)
                        IconBtn(Ic.ChevronRight, "Move ${s.title} right", { swap(i + 1) }, iconSize = 16.dp, enabled = i < list.size - 1)
                        IconBtn(Ic.X, "Remove ${s.title} from the comparison", { set { it - s.id } }, iconSize = 16.dp)
                    }
                }
            }
        }
        val current = player.current
        if ((current != null && current.id !in ids || player.queue.any { it.id !in ids }) && ids.size < AB_MAX) Row(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (current != null && current.id !in ids && ids.size < AB_MAX) {
                SoftButton({ set { addToAb(it, listOf(current.id)) } }) { Text("Add this song") }
            }
            if (player.queue.any { it.id !in ids } && ids.size < AB_MAX) {
                SoftButton({ set { all -> addToAb(all, player.queue.map { it.id }) } }) { Text("Add the queue") }
            }
        }
    }
}
