package app.dreepy.player.ui.player

import androidx.compose.ui.unit.IntOffset
import androidx.compose.animation.core.tween
import app.dreepy.player.ui.common.snapSpring
import app.dreepy.player.ui.common.ms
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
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
import app.dreepy.player.ui.common.glass
import app.dreepy.player.ui.common.rememberReorder
import app.dreepy.player.ui.common.reorderRow

private val ROW = 56.dp

/** A song still to come, with its place in the queue. */
class Coming(val song: Song, val index: Int)

/**
 * What may still come: the songs after this one. With shuffle the player picks among those not played yet, which the player
 * does not tell: those in the session's history are left out.
 */
fun comingUp(state: PlayerState, history: List<Song>): List<Coming> {
    val played = if (state.shuffle) history.mapTo(HashSet()) { it.id } else emptySet<Long>()
    return state.queue.mapIndexedNotNull { i, s ->
        if (i != state.index && (if (state.shuffle) s.id !in played else i > state.index)) Coming(s, i) else null
    }
}

/** The history without what was there when it was cleared (the player keeps the newest ones only). */
fun historyAfter(history: List<Song>, cleared: List<Song>): List<Song> {
    var k = minOf(history.size, cleared.size)
    while (k > 0 && history.subList(0, k).map { it.id } != cleared.subList(cleared.size - k, cleared.size).map { it.id }) k--
    return history.drop(k)
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SongRow(song: Song, sub: String, onPick: () -> Unit, onMenu: (() -> Unit)?, modifier: Modifier = Modifier, end: @Composable () -> Unit = {}) {
    val source = pressSource()
    Row(
        modifier.fillMaxWidth().height(ROW).press(source, .985f)
            .combinedClickable(interactionSource = source, indication = LocalIndication.current, onClick = onPick, onLongClick = onMenu)
            .padding(start = 24.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Cover(song, 96, Modifier.size(42.dp))
        Column(Modifier.weight(1f)) {
            Text(song.title, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(sub, fontSize = 13.sp, lineHeight = 18.sp, color = Color.White.copy(alpha = .66f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        end()
    }
}

@Composable
private fun Heading(title: String, label: String, enabled: Boolean, onClear: () -> Unit) {
    Row(Modifier.fillMaxWidth().height(ROW).padding(start = 24.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, Modifier.weight(1f), fontSize = 18.sp, fontWeight = FontWeight.Bold)
        Text(
            "Clear", Modifier.clip(RoundedCornerShape(8.dp)).clickable(enabled = enabled, role = Role.Button, onClick = onClear)
                .semantics { contentDescription = label }.alpha(if (enabled) 1f else .4f).padding(horizontal = 12.dp, vertical = 10.dp),
            fontSize = 15.sp, color = Color.White.copy(alpha = .66f),
        )
    }
}

/** The queue, in Now Playing's page under the song's header. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Queue(env: Env, state: PlayerState, history: List<Song>, modifier: Modifier = Modifier) {
    val nav = env.nav
    val player = env.act.player
    var cleared by remember { mutableStateOf(emptyList<Song>()) }
    val past = remember(history, cleared) { historyAfter(history, cleared) }
    val coming = remember(state.queue, state.index, state.shuffle, history) { comingUp(state, history) }
    val comingKeys = remember(coming) { occurrenceKeys(coming.map { it.song.id }) }
    val rowsMove = LocalMotion.current[Anim.ROWS]
    val leave = ms(160)
    val pace = LocalPace.current
    // the list's rows above the "Queue" heading
    val above = if (past.isNotEmpty()) past.size + 1 else 0
    val first = above + 1
    val list = rememberLazyListState(above)
    val reorder = rememberReorder(list)
    val rowPx = with(LocalDensity.current) { ROW.toPx() }
    // opened, or a new song: the "Queue" heading at the top, the history out of sight above it
    LaunchedEffect(state.index, state.current?.id) { list.scrollToItem(above) }
    Column(modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, top = 10.dp, bottom = 2.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Pill(Ic.ArrowsShuffle, "Shuffle", state.shuffle, Modifier.weight(1f), { player.setShuffle(!state.shuffle) }, null)
            Pill(
                if (state.repeat == Repeat.ONE) Ic.RepeatOnce else Ic.Repeat,
                when (state.repeat) { Repeat.OFF -> "Repeat: Off"; Repeat.ALL -> "Repeat"; Repeat.ONE -> "Repeat One" },
                state.repeat != Repeat.OFF, Modifier.weight(1f), { env.act.cycleRepeat() }, { nav.menu = env.act.repeatMenu() },
            )
        }
        BoxWithConstraints(Modifier.weight(1f)) {
            // room to scroll the history away however short the queue is
            val spare = (maxHeight - ROW * (coming.size + 2)).coerceAtLeast(0.dp)
            LazyColumn(Modifier.fillMaxSize().padding(top = 4.dp), state = list) {
                if (past.isNotEmpty()) {
                    item(key = "history") { Heading("History", "Clear history", true) { cleared = history } }
                    itemsIndexed(past, key = { i, s -> "past$i:${s.id}" }) { _, s ->
                        SongRow(s, s.artist, { env.act.replay(s) }, null, Modifier.alpha(.55f))
                    }
                }
                item(key = "queue") {
                    Heading("Queue", "Clear queue", state.queue.isNotEmpty()) {
                        nav.confirm = ConfirmBox("Clear the queue?", "Playback stops and the queue is emptied.", "Clear") {
                            player.clear()
                            nav.closeNow()
                        }
                    }
                }
                itemsIndexed(coming, key = { n, _ -> "c${comingKeys[n]}" }) { n, c ->
                    val place = if (!rowsMove) Modifier else Modifier.animateItem(
                        fadeInSpec = null, fadeOutSpec = tween(leave),
                        placementSpec = if (reorder.quiet) null else snapSpring(pace, IntOffset(1, 1)),
                    )
                    SongRow(
                        c.song, "${c.song.artist} • ${fmtTime(c.song.durationSec)}", { player.jumpTo(c.index) },
                        { nav.menu = env.act.queueMenu(c.song, c.index) },
                        place.reorderRow(reorder, n).background(if (reorder.from == n) Color(0xF23A3A44) else Color.Transparent),
                    ) {
                        IconBtn(Ic.DotsVertical, "More for ${c.song.title}", { nav.menu = env.act.queueMenu(c.song, c.index) }, size = 40.dp, color = Color.White.copy(alpha = .5f))
                        DragHandle(reorder, n, coming.size, first, rowPx, "Move ${c.song.title}") { from, to ->
                            val a = coming.getOrNull(from)
                            val b = coming.getOrNull(to)
                            if (a != null && b != null) player.move(a.index, b.index)
                        }
                    }
                }
                item(key = "add") {
                    Row(
                        Modifier.fillMaxWidth().height(ROW).clickable { nav.adding = true }.padding(horizontal = 24.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        Box(Modifier.size(42.dp).glass(RoundedCornerShape(8.dp)), contentAlignment = Alignment.Center) { Icon(Ic.Plus, size = 22.dp) }
                        Text("Add songs to queue", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                item(key = "spare") { Spacer(Modifier.height(spare)) }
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
        modifier.height(40.dp).press(source, .97f).then(if (on) Modifier.clip(RoundedCornerShape(12.dp)) else Modifier.glass(RoundedCornerShape(12.dp)))
            .popFill(on, Color.White.copy(alpha = .85f), 12.dp)
            .combinedClickable(
                interactionSource = source, indication = LocalIndication.current, role = Role.Button,
                onClick = { hop?.run(); onClick() }, onLongClick = onHold,
            )
            .semantics { contentDescription = label; selected = on },
        contentAlignment = Alignment.Center,
    ) {
        SwapIcon(icon, if (hop == null) Modifier else Modifier.graphicsLayer { translationX = hop.at * density }, 21.dp, if (on) Color(0xFF222222) else Color.White)
    }
}
