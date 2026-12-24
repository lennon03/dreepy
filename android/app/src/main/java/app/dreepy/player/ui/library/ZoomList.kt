package app.dreepy.player.ui.library

import androidx.compose.runtime.CompositionLocalProvider
import app.dreepy.player.ui.common.LocalFlinging
import androidx.compose.runtime.mutableFloatStateOf
import app.dreepy.player.ui.common.Anim
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.Letter
import app.dreepy.player.library.letterIndex
import app.dreepy.player.ui.common.LocalDock
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.Nav
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.theme.Dreepy
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/**
 * Every list of the app: lazy, in one of five densities, pinched between them; on the right the letters of a list sorted
 * by name, or else a handle for a long one.
 */
@Composable
fun ZoomList(
    listing: Listing,
    nav: Nav,
    currentId: Long?,
    modifier: Modifier = Modifier,
    state: LazyGridState = rememberLazyGridState(),
    /** A full width part before the items (a page's cover and buttons). */
    header: (@Composable () -> Unit)? = null,
    footer: (LazyGridScope.() -> Unit)? = null,
    bottom: androidx.compose.ui.unit.Dp = LocalDock.current,
) {
    val level = nav.zoom[listing.view] ?: listing.level
    val cols = columnsOf(level)
    val head = if (header != null) 1 else 0
    val letters = remember(listing) {
        val name = listing.name
        if (name != null && listing.size > 12) letterIndex((0 until listing.size).map(name)) else null
    }
    val scope = rememberCoroutineScope()
    val openPlaying = LocalMotion.current.flight

    // a change of density: the new layout starts at about the old one's size and grows (or shrinks) into place, about the
    // fingers. One transform over the grid: nothing is laid out again on the way
    val motion = LocalMotion.current
    val pivot = remember { floatArrayOf(.5f, .4f) }
    val before = remember(listing.view) { intArrayOf(level) }
    val zoom = remember(level, listing.view) {
        val from = before[0]
        before[0] = level
        Animatable(if (!motion.zoom || from == level) 1f else if (level < from) .84f else 1.18f)
    }
    var zooming by remember { mutableStateOf(false) }
    val length = ms(260)
    LaunchedEffect(zoom) {
        if (zoom.value != 1f) {
            zooming = true
            try {
                zoom.animateTo(1f, tween(length, easing = FastOutSlowInEasing))
            } finally {
                zooming = false
            }
        }
    }

    // keep the item under the fingers where it is when the density changes
    val now by rememberUpdatedState(Triple(level, listing.view, listing.size))
    val pinch = Modifier.pointerInput(Unit) {
        awaitEachGesture {
            awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            var ratio = 1f
            while (true) {
                val event = awaitPointerEvent(PointerEventPass.Initial)
                val down = event.changes.count { it.pressed }
                if (down == 0) break
                if (down < 2) continue
                // two fingers are a pinch: no scroll, tap or hold under it
                ratio *= event.calculateZoom()
                val at = event.calculateCentroid()
                event.changes.forEach { it.consume() }
                val (from, view, _) = now
                val to = pinchStep(ratio, from) ?: continue
                ratio = 1f
                pivot[0] = (at.x / size.width).coerceIn(0f, 1f)
                pivot[1] = (at.y / size.height).coerceIn(0f, 1f)
                val item = state.layoutInfo.visibleItemsInfo.lastOrNull { it.offset.y <= at.y && it.offset.x <= at.x }
                nav.setZoom(view, to)
                if (item != null && item.index >= head) state.requestScrollToItem(item.index, -item.offset.y)
            }
        }
    }

    val flinging = remember(state) { { state.isScrollInProgress } }
    BoxWithConstraints(modifier.fillMaxSize().clipToBounds().then(pinch)) {
        CompositionLocalProvider(LocalFlinging provides flinging) { LazyVerticalGrid(
            GridCells.Fixed(cols),
            Modifier.fillMaxSize().graphicsLayer {
                val z = zoom.value
                if (z != 1f) {
                    transformOrigin = TransformOrigin(pivot[0], pivot[1])
                    scaleX = z
                    scaleY = z
                    alpha = (1f - abs(1f - z) * 3.2f).coerceIn(0f, 1f)
                    compositingStrategy = CompositingStrategy.ModulateAlpha
                }
            },
            state = state,
            contentPadding = PaddingValues(start = 8.dp, end = if (letters != null) 22.dp else 8.dp, bottom = bottom + 8.dp),
        ) {
            if (header != null) item(key = "head", span = { GridItemSpan(maxLineSpan) }, contentType = "head") { header() }
            // the items' own sliding to their new places would pull against the zoom
            items(listing.size, listing, level, nav, currentId, openPlaying, !zooming && zoom.value == 1f)
            if (listing.size == 0) item(key = "empty", span = { GridItemSpan(maxLineSpan) }) {
                Text(
                    listing.empty, Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 48.dp),
                    color = Dreepy.text2, fontSize = 14.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
            }
            footer?.invoke(this)
        } }
        if (letters != null) Letters(letters, state, head, Modifier.align(Alignment.TopEnd).padding(bottom = bottom))
        else FastScroll(state, listing, head, cols, maxHeight - bottom)
    }
}

