package app.dreepy.player.ui.player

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

/** The floating player above the tab bar: cover, title, artist, play / pause, next. A tap or a swipe up opens Now Playing. */
@Composable
fun MiniPlayer(env: Env, state: PlayerState, sheet: NowSheet) {
    val t = state.current ?: return
    val nav = env.nav
    val open by rememberUpdatedState({ nav.openNow() })
    Row(
        Modifier.padding(horizontal = 12.dp).fillMaxWidth()
            .graphicsLayer { alpha = (1f - sheet.p * 5f).coerceIn(0f, 1f) }
            .glass(RoundedCornerShape(29.dp)).height(58.dp).padding(start = 9.dp, end = 10.dp)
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
            Modifier.weight(1f).clickable(role = Role.Button) { nav.openNow() }.semantics { contentDescription = "Open Now Playing" },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.size(40.dp).onGloballyPositioned { sheet.miniArt = it.boundsInRoot() }) {
                // away while it is the big cover
                Cover(t, 96, Modifier.size(40.dp).graphicsLayer { alpha = if (sheet.flight.way == Way.MINI && sheet.p > 0f) 0f else 1f }, 8.dp)
            }
            Column {
                Text(t.title, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    if (state.measuring != null) "Measuring loudness…" else state.error ?: t.artist,
                    fontSize = 13.sp, lineHeight = 18.sp, color = Color.White.copy(alpha = .72f), maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
        IconBtn(if (state.playing) Ic.PlayerPause else Ic.PlayerPlay, if (state.playing) "Pause" else "Play", { env.act.player.toggle() }, size = 46.dp, iconSize = 24.dp)
        IconBtn(Ic.PlayerTrackNext, "Next track", { env.act.player.next() }, size = 46.dp, iconSize = 26.dp)
    }
}

/** The floating tab bar: Library, Sound, Search, Queue. Icons only: the names are for screen readers. */
@Composable
fun BottomBar(env: Env, hasSong: Boolean) {
    val nav = env.nav
    val here = when {
        nav.queue -> "queue"
        nav.now -> ""
        nav.searchOpen -> "search"
        nav.settings != null -> if (nav.settings == SettingsPage.LIBRARY) "" else "sound"
        else -> "library"
    }
    Row(
        Modifier.padding(horizontal = 12.dp).fillMaxWidth().glass(RoundedCornerShape(28.dp)).height(56.dp).padding(horizontal = 6.dp),
        horizontalArrangement = Arrangement.SpaceAround,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        @Composable
        fun Tab(id: String, label: String, icon: Ic, enabled: Boolean = true, go: () -> Unit) {
            val on = here == id
            Box(
                Modifier.weight(1f).widthIn(max = 72.dp).height(44.dp).clip(RoundedCornerShape(22.dp))
                    .background(if (on) Color.White.copy(alpha = .11f) else Color.Transparent)
                    .clickable(enabled = enabled, role = Role.Tab, onClick = go)
                    .semantics { contentDescription = label; selected = on }.alpha(if (enabled) 1f else .4f),
                contentAlignment = Alignment.Center,
            ) { Icon(icon, size = 25.dp, color = if (on) Color(0xFF4DA3FF) else Color.White.copy(alpha = .66f)) }
        }
        Tab("library", "Library", Ic.Books) { nav.openLibrary() }
        Tab("sound", "Sound settings", Ic.Adjustments) { nav.openSettings(SettingsPage.SOUND) }
        Tab("search", "Search", Ic.Search) { nav.openSearch() }
        Tab("queue", "Queue", Ic.Playlist, hasSong) { nav.openQueue(hasSong) }
    }
}

/**
 * The mini player's place over the tab bar, kept while it is away so that nothing under it moves. `up`: it is wanted;
 * `slide`: it comes out of the foot of the screen and goes back into it.
 */
@Composable
fun MiniSlot(env: Env, state: PlayerState, sheet: NowSheet, up: Boolean, slide: Boolean) {
    val rise = remember { Animatable(if (slide) 0f else 1f) }
    val length = ms(240)
    LaunchedEffect(up, slide) {
        val to = if (up) 1f else 0f
        if (slide) rise.animateTo(to, tween(length)) else rise.snapTo(to)
    }
    val here by remember(up) { derivedStateOf { up || rise.value > 0f } }
    Box(Modifier.fillMaxWidth().height(58.dp).onGloballyPositioned { sheet.mini = it.boundsInRoot() }) {
        if (here) Box(Modifier.graphicsLayer {
            val r = rise.value
            // down behind the tab bar, which is drawn over it, and off the screen
            translationY = (1 - r) * size.height * 2.4f
            alpha = (r * 3f).coerceIn(0f, 1f)
        }) { MiniPlayer(env, state, sheet) }
    }
}
