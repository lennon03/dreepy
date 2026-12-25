package app.dreepy.player.ui.player

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.graphics.Shape
import app.dreepy.player.ui.common.LocalGround
import app.dreepy.player.ui.sound.UiPrefs
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.layout.layout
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
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.util.lerp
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
import app.dreepy.player.ui.common.Nav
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
        Modifier.fillMaxWidth()
            .graphicsLayer {
                alpha = if (sheet.flight.way == Way.FADE) (1f - sheet.p).coerceIn(0f, 1f) else (1f - sheet.p * 5f).coerceIn(0f, 1f)
            }
            .barSurface(RoundedCornerShape(29.dp)).height(roomFor(56.dp, 18.sp, 18.sp)).graphicsLayer {}.progress(t.id, position).padding(start = 9.dp, end = 6.dp)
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
            Box(Modifier.size(38.dp).onGloballyPositioned { sheet.miniArt = it.boundsInRoot() }) {
                // away while it is the big cover
                SongTurn(
                    t, Modifier.size(38.dp).graphicsLayer { alpha = if (sheet.flight.way == Way.MINI && sheet.p > .2f) 0f else 1f },
                    shift = { 12.dp.toPx() }, swipe = swipe, prepare = { readCover(library, it, 96) },
                ) { Cover(it, 96, Modifier.size(38.dp), 8.dp) }
            }
            SongTurn(t, shift = { 12.dp.toPx() }, swipe = swipe, wait = 40, length = 200) { s ->
                Column(Modifier.fillMaxWidth()) {
                    Text(s.title, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        if (s.id != t.id) s.artist else if (state.measuring != null) "Measuring loudness…" else state.error ?: s.artist,
                        fontSize = 13.sp, lineHeight = 18.sp, color = Dreepy.text2, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
        IconBtn(if (state.playing) Ic.PlayerPause else Ic.PlayerPlay, if (state.playing) "Pause" else "Play", { env.act.player.toggle() }, size = 46.dp, iconSize = 22.dp)
        IconBtn(Ic.PlayerTrackNext, "Next track", { turns.ask(1); env.act.player.next() }, size = 46.dp, iconSize = 24.dp, nudge = 1)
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
    val inset = 32.dp // past the round ends
    val ink = Dreepy.ink
    return onSizeChanged { width = it.width }.drawWithContent {
        drawContent()
        val from = inset.toPx()
        val run = size.width - 2 * from
        val h = 2.dp.toPx()
        val y = size.height - h - 1.dp.toPx()
        if (width > 0 && run > 0) drawRoundRect(ink.copy(alpha = .55f), Offset(from, y), Size(run * done / width, h), CornerRadius(h))
    }
}

/** Which tab the screen belongs to. */
private fun hereOf(nav: Nav) = when {
    nav.queue -> "queue"
    nav.now -> ""
    nav.searchOpen -> "search"
    nav.settings != null -> "settings"
    nav.page == null && nav.list == null && nav.home -> "home"
    else -> "library"
}

/** What the bottom bar lies on: glass, or, if so chosen, the page's own colour, so that only the icons stand out. */
@Composable
private fun Modifier.barSurface(shape: Shape): Modifier {
    if (!UiPrefs.of(LocalContext.current).solidBar) return glass(shape)
    val ground = LocalGround.current
    return clip(shape).drawBehind { drawRect(ground.value) }
}

private class TabOf(val id: String, val label: String, val icon: Ic)

private val TABS = listOf(
    TabOf("home", "Home", Ic.Home), TabOf("library", "Library", Ic.Books),
    TabOf("queue", "Queue", Ic.Queue), TabOf("settings", "Settings", Ic.Settings),
)

private fun open(nav: Nav, id: String, hasSong: Boolean) = when (id) {
    "home" -> nav.openHome()
    "settings" -> nav.openSettings(SettingsPage.SOUND)
    "library" -> nav.openLibrary()
    else -> nav.openQueue(hasSong)
}

/**
 * The floating tab bar: Home, Settings, Library, Queue. `shrink` (0 to 1) folds it into one round button with the tab one
 * is on; a tap on that opens the bar again.
 */
@Composable
fun BottomBar(env: Env, hasSong: Boolean, modifier: Modifier = Modifier, shrink: () -> Float = { 0f }, unfold: () -> Unit = {}) {
    val nav = env.nav
    val here = hereOf(nav)
    val folded by remember(shrink) { derivedStateOf { shrink() > .5f } }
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
    // folding, the bar closes in on the tab one is on: that icon slides to the middle of the round button, the others go out
    val there = TABS.firstOrNull { it.id == here }?.id ?: TABS[0].id
    val open = remember { intArrayOf(0) }
    Box(modifier.barSurface(RoundedCornerShape(30.dp)).height(TAB_BAR)) {
        Row(
            Modifier
                // the row keeps its open width, whatever is left of the bar
                .layout { measurable, constraints ->
                    if (shrink() == 0f || open[0] == 0) open[0] = constraints.maxWidth
                    val row = measurable.measure(Constraints.fixed(open[0], constraints.maxHeight))
                    layout(constraints.maxWidth, row.height) {
                        val at = places[there]?.center?.x
                        val to = if (at != null) (TAB_BAR.toPx() / 2 - ROW_SIDE.toPx() - at) * shrink().coerceIn(0f, 1f) else 0f
                        row.place(to.roundToInt(), 0)
                    }
                }
                .height(TAB_BAR).padding(horizontal = ROW_SIDE)
                .then(if (slides) Modifier.slidingPill(places[here]) { 1f - shrink() * 2f } else Modifier)
                .then(if (folded) Modifier.clearAndSetSemantics {} else Modifier),
            horizontalArrangement = Arrangement.SpaceAround,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TABS.forEach { tab ->
                val on = here == tab.id
                val enabled = tab.id != "queue" || hasSong
                val source = pressSource()
                Box(
                    Modifier.weight(1f).height(52.dp).onPlaced { places[tab.id] = it.boundsInParent() }
                        .press(source, .94f).clip(RoundedCornerShape(26.dp))
                        .background(if (on && !slides) TabFill else Color.Transparent)
                        .clickable(source, LocalIndication.current, enabled = enabled && !folded, role = Role.Tab) { open(nav, tab.id, hasSong) }
                        .semantics { contentDescription = tab.label; selected = on }
                        .graphicsLayer { alpha = (if (enabled) 1f else .4f) * if (tab.id == there) 1f else (1f - shrink() * 2.5f).coerceIn(0f, 1f) },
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
                    val ink = TabInk
                    val glow = TabLit
                    Icon(
                        tab.icon,
                        Modifier.graphicsLayer {
                            scaleX = bump.value
                            scaleY = scaleX
                            if (tab.id == "queue") translationY = -hop.value * density
                        },
                        25.dp, tint = { lerp(ink, glow, lit.value) },
                    )
                    if (tab.id == "queue") Box(
                        Modifier.align(Alignment.Center).offset(x = 17.dp, y = (-13).dp).size(7.dp).graphicsLayer { alpha = dot.value }
                            .clip(CircleShape).background(TabLit),
                    )
                }
            }
        }
        if (folded) Box(
            Modifier.size(TAB_BAR).clip(CircleShape).clickable(role = Role.Button, onClick = unfold)
                .semantics { contentDescription = "Show tabs" },
        )
    }
}

/** Search has its own round button beside the bar. */
@Composable
fun SearchButton(env: Env, modifier: Modifier = Modifier) {
    val on = hereOf(env.nav) == "search"
    Box(
        modifier.size(TAB_BAR).barSurface(CircleShape).clickable(role = Role.Button) { env.nav.openSearch() }
            .semantics { contentDescription = "Search"; selected = on },
        contentAlignment = Alignment.Center,
    ) { Icon(Ic.Search, size = 25.dp, color = if (on) TabLit else Dreepy.text) }
}

val TAB_BAR = 60.dp
private val ROW_SIDE = 4.dp

/**
 * The floating parts' arrangement: the mini player over the tabs and the search button; folded, all three on one line. The
 * height is that of the open form either way, so that the lists under it do not jump.
 */
@Composable
fun DockLayout(shrink: () -> Float, mini: (@Composable () -> Unit)?, tabs: @Composable () -> Unit, search: @Composable () -> Unit, modifier: Modifier = Modifier) {
    Layout(
        contents = listOf(mini ?: {}, tabs, search),
        modifier = modifier,
    ) { (minis, bars, searches), constraints ->
        val s = shrink().coerceIn(0f, 1f)
        val side = 12.dp.roundToPx()
        val gap = 8.dp.roundToPx()
        val bar = TAB_BAR.roundToPx()
        val width = constraints.maxWidth
        val inner = width - 2 * side
        val round = searches.first().measure(Constraints.fixed(bar, bar))
        // the tabs close and the player makes room for them first, then it comes down: it never lies over them
        val across = (s * 2f).coerceAtMost(1f)
        val down = (s * 2f - 1f).coerceAtLeast(0f)
        val tabsWide = lerp((inner - bar - gap).toFloat(), bar.toFloat(), across).roundToInt()
        val tabsPlaced = bars.first().measure(Constraints.fixed(tabsWide, bar))
        val miniFolded = inner - 2 * (bar + gap)
        val miniWide = lerp(inner.toFloat(), miniFolded.toFloat(), across).roundToInt()
        val player = minis.firstOrNull()?.measure(Constraints(minWidth = miniWide, maxWidth = miniWide))
        val playerHigh = player?.height ?: 0
        val height = (if (player != null) playerHigh + gap else 0) + bar
        layout(width, height) {
            val rowTop = height - bar
            tabsPlaced.place(side, rowTop)
            round.place(width - side - bar, rowTop)
            if (player != null) {
                val x = lerp(side.toFloat(), (side + bar + gap).toFloat(), across).roundToInt()
                val y = lerp(0f, rowTop + (bar - playerHigh) / 2f, down).roundToInt()
                player.place(x, y)
            }
        }
    }
}

private val TabFill: Color @Composable @androidx.compose.runtime.ReadOnlyComposable get() = Dreepy.ink.copy(alpha = .10f)
private val TabInk: Color @Composable @androidx.compose.runtime.ReadOnlyComposable get() = Dreepy.ink.copy(alpha = .72f)
private val TabLit: Color @Composable @androidx.compose.runtime.ReadOnlyComposable get() = Dreepy.lit

/** One pill behind the tabs that slides to the chosen one, `at`; with none chosen it fades where it is. */
@Composable
private fun Modifier.slidingPill(at: Rect?, strength: () -> Float): Modifier {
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
    val fill = TabFill
    return drawBehind {
        val a = show.value * strength().coerceIn(0f, 1f)
        if (a > 0f) drawRoundRect(
            fill.copy(alpha = fill.alpha * a), Offset(x.value, size.top), Size(size.width, size.height),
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
    Box(modifier.height(roomFor(56.dp, 18.sp, 18.sp)).onGloballyPositioned { sheet.mini = it.boundsInRoot() }) {
        if (here) Box(Modifier.graphicsLayer {
            val r = rise.value
            // down behind the tab bar, which is drawn over it, and off the screen
            translationY = (1 - r) * size.height * 2.4f
            alpha = (r * 3f).coerceIn(0f, 1f)
        }) { MiniPlayer(env, state, sheet, position) }
    }
}