private fun LazyGridScope.items(count: Int, listing: Listing, level: Int, nav: Nav, currentId: Long?, openPlaying: Boolean, glide: Boolean) {
    items(count, key = listing.key, contentType = { "cell" }) { i ->
        val cell = remember(listing, i) { listing.cell(i) }
        val key = listing.key(i).toString()
        val selected = nav.selected
        val picked = if (selected != null && cell.songs != null) key in selected else null
        val current = cell.songId != null && cell.songId == currentId
        CellView(
            cell, level, current = current, picked = picked,
            onPick = {
                if (picked != null) nav.toggleSelected(key, cell.songs!!)
                else if (current && openPlaying) nav.openNow()
                else cell.pick()
            },
            onMenu = cell.menu?.let { menu -> { nav.menu = menu() } },
            modifier = if (glide) Modifier.animateItem(fadeInSpec = null, fadeOutSpec = null) else Modifier,
        )
    }
}

@Composable
private fun Bubble(text: String, modifier: Modifier) {
    Box(
        modifier.height(64.dp).clip(RoundedCornerShape(16.dp)).background(Dreepy.primary).padding(horizontal = 20.dp),
        contentAlignment = Alignment.Center,
    ) { Text(text, color = Dreepy.primaryText, fontSize = 26.sp, fontWeight = FontWeight.Bold, maxLines = 1) }
}

/**
 * The bubble that grows out of the right edge and leaves the way it came; `text` null: away. `y`: where it is, in px,
 * read in a layer block. The text itself never moves or fades on its own.
 */
@Composable
private fun PopBubble(text: String?, y: () -> Float, modifier: Modifier) {
    val on = LocalMotion.current[Anim.BUBBLE]
    val last = remember { arrayOf("") }
    if (text != null) last[0] = text
    val t = remember { Animatable(0f) }
    val into = ms(140)
    val out = ms(100)
    LaunchedEffect(text != null, on) {
        val to = if (text != null) 1f else 0f
        if (on) t.animateTo(to, tween(if (to == 1f) into else out)) else t.snapTo(to)
    }
    val there by remember { androidx.compose.runtime.derivedStateOf { t.value > 0f } }
    if (text != null || there) Box(
        modifier.graphicsLayer {
            translationY = y()
            if (on) {
                alpha = t.value
                scaleX = .8f + .2f * t.value
                scaleY = scaleX
                transformOrigin = TransformOrigin(1f, .5f)
            }
        },
    ) { Bubble(last[0], Modifier) }
}

