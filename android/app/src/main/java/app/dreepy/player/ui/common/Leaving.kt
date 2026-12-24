package app.dreepy.player.ui.common

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp

private class Gone<T>(val item: T, val at: Int)

private class Seen<T>(var keys: List<Any>, var items: List<T>, var total: Int)

/**
 * A removed row slides out to the left and fades where it was, while the list closes up: a copy drawn over the list, which
 * no screen reader sees and nothing can touch. `keys` are the lazy list's for `items`; `total` counts what the list is
 * made of, so that a row that only moved on (the song that now plays) is not taken for a removed one. Put it over the list.
 */
@Composable
fun <T> LeavingRow(keys: List<Any>, items: List<T>, total: Int, state: LazyListState, row: @Composable (T) -> Unit) {
    val seen = remember { Seen(keys, items, total) }
    var gone by remember { mutableStateOf<Gone<T>?>(null) }
    val found = remember(keys, total) {
        val was = seen.keys.indices.filter { seen.keys[it] !in keys }
        // what is laid out still is the list from before
        val at = if (total == seen.total - 1 && was.size == 1) Snapshot.withoutReadObservation {
            state.layoutInfo.visibleItemsInfo.firstOrNull { it.key == seen.keys[was[0]] }?.offset
        } else null
        val out = if (at != null) Gone(seen.items[was[0]], at) else null
        seen.keys = keys
        seen.items = items
        seen.total = total
        out
    }
    LaunchedEffect(found) { if (found != null) gone = found }
    val now = gone ?: return
    val v = remember(now) { Animatable(0f) }
    val length = ms(160)
    LaunchedEffect(now) {
        v.animateTo(1f, tween(length, easing = EaseOut))
        gone = null
    }
    Box(
        Modifier.offset { IntOffset(0, now.at) }.fillMaxWidth().graphicsLayer {
            translationX = -48.dp.toPx() * v.value
            alpha = 1f - v.value
        }.clearAndSetSemantics { testTag = "leaving" },
    ) { row(now.item) }
}
