package app.dreepy.player.ui.common

import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import app.dreepy.player.ui.theme.Dreepy
import kotlin.math.roundToInt

/**
 * Reordering rows of one height by a handle (the queue, a playlist being edited): the row follows the finger, the others
 * make room, and the list scrolls when the finger is near its top or bottom. Rows are named by their place among the
 * movable ones, from 0; `first` is that place's index in the lazy list.
 */
class Reorder(private val list: LazyListState) {
    var from by mutableIntStateOf(-1)
        private set
    private var moved by mutableFloatStateOf(0f)
    private var scrolled by mutableFloatStateOf(0f)
    var speed by mutableFloatStateOf(0f)
        private set
    private var rowPx = 1f
    private var count = 0
    private var first = 0
    private var finger = 0f

    val to: Int
        get() = if (from < 0) -1 else (from + ((moved + scrolled) / rowPx).roundToInt()).coerceIn(0, maxOf(0, count - 1))

    fun start(at: Int, rows: Int, firstIndex: Int, rowHeight: Float) {
        from = at
        count = rows
        first = firstIndex
        rowPx = rowHeight
        moved = 0f
        scrolled = 0f
        speed = 0f
        val item = list.layoutInfo.visibleItemsInfo.firstOrNull { it.index == first + at }
        finger = (item?.offset?.toFloat() ?: 0f) + rowHeight / 2
    }

    fun drag(dy: Float) {
        moved += dy
        finger += dy
        val info = list.layoutInfo
        speed = when {
            finger < info.viewportStartOffset + rowPx -> -rowPx / 8
            finger > info.viewportEndOffset - info.afterContentPadding - rowPx -> rowPx / 8
            else -> 0f
        }
    }

    suspend fun scroll() {
        scrolled += list.scrollBy(speed)
    }

    /** Ends the drag; the move to make, or null. */
    fun end(): Pair<Int, Int>? {
        val move = if (from >= 0 && to != from) from to to else null
        from = -1
        speed = 0f
        return move
    }

    /** How far row `at` is drawn from its place. */
    fun offset(at: Int): Float = when {
        from < 0 -> 0f
        at == from -> moved + scrolled
        from < at && at <= to -> -rowPx
        to <= at && at < from -> rowPx
        else -> 0f
    }
}

@Composable
fun rememberReorder(list: LazyListState): Reorder {
    val r = remember(list) { Reorder(list) }
    LaunchedEffect(r.from, r.speed != 0f) {
        while (r.from >= 0 && r.speed != 0f) {
            withFrameNanos { }
            r.scroll()
        }
    }
    return r
}

/** Draws row `at` where the drag has it. */
fun Modifier.reorderRow(r: Reorder, at: Int): Modifier =
    zIndex(if (r.from == at) 1f else 0f).graphicsLayer { translationY = r.offset(at) }

@Composable
fun DragHandle(r: Reorder, at: Int, count: Int, first: Int, rowHeight: Float, label: String, onMove: (Int, Int) -> Unit) {
    val move by rememberUpdatedState(onMove)
    val now by rememberUpdatedState(Triple(at, count, first))
    // the handle moves with its row, so the finger is read in the root's coordinates, not its own
    var place by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var last by remember { mutableFloatStateOf(0f) }
    Box(
        Modifier.size(48.dp).onGloballyPositioned { place = it }.semantics(mergeDescendants = true) { contentDescription = label }.pointerInput(r) {
            detectDragGestures(
                onDragStart = {
                    r.start(now.first, now.second, now.third, rowHeight)
                    last = place?.localToRoot(it)?.y ?: 0f
                },
                onDragEnd = { r.end()?.let { move(it.first, it.second) } },
                onDragCancel = { r.end() },
            ) { change, amount ->
                change.consume()
                val y = place?.localToRoot(change.position)?.y
                if (y == null) r.drag(amount.y)
                else {
                    r.drag(y - last)
                    last = y
                }
            }
        },
        contentAlignment = Alignment.Center,
    ) { Icon(Ic.Menu2, size = 18.dp, color = Dreepy.textOff) }
}