@Composable
private fun Letters(letters: List<Letter>, state: LazyGridState, head: Int, modifier: Modifier) {
    var at by remember(letters) { mutableStateOf<Letter?>(null) }
    var fingerY by remember { mutableFloatStateOf(0f) }
    val follows = Anim.BUBBLE in LocalMotion.current.chosen
    val density = LocalDensity.current
    val scope = rememberCoroutineScope()
    BoxWithConstraints(modifier.fillMaxSize()) {
        // as many as fit, evenly thinned
        val every = maxOf(1, kotlin.math.ceil(letters.size * 14f / maxOf(1f, maxHeight.value)).toInt())
        Column(
            Modifier.align(Alignment.CenterEnd).width(22.dp).fillMaxHeight().semantics { contentDescription = "Letters" }
                .pointerInput(letters) {
                    awaitEachGesture {
                        val first = awaitFirstDown()
                        var change = first
                        while (change.pressed) {
                            fingerY = change.position.y.coerceIn(0f, size.height.toFloat())
                            val i = (change.position.y / size.height * letters.size).toInt().coerceIn(0, letters.size - 1)
                            if (at != letters[i]) {
                                at = letters[i]
                                scope.launch { state.scrollToItem(head + letters[i].at) }
                            }
                            change.consume()
                            change = awaitPointerEvent().changes.firstOrNull { it.id == first.id } ?: break
                        }
                        at = null
                    }
                },
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            for (i in letters.indices step every) {
                Box(Modifier.height(14.dp), contentAlignment = Alignment.Center) {
                    Text(letters[i].letter, color = Color4, fontSize = 10.sp, lineHeight = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
        if (follows) PopBubble(
            at?.letter, { (fingerY - 32.dp.toPxOf(density)).coerceIn(0f, maxOf(0f, maxHeight.toPxOf(density) - 64.dp.toPxOf(density))) },
            Modifier.align(Alignment.TopEnd).padding(end = 44.dp),
        ) else at?.let { Bubble(it.letter, Modifier.align(Alignment.CenterEnd).padding(end = 44.dp)) }
    }
}

private val Color4 = androidx.compose.ui.graphics.Color(0xFF4DA3FF)

/** A handle at the right edge of a long list: drag it to run through the list, a bubble says where. */
@Composable
private fun FastScroll(state: LazyGridState, listing: Listing, head: Int, cols: Int, height: androidx.compose.ui.unit.Dp) {
    // long: more than four screens
    val long by remember(state, listing) {
        androidx.compose.runtime.derivedStateOf { listing.size > 4 * maxOf(1, state.layoutInfo.visibleItemsInfo.size) }
    }
    if (!long) return
    var drag by remember { mutableStateOf(false) }
    var shown by remember { mutableStateOf(false) }
    var label by remember { mutableStateOf("") }
    LaunchedEffect(state) {
        snapshotFlow { state.isScrollInProgress || drag }.collectLatest { busy ->
            if (busy) shown = true else { delay(1200); shown = false }
        }
    }
    val handle = remember { Animatable(0f) }
    val fades = LocalMotion.current[Anim.BUBBLE]
    val fadeIn = ms(120)
    val fadeOut = ms(240)
    LaunchedEffect(shown, fades) {
        val to = if (shown) 1f else 0f
        if (fades) handle.animateTo(to, tween(if (shown) fadeIn else fadeOut)) else handle.snapTo(to)
    }
    val density = LocalDensity.current
    val run = with(density) { (height - 56.dp).toPx() }.coerceAtLeast(1f)
    val scope = rememberCoroutineScope()
    var finger by remember { mutableStateOf(0f) }
    Box(Modifier.fillMaxSize()) {
        val fraction = {
            if (drag) finger / run
            else state.firstVisibleItemIndex.toFloat() / maxOf(1, head + listing.size - state.layoutInfo.visibleItemsInfo.size)
        }
        Box(
            Modifier.align(Alignment.TopEnd).offset { IntOffset(0, (fraction().coerceIn(0f, 1f) * run).roundToInt() + 4.dp.roundToPx()) }
                .size(28.dp, 48.dp).graphicsLayer { alpha = handle.value }.semantics { contentDescription = "Scroll handle" }
                .pointerInput(listing, run) {
                    detectDragGestures(
                        onDragStart = {
                            finger = fraction().coerceIn(0f, 1f) * run
                            drag = true
                        },
                        onDragEnd = { drag = false },
                        onDragCancel = { drag = false },
                    ) { change, amount ->
                        change.consume()
                        finger = (finger + amount.y).coerceIn(0f, run)
                        val i = (finger / run * (listing.size - 1)).roundToInt().coerceIn(0, maxOf(0, listing.size - 1))
                        label = listing.label(i)
                        scope.launch { state.scrollToItem(head + i) }
                    }
                },
            contentAlignment = Alignment.CenterEnd,
        ) {
            Box(Modifier.padding(end = 4.dp).size(5.dp, 48.dp).clip(RoundedCornerShape(3.dp)).background(if (drag) Dreepy.primary else androidx.compose.ui.graphics.Color(0xFF686871)))
        }
        PopBubble(label.takeIf { drag && it.isNotEmpty() }, { finger }, Modifier.align(Alignment.TopEnd).padding(end = 36.dp))
    }
}

private fun androidx.compose.ui.unit.Dp.toPxOf(density: androidx.compose.ui.unit.Density): Float = with(density) { toPx() }
