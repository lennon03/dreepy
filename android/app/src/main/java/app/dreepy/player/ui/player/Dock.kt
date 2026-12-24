package app.dreepy.player.ui.player

import app.dreepy.player.ui.common.roomFor
import kotlin.math.roundToInt
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.foundation.layout.heightIn
import androidx.compose.animation.core.FastOutLinearInEasing
import app.dreepy.player.playback.Position
import app.dreepy.player.ui.theme.Dreepy
import kotlinx.coroutines.delay
import androidx.compose.foundation.layout.offset
import app.dreepy.player.ui.common.popSpring
import app.dreepy.player.ui.common.EaseOut
import app.dreepy.player.ui.common.readCover
import app.dreepy.player.ui.common.LocalLibrary
import kotlinx.coroutines.launch
import androidx.compose.animation.core.spring
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.boundsInParent
import androidx.compose.ui.layout.onPlaced
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.foundation.LocalIndication
import app.dreepy.player.ui.common.press
import app.dreepy.player.ui.common.pressSource
import app.dreepy.player.ui.common.LocalPace
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.Anim
import androidx.compose.foundation.background
import app.dreepy.player.ui.common.ms
import androidx.compose.runtime.remember
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.ui.common.Cover
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.glass
import app.dreepy.player.ui.sound.SettingsPage
import androidx.compose.ui.semantics.stateDescription

