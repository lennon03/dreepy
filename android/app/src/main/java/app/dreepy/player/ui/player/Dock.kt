package app.dreepy.player.ui.player

import androidx.compose.foundation.background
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
        Modifier.padding(horizontal = 12.dp).fillMaxWidth().onGloballyPositioned { sheet.mini = it.boundsInRoot() }
            .alpha((1f - sheet.p * 5f).coerceIn(0f, 1f))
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
                if (sheet.p == 0f) Cover(t, 96, Modifier.size(40.dp), 8.dp)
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
