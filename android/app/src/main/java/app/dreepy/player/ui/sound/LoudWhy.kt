package app.dreepy.player.ui.sound

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.core.LevelInput
import app.dreepy.core.computeLevel
import app.dreepy.core.loudPath
import app.dreepy.core.unreadSystemDb
import app.dreepy.player.AppGraph
import app.dreepy.player.ui.theme.Dreepy
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import androidx.compose.ui.semantics.semantics

private const val LO = -30.0
private const val HI = 20.0
private fun part(v: Double) = ((v.coerceIn(LO, HI) - LO) / (HI - LO)).toFloat()
private fun text(x: Double) = if (abs(x) < 0.05) "0\u00a0dB" else "${if (x > 0) "+" else "−"}${fixed(abs(x), 1)}\u00a0dB"

private val NAMES = mapOf(
    "song" to "The song", "even" to "Evened out", "loud" to "Preamp", "system" to "Phone volume",
    "volume" to "Volume", "limit" to "Volume limit", "ceiling" to "Song’s limit",
)

/** "Why this loud": each step from the song to the ear, against the level where the boost ends ("No boost"). */
@Composable
fun LoudWhy(graph: AppGraph, now: Now) {
    val volume by graph.sound.volume.collectAsStateWithLifecycle()
    val follow by graph.sound.followPhone.collectAsStateWithLifecycle()
    val usb by graph.usb.level.collectAsStateWithLifecycle()
    val player by graph.player.state.collectAsStateWithLifecycle()
    val s = now.s
    val dacDb = usb.dacDb
    val systemDb = dacDb ?: if (follow && volume.available && !usb.active) volume.db else null
    val song = player.testing || player.current != null
    // where no song plays: one as loud as the reference
    val r = if (song) now.live else computeLevel(
        LevelInput(s.slim(), systemDb ?: unreadSystemDb(s), TYPICAL, SR, silent = now.live.silent, peakDb = -60.0, dacDb = dacDb),
    )
    val muted = s.playerVolumeDb <= PLAYER_MIN_DB || (systemDb != null && volume.muted)
    val none = when {
        muted -> "Muted."
        r.silent -> "Silent: the phone volume is over your limit."
        !song -> "Play a song."
        else -> ""
    }
    if (none.isNotEmpty()) {
        Text(none, style = Hint)
        return
    }
    val path = loudPath(s, r, systemDb)
    Column {
        Row {
            Text("", Modifier.width(92.dp))
            Text("No boost", Modifier.weight(1f), style = Hint, textAlign = TextAlign.Center)
            Text("", Modifier.width(62.dp))
        }
        for (step in path.steps) Line(
            if (step.id == "system" && dacDb != null) "DAC volume" else NAMES[step.id] ?: step.id,
            text(step.db), step.from, step.to, bar = step.id != "song",
        )
        Line("You hear", text(path.heard), path.heard, path.heard, bar = false, end = true)
        if (!player.testing && player.current?.let { it.trackGainDb == null } == true) Text("Song not measured yet.", style = Hint)
        if (app.dreepy.core.activeLoudnessLab(s) != null) Text("Loudness lab also applies.", style = Hint)
    }
}

@Composable
private fun Line(name: String, value: String, from: Double, to: Double, bar: Boolean, end: Boolean = false) {
    val color = if (end) Dreepy.text else Dreepy.text2
    val weight = if (end) FontWeight.Medium else FontWeight.Normal
    Row(Modifier.fillMaxWidth().height(26.dp).semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically) {
        Text(name, Modifier.width(92.dp), style = MaterialTheme.typography.bodySmall, color = color, fontWeight = weight)
        val faint = Dreepy.textOff
        Canvas(Modifier.weight(1f).height(26.dp)) {
            val mid = size.height / 2
            val zero = part(0.0) * size.width
            drawLine(faint, Offset(zero, 0f), Offset(zero, size.height), 1.dp.toPx())
            if (bar) {
                val a = part(min(from, to)) * size.width
                val w = max(0f, abs(part(to) - part(from)) * size.width)
                drawRect(faint, Offset(a, mid - 1.dp.toPx()), Size(w, 2.dp.toPx()))
            }
            drawCircle(color, (if (end) 4.5 else 3.5).dp.toPx(), Offset(part(to) * size.width, mid))
        }
        Text(value, Modifier.width(62.dp), style = MaterialTheme.typography.bodySmall, color = color, fontWeight = weight, textAlign = TextAlign.End)
    }
}