/** The floating player above the tab bar: cover, title, artist, play / pause, next. A tap or a swipe up opens Now Playing. */
@Composable
fun MiniPlayer(env: Env, state: PlayerState, sheet: NowSheet, position: () -> Position) {
    val t = state.current ?: return
    val nav = env.nav
    val open by rememberUpdatedState({ nav.openNow() })
    val swipe = remember { Swipe() }
    val turns = LocalTurns.current
    val library = LocalLibrary.current
    val still = LocalMotion.current.still
    Row(
        Modifier.padding(horizontal = 12.dp).fillMaxWidth()
            .graphicsLayer { alpha = (1f - sheet.p * 5f).coerceIn(0f, 1f) }
            .glass(RoundedCornerShape(29.dp)).height(roomFor(58.dp, 18.sp, 18.sp)).graphicsLayer {}.progress(t.id, position).padding(start = 9.dp, end = 10.dp)
            .pointerInput(sheet) {
                val velocity = VelocityTracker()
                detectVerticalDragGestures(
                    onDragStart = { velocity.resetTracking(); sheet.begin() },
                    onDragEnd = { if (sheet.release(velocity.calculateVelocity().y)) open() },
                    onDragCancel = { sheet.release(0f) },
                ) { change, dy ->
                    velocity.addPosition(change.uptimeMillis, change.position)
                    change.consume()
                    sheet.drag(dy)
                }
            },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Row(
            Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button) { nav.openNow() }.semantics { contentDescription = "Open Now Playing"; stateDescription = "${t.title}, ${t.artist}" }
                .swipeSongs(swipe, t.id, { env.act.player.next() }, { env.act.player.prev() })
                .graphicsLayer { if (!still && swipe.id == t.id) swiped(swipe.x) },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.size(40.dp).onGloballyPositioned { sheet.miniArt = it.boundsInRoot() }) {
                // away while it is the big cover
                SongTurn(
                    t, Modifier.size(40.dp).graphicsLayer { alpha = if (sheet.flight.way == Way.MINI && sheet.p > 0f) 0f else 1f },
                    shift = { 12.dp.toPx() }, swipe = swipe, prepare = { readCover(library, it, 96) },
                ) { Cover(it, 96, Modifier.size(40.dp), 8.dp) }
            }
            SongTurn(t, shift = { 12.dp.toPx() }, swipe = swipe, wait = 40, length = 200) { s ->
                Column(Modifier.fillMaxWidth()) {
                    Text(s.title, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        if (s.id != t.id) s.artist else if (state.measuring != null) "Measuring loudness…" else state.error ?: s.artist,
                        fontSize = 13.sp, lineHeight = 18.sp, color = Color.White.copy(alpha = .72f), maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
        IconBtn(if (state.playing) Ic.PlayerPause else Ic.PlayerPlay, if (state.playing) "Pause" else "Play", { env.act.player.toggle() }, size = 46.dp, iconSize = 24.dp)
        IconBtn(Ic.PlayerTrackNext, "Next track", { turns.ask(1); env.act.player.next() }, size = 46.dp, iconSize = 26.dp, nudge = 1)
    }
}

/** How far the song is, as a hairline along the foot. It is drawn again only when it has a pixel to go. */
@Composable
private fun Modifier.progress(id: Long, position: () -> Position): Modifier {
    var width by remember { mutableIntStateOf(0) }
    val done by remember(id) {
        derivedStateOf {
            val p = position()
            if (p.durationSec > 0) (p.timeSec / p.durationSec * width).roundToInt().coerceIn(0, width) else 0
        }
    }
    val inset = 30.dp // past the round ends
    return onSizeChanged { width = it.width }.drawWithContent {
        drawContent()
        val from = inset.toPx()
        val run = size.width - 2 * from
        val h = 2.dp.toPx()
        val y = size.height - h - 1.dp.toPx()
        if (width > 0 && run > 0) drawRoundRect(Color.White.copy(alpha = .55f), Offset(from, y), Size(run * done / width, h), CornerRadius(h))
    }
}

/** The floating tab bar: Library, Sound, Search, Queue. Icons only: the names are for screen readers. */
@Composable
fun BottomBar(env: Env, hasSong: Boolean, modifier: Modifier = Modifier) {
    val nav = env.nav
    val here = when {
        nav.queue -> "queue"
        nav.now -> ""
        nav.searchOpen -> "search"
        nav.settings != null -> if (nav.settings == SettingsPage.LIBRARY || nav.settings == SettingsPage.GUIDE) "" else "sound"
        else -> "library"
    }
    val slides = LocalMotion.current[Anim.TABS]
    val places = remember { mutableStateMapOf<String, Rect>() }
    // something was put in the queue: its tab hops and shows a dot for a second
    val motion = LocalMotion.current
    val hop = remember { Animatable(0f) }
    val dot = remember { Animatable(0f) }
    val before = remember { intArrayOf(nav.queuedTimes) }
    val pace = LocalPace.current
    val up = ms(120)
    val fade = ms(150)
    LaunchedEffect(nav.queuedTimes) {
        if (nav.queuedTimes == before[0] || Anim.ADDED !in motion.chosen) return@LaunchedEffect
        before[0] = nav.queuedTimes
        if (motion[Anim.ADDED]) launch {
            hop.animateTo(5f, tween(up, easing = EaseOut))
            hop.animateTo(0f, popSpring(pace, .05f))
        }
        dot.animateTo(1f, tween(if (motion.still) 0 else fade))
        delay(1000)
        dot.animateTo(0f, tween(if (motion.still) 0 else fade))
    }
    Row(
        modifier.padding(horizontal = 12.dp).glass(RoundedCornerShape(28.dp)).height(56.dp).padding(horizontal = 6.dp)
            .then(if (slides) Modifier.slidingPill(places[here]) else Modifier),
        horizontalArrangement = Arrangement.SpaceAround,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        @Composable
        fun Tab(id: String, label: String, icon: Ic, enabled: Boolean = true, go: () -> Unit) {
            val on = here == id
            val source = pressSource()
            Box(
                Modifier.weight(1f).widthIn(max = 72.dp).height(48.dp).onPlaced { places[id] = it.boundsInParent() }
                    .press(source, .94f).clip(RoundedCornerShape(22.dp))
                    .background(if (on && !slides) TabFill else Color.Transparent)
                    .clickable(source, LocalIndication.current, enabled = enabled, role = Role.Tab, onClick = go)
                    .semantics { contentDescription = label; selected = on }.alpha(if (enabled) 1f else .4f),
                contentAlignment = Alignment.Center,
            ) {
                val lit = remember { Animatable(if (on) 1f else 0f) }
                val bump = remember { Animatable(1f) }
                val length = ms(160)
                val half = ms(100)
                LaunchedEffect(on, slides) {
                    val to = if (on) 1f else 0f
                    if (!slides) lit.snapTo(to)
                    else if (lit.value != to) {
                        launch { lit.animateTo(to, tween(length)) }
                        if (on) {
                            bump.animateTo(1.08f, tween(half))
                            bump.animateTo(1f, tween(half))
                        } else bump.snapTo(1f)
                    }
                }
                Icon(
                    icon,
                    Modifier.graphicsLayer {
                        scaleX = bump.value
                        scaleY = scaleX
                        if (id == "queue") translationY = -hop.value * density
                    },
                    25.dp, tint = { lerp(TabInk, TabLit, lit.value) },
                )
                if (id == "queue") Box(
                    Modifier.align(Alignment.Center).offset(x = 18.dp, y = (-10).dp).size(7.dp).graphicsLayer { alpha = dot.value }
                        .clip(CircleShape).background(TabLit),
                )
            }
        }
        Tab("library", "Library", Ic.Books) { nav.openLibrary() }
        Tab("sound", "Sound settings", Ic.Adjustments) { nav.openSettings(SettingsPage.SOUND) }
        Tab("search", "Search", Ic.Search) { nav.openSearch() }
        Tab("queue", "Queue", Ic.Queue, hasSong) { nav.openQueue(hasSong) }
    }
}

private val TabFill = Color.White.copy(alpha = .11f)
private val TabInk = Color.White.copy(alpha = .75f)
private val TabLit = Dreepy.lit

/** One pill behind the tabs that slides to the chosen one, `at`; with none chosen it fades where it is. */
@Composable
private fun Modifier.slidingPill(at: Rect?): Modifier {
    val x = remember { Animatable(0f) }
    val show = remember { Animatable(0f) }
    var size by remember { mutableStateOf(Rect.Zero) }
    val pace = LocalPace.current
    val length = ms(160)
    LaunchedEffect(at) {
        if (at == null) show.animateTo(0f, tween(length))
        else {
            size = at
            // the first time, and back from nowhere, it appears in place
            if (show.value == 0f) x.snapTo(at.left)
            launch { show.animateTo(1f, tween(length)) }
            x.animateTo(at.left, spring(.85f, 500f / (pace * pace), .5f))
        }
    }
    return drawBehind {
        val a = show.value
        if (a > 0f) drawRoundRect(
            TabFill.copy(alpha = TabFill.alpha * a), Offset(x.value, size.top), Size(size.width, size.height),
            CornerRadius(size.height / 2),
        )
    }
}

/**
 * The mini player's place over the tab bar, kept while it is away so that nothing under it moves. `up`: it is wanted;
 * `slide`: it comes out of the foot of the screen and goes back into it.
 */
@Composable
fun MiniSlot(env: Env, state: PlayerState, sheet: NowSheet, up: Boolean, slide: Boolean, position: () -> Position, modifier: Modifier = Modifier) {
    val rise = remember { Animatable(if (slide) 0f else 1f) }
    val length = ms(240)
    LaunchedEffect(up, slide) {
        val to = if (up) 1f else 0f
        if (slide) rise.animateTo(to, tween(length, easing = if (up) EaseOut else FastOutLinearInEasing)) else rise.snapTo(to)
    }
    val here by remember(up) { derivedStateOf { up || rise.value > 0f } }
    Box(modifier.height(roomFor(58.dp, 18.sp, 18.sp)).onGloballyPositioned { sheet.mini = it.boundsInRoot() }) {
        if (here) Box(Modifier.graphicsLayer {
            val r = rise.value
            // down behind the tab bar, which is drawn over it, and off the screen
            translationY = (1 - r) * size.height * 2.4f
            alpha = (r * 3f).coerceIn(0f, 1f)
        }) { MiniPlayer(env, state, sheet, position) }
    }
}
