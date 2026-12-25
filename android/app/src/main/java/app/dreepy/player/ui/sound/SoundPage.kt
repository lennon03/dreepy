package app.dreepy.player.ui.sound

import app.dreepy.player.ui.common.roomFor
import androidx.compose.ui.unit.sp
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Segments
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import app.dreepy.player.ui.common.Switch
import androidx.compose.material3.Text
import app.dreepy.player.ui.common.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.core.cleanSpatialMode
import app.dreepy.core.spatialModeName
import app.dreepy.player.AppGraph
import app.dreepy.player.ui.theme.Dreepy
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.semantics.Role

private const val SHOWN = 4 // the rest are on the Volume boost page

/** Where the settings open: the way to everything, the sound as one group of it. */
@Composable
fun SoundPage(graph: AppGraph, go: (Page) -> Unit) {
    val now = rememberNow(graph)
    val s = now.s
    val held by graph.sound.holdOriginal.collectAsStateWithLifecycle()
    VolumeWarning(graph, now)
    val library by graph.libraryMode.state.collectAsStateWithLifecycle()
    Card(Modifier.padding(bottom = 4.dp)) {
        SwitchRow("Library mode", library.enabled, { graph.libraryMode.setEnabled(it) })
    }
    Text(
        if (library.blocked) "Never on the speaker. Connect headphones or Bluetooth to play."
        else "Never on the speaker: only Bluetooth, wired or USB.",
        Modifier.padding(horizontal = 16.dp), style = Hint,
    )
    val wishing by graph.wishlist.enabled.collectAsStateWithLifecycle()
    Card {
        SwitchRow("Wishlist", wishing, { graph.wishlist.setEnabled(it) })
    }
    Text(
        "Lists what else your artists have released, from Deezer, for you to wish for. Sends the artist's name.",
        Modifier.padding(horizontal = 16.dp), style = Hint,
    )
    SectionTitle("Library and devices")
    Card {
        NavRow("Library", icon = Ic.Books) { go(Page.LIBRARY) }
        Divider()
        NavRow("Sync with computer", icon = Ic.Refresh) { go(Page.SYNC) }
        Divider()
        val usb by graph.usb.ui.collectAsStateWithLifecycle()
        NavRow("USB DAC", if (usb.on) "On" else "Off", Ic.Plug) { go(Page.USB) }
    }
    SectionTitle("Look")
    Card {
        NavRow("Appearance", icon = Ic.Palette) { go(Page.LOOK) }
    }
    SectionTitle("Sound")
    Card {
        PreviewCard(graph, now, { go(Page.LOUDNESS) }, original = held)
        Divider()
        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Boost", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            val on = s.groups.withIndex().filter { it.value.enabled }
            for ((i, g) in on.take(SHOWN)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Dot(groupColor(i))
                    Text(g.name, Modifier.width(roomFor(52.dp, 26.sp, 26.sp, around = 0.dp)), maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall)
                    GroupSlider(graph, s, g, Modifier.weight(1f), enabled = s.volumeEqEnabled)
                }
            }
            if (on.size > SHOWN || on.isEmpty()) TextButton(onClick = { go(Page.BOOST) }) { Text("All groups") }
        }
    }
    HoldButton(graph)
    Card {
        ProfileRow(graph, now)
        Divider()
        NavRow("Loudness", icon = Ic.Volume) { go(Page.LOUDNESS) }
        Divider()
        NavRow("Set by ear", icon = Ic.Ear) { go(Page.EAR) }
        Divider()
        NavRow("Magic finder", icon = Ic.Search) { go(Page.MAGIC) }
        Divider()
        NavRow("Equalizer", icon = Ic.Adjustments, on = s.fixedEnabled, onSwitch = { v -> graph.sound.update { it.copy(fixedEnabled = v) } }) { go(Page.EQUALIZER) }
        Divider()
        NavRow("Volume boost", icon = Ic.ChartLine, on = s.volumeEqEnabled, onSwitch = { v -> graph.sound.update { it.copy(volumeEqEnabled = v) } }) { go(Page.BOOST) }
        Divider()
        NavRow("Spatial audio", spatialModeName(cleanSpatialMode(s.spatialMode)).removePrefix("Headphones (").removeSuffix(")"), Ic.Cube) { go(Page.SPATIAL) }
    }
    SectionTitle("More")
    Card {
        NavRow("Guide", icon = Ic.Book) { go(Page.GUIDE) }
        Divider()
        NavRow("Export and reset", icon = Ic.Download) { go(Page.EXPORT) }
        Divider()
        NavRow("Loudness lab", icon = Ic.Lab) { go(Page.LAB) }
        Divider()
        NavRow("Advanced", icon = Ic.Settings) { go(Page.ADVANCED) }
        Divider()
        NavRow("About", icon = Ic.Music) { go(Page.ABOUT) }
    }
}

/** The warning over the sound pages when the phone volume is over the limit and the sound is cut. */
@Composable
fun VolumeWarning(graph: AppGraph, now: Now) {
    val volume by graph.sound.volume.collectAsStateWithLifecycle()
    if (now.live.silent) Note("Phone volume ${Math.round(volume.scalar * 100)}% is over your ${trimNumber(now.s.volumeWarnPercent)}% limit. The sound is cut.", Dreepy.error)
}

/** Held: the sound without the boost and the equalizer, never louder. */
@Composable
private fun HoldButton(graph: AppGraph) {
    DisposableEffect(Unit) { onDispose { graph.sound.holdOriginal.value = false } }
    val held by graph.sound.holdOriginal.collectAsStateWithLifecycle()
    Box(
        Modifier.padding(top = 12.dp).fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(14.dp))
            .background(if (held) Dreepy.primary else Dreepy.bg2)
            .semantics { contentDescription = "Hold for original" }
            .holdable(held) { graph.sound.holdOriginal.value = it },
        contentAlignment = Alignment.Center,
    ) { Text("Hold for original", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium) }
}

/** A small label and its switch, pressed as one. */
@Composable
internal fun LabelSwitch(text: String, label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.toggleable(checked, role = Role.Switch, onValueChange = onChange).heightIn(min = 48.dp).semantics { contentDescription = label },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(text, style = Hint)
        Switch(checked, null)
    }
}

/** How the player looks (web/android/shell/SoundRows.svelte). */
@Composable
fun LookPage(go: (Page) -> Unit) {
    val ui = UiPrefs.of(LocalContext.current)
    Card {
        SwitchRow("Album art behind the player", ui.backdrop, { ui.backdrop = it })
        Divider()
        SwitchRow("Album colour behind the library", ui.tint, { ui.tint = it })
        Divider()
        SwitchRow("Reduce glass effects", ui.solid, { ui.solid = it })
        Divider()
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Seek bar", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            Segments(listOf(true to "Loudness bars", false to "Thin line"), ui.seekBars, { ui.seekBars = it })
        }
    }
    Card(Modifier.padding(top = 12.dp)) {
        SwitchRow("Fast animations", ui.fastAnimations, { ui.fastAnimations = it })
        Divider()
        NavRow("Animations") { go(Page.ANIMATIONS) }
    }
}
