package app.dreepy.player.ui.sound

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.AppGraph

private const val PREAMP_MIN_DB = -30.0
private const val PREAMP_MAX_DB = 6.0

/** Settings, Loudness: the phone's volume, why it is this loud, the headphones, the limit and preamp, and the markers. */
@Composable
fun LoudnessPage(graph: AppGraph) {
    val now = rememberNow(graph)
    val s = now.s
    VolumeWarning(graph, now)
    Card { ProfileRow(graph, now) }
    SectionTitle("Phone")
    PhoneCard(graph)
    SectionTitle("Why this loud")
    Card { Block { LoudWhy(graph, now) } }
    SectionTitle("Headphones")
    GearCard(graph, now)
    SectionTitle("Limit and preamp")
    Card {
        NumberRow(
            "Volume limit", s.volumeWarnPercent, 1.0..100.0, 1.0, { v -> graph.sound.update { it.copy(volumeWarnPercent = v) } },
            if (s.volumeWarnPercent >= 100) "100%: no limit" else "Louder than this, the sound is cut", 0, "%",
        )
        Divider()
        NumberRow(
            "Preamp", s.preampDb, PREAMP_MIN_DB..PREAMP_MAX_DB, 0.5,
            { v -> graph.sound.update { foldCap(it, graph.sound.live.value).copy(preampDb = v) } }, "Turns all sound up or down", 1, "dB",
        )
    }
    SectionTitle("Volume markers", "Quiet, normal and loud, as you hear them.")
    MarkersCard(graph, now)
}

@Composable
private fun PhoneCard(graph: AppGraph) {
    val follow by graph.sound.followPhone.collectAsStateWithLifecycle()
    val volume by graph.sound.volume.collectAsStateWithLifecycle()
    val usb by graph.usb.level.collectAsStateWithLifecycle()
    val state = when {
        usb.active -> "Not used while the sound goes to the USB DAC"
        !follow -> "Off. The boost follows Dreepy's own slider"
        volume.available -> "Now ${Math.round(volume.scalar * 100)}%${if (volume.muted) ", muted" else ""}"
        else -> "It cannot be read now"
    }
    Card { SwitchRow("Follow the phone volume", follow, graph.sound::setFollowPhone, state) }
}
