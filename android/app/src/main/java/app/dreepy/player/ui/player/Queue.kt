package app.dreepy.player.ui.player

import app.dreepy.player.ui.theme.LocalSongSize
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.ui.unit.Dp
import app.dreepy.player.ui.common.Veil
import app.dreepy.player.ui.common.roomFor
import app.dreepy.player.ui.common.fadedEdges
import androidx.compose.ui.unit.IntOffset
import app.dreepy.player.ui.common.snapSpring
import app.dreepy.player.ui.common.LeavingRow
import app.dreepy.player.ui.common.LocalPace
import app.dreepy.player.ui.common.occurrenceKeys
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.LocalIndication
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.SwapIcon
import app.dreepy.player.ui.common.rememberNudge
import app.dreepy.player.ui.common.popFill
import app.dreepy.player.ui.common.press
import app.dreepy.player.ui.common.pressSource
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.Song
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.playback.Repeat
import app.dreepy.player.ui.common.ConfirmBox
import app.dreepy.player.ui.common.Cover
import app.dreepy.player.ui.common.DragHandle
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.fmtTime
import app.dreepy.player.ui.common.rememberReorder
import app.dreepy.player.ui.common.reorderRow
import androidx.compose.ui.semantics.heading
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.wrapContentHeight

/** A row of the queue: as high as its two lines need. */
@Composable
private fun rowHeight(): Dp = LocalSongSize.current.let { roomFor(it.row.dp, (it.title + 5).sp, (it.sub + 5).sp, around = 8.dp) }

/** A song still to come, with its place in the queue. */
class Coming(val song: Song, val index: Int)

