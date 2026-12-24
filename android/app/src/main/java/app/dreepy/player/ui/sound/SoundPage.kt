package app.dreepy.player.ui.sound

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
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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

/** Sound: where the settings open, and the way to every other settings page. */
@Composable
fun SoundPage(graph: AppGraph, go: (Page) -> Unit) {
    val now = rememberNow(graph)
    val s = now.s
    val held by graph.sound.holdOriginal.collectAsStateWithLifecycle()
    var eqOpen by rememberSaveable { mutableStateOf(false) }
    var spatialOpen by rememberSaveable { mutableStateOf(false) }
    VolumeWarning(graph, now)
    Card {
        PreviewCard(graph, now, { go(Page.LOUDNESS) }, original = held)
        Divider()
        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Boost", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            val on = s.groups.withIndex().filter { it.value.enabled }
            for ((i, g) in on.take(SHOWN)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Dot(groupColor(i))
                    Text(g.name, Modifier.width(56.dp), maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall)
                    GroupSlider(graph, s, g, Modifier.weight(1f), enabled = s.volumeEqEnabled)
                }
            }
            if (on.size > SHOWN || on.isEmpty()) TextButton(onClick = { go(Page.BOOST) }) { Text("All groups") }
        }
    }
    HoldButton(graph)
    Card(Modifier.padding(top = 12.dp)) {
        ProfileRow(graph, now)
        Divider()
        NavRow("Loudness") { go(Page.LOUDNESS) }
        Divider()
        NavRow("Set by ear") { go(Page.EAR) }
        Divider()
        NavRow("Magic finder") { go(Page.MAGIC) }
        Divider()
        val bands = s.fixedFilters.count { it.enabled }
        NavRow("Equalizer", if (bands == 0) "" else "$bands ${if (bands == 1) "band" else "bands"}", eqOpen) { eqOpen = !eqOpen }
        SwitchPair(s.fixedEnabled, s.volumeEqEnabled, { v -> graph.sound.update { it.copy(fixedEnabled = v) } }, { v -> graph.sound.update { it.copy(volumeEqEnabled = v) } })
        if (eqOpen) EqRows(graph, now) { go(Page.EQUALIZER) }
        Divider()
        NavRow("Spatial audio", spatialModeName(cleanSpatialMode(s.spatialMode)).removePrefix("Headphones (").removeSuffix(")"), spatialOpen) { spatialOpen = !spatialOpen }
        if (spatialOpen) SpatialRows(graph, now) { go(Page.SPATIAL) }
        Divider()
        NavRow("Library") { go(Page.LIBRARY) }
        Divider()
        NavRow("Volume boost") { go(Page.BOOST) }
    }
    Card(Modifier.padding(top = 12.dp)) {
        NavRow("Export and reset") { go(Page.EXPORT) }
        Divider()
        NavRow("Loudness lab") { go(Page.LAB) }
        Divider()
        NavRow("Advanced") { go(Page.ADVANCED) }
    }
    LookCard()
    Card(Modifier.padding(top = 12.dp)) { NavRow("Animations") { go(Page.ANIMATIONS) } }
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
        Modifier.padding(top = 12.dp).fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(10.dp))
            .background(if (held) Dreepy.primary else Dreepy.bg2)
            .semantics { contentDescription = "Hold for original" }
            .holdable(held) { graph.sound.holdOriginal.value = it },
        contentAlignment = Alignment.Center,
    ) { Text("Hold for original", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium) }
}

@Composable
private fun SwitchPair(eq: Boolean, byVolume: Boolean, onEq: (Boolean) -> Unit, onByVolume: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        LabelSwitch("EQ", "EQ: the equalizer", eq, onEq)
        Box(Modifier.weight(1f))
        LabelSwitch("By volume", "By volume: volume boost", byVolume, onByVolume)
    }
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
private fun LookCard() {
    val ui = UiPrefs.of(LocalContext.current)
    Card(Modifier.padding(top = 12.dp)) {
        SwitchRow("Album art in the background", ui.backdrop, { ui.backdrop = it })
        Divider()
        SetRow("Seek bar")
        Segments(listOf(true to "Loudness bars", false to "Thin line"), ui.seekBars, { ui.seekBars = it }, Modifier.padding(horizontal = 16.dp).padding(bottom = 12.dp))
        Divider()
        SwitchRow("Reduce glass effects", ui.solid, { ui.solid = it })
        Divider()
        SwitchRow("Fast animations", ui.fastAnimations, { ui.fastAnimations = it })
    }
}
