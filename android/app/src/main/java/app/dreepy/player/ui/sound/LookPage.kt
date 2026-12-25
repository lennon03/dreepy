package app.dreepy.player.ui.sound

import app.dreepy.player.ui.theme.SongSize
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.Color
import androidx.compose.runtime.remember
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.border
import app.dreepy.player.ui.theme.ACCENTS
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
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Theme", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            Segments(ThemeMode.entries.map { it to it.label }, ui.theme, { ui.theme = it })
        }
        Divider()
        AccentPicker(ui)
        Divider()
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Type", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            Segments(listOf(true to "Fine", false to "Bold"), ui.fineType, { ui.fineType = it })
        }
        Divider()
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Song size", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            Segments(SongSize.entries.map { it to it.label }, ui.songSize, { ui.songSize = it })
        }
        Divider()
        SwitchRow("Album pages in the cover's colour", ui.coverTheme, { ui.coverTheme = it })
        Divider()
        SwitchRow("Translucent bottom bar and mini player", !ui.solidBar, { ui.solidBar = !it })
    }
    Card(Modifier.padding(top = 12.dp)) {
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Player background", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            Segments(BackStyle.entries.map { it to it.label }, ui.backStyle, { ui.backStyle = it })
            Text("Background light", style = MaterialTheme.typography.bodySmall)
            ValueSlider("Background light", ui.backLight.toDouble(), 0.0..1.0, { ui.backLight = it.toFloat() }, text = "${(ui.backLight * 100).toInt()}%")
        }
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

private fun hexOf(colour: Int) = "%06X".format(colour and 0xFFFFFF)

/** The accent: the ones offered, or any colour by its hex code. */
@Composable
private fun AccentPicker(ui: UiPrefs) {
    var typed by remember(ui.accent) { mutableStateOf(hexOf(ui.accent)) }
    Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Accent colour", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            for (colour in ACCENTS) {
                val on = ui.accent == colour
                Box(
                    Modifier.size(48.dp).clip(CircleShape).selectable(on, role = Role.RadioButton) { ui.accent = colour }
                        .semantics { contentDescription = "Accent #${hexOf(colour)}" },
                    contentAlignment = Alignment.Center,
                ) {
                    Box(Modifier.size(34.dp).border(2.dp, if (on) Dreepy.text else Color.Transparent, CircleShape).padding(5.dp).clip(CircleShape).background(Color(colour)))
                }
            }
        }
        Row(
            Modifier.fillMaxWidth().height(44.dp).clip(RoundedCornerShape(10.dp)).background(Dreepy.bg2).padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text("#", color = Dreepy.textOff)
            BasicTextField(
                typed,
                { text ->
                    // a pasted code may bring its own # or spaces
                    typed = text.filter { it.isDigit() || it.uppercaseChar() in 'A'..'F' }.take(6).uppercase()
                    if (typed.length == 6) ui.accent = 0xFF000000.toInt() or typed.toInt(16)
                },
                Modifier.weight(1f).semantics { contentDescription = "Accent hex code" },
                singleLine = true, textStyle = TextStyle(color = Dreepy.text, fontSize = 15.sp), cursorBrush = SolidColor(Dreepy.lit),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false),
            )
            Box(Modifier.size(22.dp).clip(CircleShape).background(Color(ui.accent)))
        }
    }
}