/** What may still come: the songs after this one; with shuffle, all those not played yet, as the player picks among them. */
fun comingUp(state: PlayerState): List<Coming> = state.queue.mapIndexedNotNull { i, s ->
    if (i != state.index && (if (state.shuffle) i !in state.heard else i > state.index)) Coming(s, i) else null
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SongRow(song: Song, sub: String, onPick: () -> Unit, onMenu: (() -> Unit)?, modifier: Modifier = Modifier, end: @Composable () -> Unit = {}) {
    val source = pressSource()
    Row(
        modifier.fillMaxWidth().height(rowHeight()).press(source, .985f)
            .combinedClickable(interactionSource = source, indication = LocalIndication.current, onClick = onPick, onLongClick = onMenu, onLongClickLabel = onMenu?.let { "More" })
            .padding(start = LocalSide.current, end = (LocalSide.current - 16.dp).coerceAtLeast(0.dp)),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        val size = LocalSongSize.current
        Cover(song, 96, Modifier.size(size.cover.dp), 7.dp)
        Column(Modifier.weight(1f)) {
            Text(song.title, fontSize = size.title.sp, lineHeight = (size.title + 5).sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(sub, fontSize = size.sub.sp, lineHeight = (size.sub + 5).sp, color = Color.White.copy(alpha = .55f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        end()
    }
}

@Composable
private fun Heading(title: String, label: String, enabled: Boolean, note: String = "", onClear: () -> Unit) {
    Row(Modifier.fillMaxWidth().height(rowHeight()).padding(start = LocalSide.current, end = (LocalSide.current - 12.dp).coerceAtLeast(0.dp)), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, Modifier.semantics { heading() }, fontSize = 17.sp, fontWeight = FontWeight.Bold)
            if (note.isNotEmpty()) Text(note, fontSize = 13.sp, color = Color.White.copy(alpha = .55f))
        }
        Text(
            "Clear", Modifier.clip(RoundedCornerShape(8.dp)).clickable(enabled = enabled, role = Role.Button, onClick = onClear)
                .semantics { contentDescription = label }.alpha(if (enabled) 1f else .4f).heightIn(min = 48.dp).wrapContentHeight().padding(horizontal = 12.dp),
            fontSize = 15.sp, color = Color.White.copy(alpha = .75f),
        )
    }
}

/** The queue, in Now Playing's page under the song's header. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Queue(env: Env, state: PlayerState, history: List<Song>, modifier: Modifier = Modifier, side: Dp = 24.dp) {
    CompositionLocalProvider(LocalSide provides side) { Rows(env, state, history, modifier) }
}

/** From the sides to the rows. */
private val LocalSide = compositionLocalOf { 24.dp }

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Rows(env: Env, state: PlayerState, history: List<Song>, modifier: Modifier) {
    val side = LocalSide.current
    val nav = env.nav
    val player = env.act.player
    val past = history
    val coming = remember(state.queue, state.index, state.shuffle, state.heard) { comingUp(state) }
    val comingKeys = remember(coming) { occurrenceKeys(coming.map { it.song.id }) }
    val rowsMove = LocalMotion.current[Anim.ROWS]
    val pace = LocalPace.current
    // the list's rows above the "Queue" heading
    val above = if (past.isNotEmpty()) past.size + 1 else 0
    val first = above + 1
    val list = rememberLazyListState(above)
    val reorder = rememberReorder(list)
    val row = rowHeight()
    val rowPx = with(LocalDensity.current) { row.toPx() }
    // opened, or a new song: the "Queue" heading at the top, the history out of sight above it
    LaunchedEffect(state.index, state.current?.id) { list.scrollToItem(above) }
    Column(modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = side, end = side, top = 10.dp, bottom = 2.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Pill(Ic.ArrowsShuffle, "Shuffle", state.shuffle, Modifier.weight(1f), { player.setShuffle(!state.shuffle) }, null)
            Pill(
                if (state.repeat == Repeat.ONE) Ic.RepeatOnce else Ic.Repeat,
                when (state.repeat) { Repeat.OFF -> "Repeat: Off"; Repeat.ALL -> "Repeat"; Repeat.ONE -> "Repeat one" },
                state.repeat != Repeat.OFF, Modifier.weight(1f), { env.act.cycleRepeat() }, { nav.menu = env.act.repeatMenu() },
            )
        }
        BoxWithConstraints(Modifier.weight(1f)) {
            // room to scroll the history away however short the queue is
            val spare = (maxHeight - row * (coming.size + 2)).coerceAtLeast(0.dp)
            val drawn: List<Any> = remember(comingKeys) { comingKeys.map { "c$it" } }
            LazyColumn(Modifier.fillMaxSize().padding(top = 4.dp).fadedEdges(10.dp, 36.dp), state = list, contentPadding = PaddingValues(bottom = 24.dp)) {
                if (past.isNotEmpty()) {
                    item(key = "history") {
                        Heading("History", "Clear history", true) {
                            nav.confirm = ConfirmBox("Clear history?", "", "Clear") { player.clearHistory() }
                        }
                    }
                    itemsIndexed(past, key = { i, s -> "past$i:${s.id}" }) { _, s ->
                        SongRow(s, s.artist, { env.act.replay(s) }, null, Modifier.alpha(.75f))
                    }
                }
                item(key = "queue") {
                    Heading("Continue playing", "Clear queue", state.queue.isNotEmpty(), note = if (coming.isEmpty()) "" else "${coming.size} songs · ${fmtTime(coming.sumOf { it.song.durationSec })}") {
                        nav.confirm = ConfirmBox("Clear the queue?", "Playback stops.", "Clear") {
                            player.clear()
                            nav.closeNow()
                        }
                    }
                }
                itemsIndexed(coming, key = { n, _ -> "c${comingKeys[n]}" }) { n, c ->
                    val place = if (!rowsMove) Modifier else Modifier.animateItem(
                        fadeInSpec = null, fadeOutSpec = null,
                        placementSpec = if (reorder.quiet) null else snapSpring(pace, IntOffset(1, 1)),
                    )
                    SongRow(
                        c.song, "${c.song.artist} • ${fmtTime(c.song.durationSec)}", { player.jumpTo(c.index) },
                        { nav.menu = env.act.queueMenu(c.song, c.index) },
                        place.reorderRow(reorder, n).background(if (reorder.from == n) Color(0xF23A3A44) else Color.Transparent),
                    ) {
                        DragHandle(reorder, n, coming.size, first, rowPx, "Move ${c.song.title}", { nav.menu = it }) { from, to ->
                            val a = coming.getOrNull(from)
                            val b = coming.getOrNull(to)
                            if (a != null && b != null) player.move(a.index, b.index)
                        }
                    }
                }
                item(key = "add") {
                    Row(
                        Modifier.fillMaxWidth().height(rowHeight()).clickable(role = Role.Button) { nav.adding = true }.padding(horizontal = side),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        Box(Modifier.size(42.dp).clip(RoundedCornerShape(6.dp)).background(Veil), contentAlignment = Alignment.Center) { Icon(Ic.Plus, size = 22.dp) }
                        Text("Add songs to queue", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                item(key = "spare") { Spacer(Modifier.height(spare)) }
            }
            if (rowsMove) Box(Modifier.fillMaxSize().padding(top = 4.dp).clipToBounds()) {
                LeavingRow(drawn, coming, state.queue.size, list) { c ->
                    SongRow(c.song, "${c.song.artist} • ${fmtTime(c.song.durationSec)}", {}, null)
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Pill(icon: Ic, label: String, on: Boolean, modifier: Modifier, onClick: () -> Unit, onHold: (() -> Unit)?) {
    val source = pressSource()
    val hop = if (icon == Ic.ArrowsShuffle && LocalMotion.current[Anim.ICONS]) rememberNudge(1) else null
    Box(
        modifier.height(44.dp).press(source, .97f).clip(RoundedCornerShape(22.dp)).background(if (on) Color.Transparent else Color.White.copy(alpha = .12f))
            .popFill(on, Color.White.copy(alpha = .85f), 22.dp)
            .combinedClickable(
                interactionSource = source, indication = LocalIndication.current, role = Role.Button,
                onClick = { hop?.run(); onClick() }, onLongClick = onHold, onLongClickLabel = onHold?.let { "Repeat options" },
            )
            .semantics { contentDescription = label; selected = on },
        contentAlignment = Alignment.Center,
    ) {
        SwapIcon(icon, if (hop == null) Modifier else Modifier.graphicsLayer { translationX = hop.at * density }, 21.dp, if (on) Color(0xFF222222) else Color.White)
    }
}
