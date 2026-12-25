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
        SwitchRow("Open on Home", ui.homeFirst, { ui.homeFirst = it }, "Off: the app opens on the library")
        Divider()
        SwitchRow("Fetch artist pictures online", ui.artistWeb, { ui.artistWeb = it }, "Only the artist's name is sent")
        Divider()
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Closing the player", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            Segments(listOf(false to "Into mini player", true to "Fade"), ui.closeFade, { ui.closeFade = it })
        }
        Divider()
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)) {
            Text("Volume slider looseness", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            ValueSlider("Volume slider looseness", ui.volumeLoose.toDouble(), 0.0..1.0, { ui.volumeLoose = it.toFloat() }, Modifier, text = if (ui.volumeLoose <= 0f) "Off" else "${(ui.volumeLoose * 100).toInt()}%")
        }
    }
    Card(Modifier.padding(top = 12.dp)) {
        SwitchRow("Fast animations", ui.fastAnimations, { ui.fastAnimations = it })
        Divider()
        NavRow("Animations") { go(Page.ANIMATIONS) }
    }
}
