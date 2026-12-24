package app.dreepy.player.ui.sound

import androidx.compose.runtime.remember
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.compose.ui.platform.LocalContext
import app.dreepy.player.ui.common.isUnrestricted
import app.dreepy.player.ui.common.askUnrestricted
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.dreepy.core.flatAtDb
import app.dreepy.player.AppGraph
import app.dreepy.player.BuildConfig
import app.dreepy.player.ui.usb.UsbSettings
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.clearAndSetSemantics
import app.dreepy.player.ui.theme.Dreepy

/** Advanced: the USB DAC output first, then the pages fewer people want, and Live math. */
@Composable
fun AdvancedPage(graph: AppGraph, go: (Page) -> Unit) {
    UsbSettings(graph)
    BackgroundCard()
    Card(Modifier.padding(top = 12.dp)) {
        NavRow("Volume boost") { go(Page.BOOST) }
        Divider()
        NavRow("About") { go(Page.ABOUT) }
    }
    var math by rememberSaveable { mutableStateOf(false) }
    Card(Modifier.padding(top = 12.dp)) {
        SetRow("Live math", Modifier.semantics { stateDescription = if (math) "Shown" else "Hidden" }, onClick = { math = !math }) {
            Text(if (math) "▾" else "▸", Modifier.clearAndSetSemantics {}, color = Dreepy.textOff)
        }
        if (math) Block { LiveMath(rememberNow(graph)) }
    }
}

@Composable
private fun LiveMath(now: Now) {
    val live = now.live
    val flat = flatAtDb(now.s)
    for (r in live.rows) Line(r.label, "${sgn(r.db, 2)}\u00a0dB")
    Line("Level at the ear", "${fixed(live.levelDb, 2)}\u00a0dB", bold = true)
    Line("d = flat at (${fixed(flat, 1)}) - level, at least 0", "${fixed(live.belowFlatDb, 2)}\u00a0dB")
    Divider()
    Text("Group: u, u^p (curve), boost of the largest filter", style = Hint)
    for (g in live.groups) Line(
        "${g.name} (${g.curve.name.lowercase()}${if (g.curve == app.dreepy.core.CurveKind.POWER) " ${fixed(g.power, 2)}" else ""})",
        "${fixed(g.u, 3)}, ${fixed(g.shaped, 3)}, ${sgn(g.boostDb, 2)}\u00a0dB",
    )
    Divider()
    Line("Peak boost of all filters", "${fixed(live.peakBoostDb, 2)}\u00a0dB")
    Line("ReplayGain, preamp and player volume", "${sgn(live.replayGainDb + live.playerVolumeDb, 2)}\u00a0dB")
    Line("Clip cut${if (live.capCutDb < 0) " (after the volume cap)" else ""}", "${sgn(live.clipCutDb, 2)}\u00a0dB")
    Line("Final level (level + clip cut)", "${fixed(live.finalLevelDb, 2)}\u00a0dB", bold = true)
}

@Composable
private fun Line(label: String, value: String, bold: Boolean = false) {
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}) {
        Text(label, Modifier.weight(1f), style = Hint)
        Text(value, style = MaterialTheme.typography.bodySmall, fontWeight = if (bold) FontWeight.SemiBold else FontWeight.Normal, textAlign = TextAlign.End)
    }
}

@Composable
fun AboutPage() {
    Card {
        SetRow("Dreepy", sub = "Version ${BuildConfig.VERSION_NAME}")
    }
}

/** Phones stop apps in the background to save power; this asks Android to leave Dreepy's playback alone. */
@Composable
private fun BackgroundCard() {
    val context = LocalContext.current
    var allowed by remember { mutableStateOf(isUnrestricted(context)) }
    LifecycleResumeEffect(Unit) {
        allowed = isUnrestricted(context) // back from Android's question
        onPauseOrDispose {}
    }
    Card(Modifier.padding(top = 12.dp)) {
        NavRow("Unrestricted background use", if (allowed) "Allowed" else "Allow") { if (!allowed) askUnrestricted(context) }
    }
}
