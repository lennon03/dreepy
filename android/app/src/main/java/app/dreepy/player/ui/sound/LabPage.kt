package app.dreepy.player.ui.sound

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.dreepy.core.LabMode
import app.dreepy.core.LabSmoothing
import app.dreepy.core.LabTopology
import app.dreepy.core.LoudnessLab
import app.dreepy.player.AppGraph

/** The lab's values before the user changes them (the core's default). */
private val DEFAULT_LAB = LoudnessLab(LabMode.OFF, 0.85, 3.5, LabSmoothing.ZERO_PHASE, 1.5, LabTopology.MUSICAL3_BAND, true, 0.35)

/** Experimental: adaptive ISO 226 loudness. Off by default. */
@Composable
fun LabPage(graph: AppGraph) {
    val now = rememberNow(graph)
    val lab = now.s.loudnessLab ?: DEFAULT_LAB
    fun set(change: LoudnessLab.() -> LoudnessLab) = graph.sound.update { it.copy(loudnessLab = (it.loudnessLab ?: DEFAULT_LAB).change()) }
    Text("Experimental.", Modifier.padding(4.dp), style = Hint)
    Card {
        val about = mapOf(
            LabMode.OFF to "Songs play at an even loudness (LUFS)",
            LabMode.ISO_STATIC to "Loudness by ISO 226 instead of LUFS",
            LabMode.DYNAMIC to "Also evens out quiet and loud parts",
            LabMode.HYBRID to "Dynamic, with an ISO 226 EQ in place of the volume boost",
        )
        SetRow("Mode", sub = about[lab.mode])
        Segments(
            listOf(LabMode.OFF to "Off", LabMode.ISO_STATIC to "ISO static", LabMode.DYNAMIC to "Dynamic", LabMode.HYBRID to "Hybrid"), lab.mode,
            { m -> set { copy(mode = m) } }, Modifier.padding(horizontal = 12.dp).padding(bottom = 12.dp),
        )
        val hybrid = lab.mode == LabMode.HYBRID
        if (lab.mode == LabMode.DYNAMIC || hybrid) {
            Divider()
            NumberRow("Max swing (dB)", lab.maxSwingDb, 0.0..12.0, 0.5, { v -> set { copy(maxSwingDb = v) } })
            NumberRow("Lookahead (s)", lab.lookaheadSec, 0.2..5.0, 0.1, { v -> set { copy(lookaheadSec = v) } })
        }
        if (hybrid) {
            Divider()
            NumberRow("EQ strength", lab.strength, 0.0..1.25, 0.05, { v -> set { copy(strength = v) } }, "1 is the full ISO 226 difference")
            SetRow("EQ shape")
            Segments(
                listOf(LabTopology.MUSICAL3_BAND to "3 bands", LabTopology.ISO_FITTED6_BAND to "6 bands"), lab.eqTopology,
                { t -> set { copy(eqTopology = t) } }, Modifier.padding(horizontal = 12.dp).padding(bottom = 12.dp),
            )
            SwitchRow("Less bass boost in bass-heavy parts", lab.spectralTilt, { v -> set { copy(spectralTilt = v) } })
            if (lab.spectralTilt) NumberRow("Bass boost left there", lab.minBassScale, 0.0..1.0, 0.05, { v -> set { copy(minBassScale = v) } }, "0 is none, 1 is all of it")
        }
    }
}
