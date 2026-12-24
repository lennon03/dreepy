package app.dreepy.player.ui.sound

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.animationsRemoved

/** Every animation of the main screens, each with its own switch, and the tint behind them. */
@Composable
fun AnimationsPage() {
    val context = LocalContext.current
    val ui = UiPrefs.of(context)
    if (animationsRemoved(context)) Text("Off: your phone has animations removed.", Modifier.padding(4.dp), style = Hint)
    Card {
        SwitchRow("Grid to Now Playing", ui.animFlight, { ui.animFlight = it })
        Divider()
        SwitchRow(
            "Close into the song's tile", ui.animIntoTile, { ui.animIntoTile = it },
            "Hides the mini player while the tile shows",
        )
        Divider()
        SwitchRow("Mini player slides", ui.animMiniSlide, { ui.animMiniSlide = it })
        Divider()
        SwitchRow("Zoom between list sizes", ui.animZoom, { ui.animZoom = it })
    }
    Card(Modifier.padding(top = 12.dp)) {
        Anim.entries.forEachIndexed { i, a ->
            if (i > 0) Divider()
            SwitchRow(a.label, ui.on(a), { ui.set(a, it) }, a.note)
        }
    }
    Card(Modifier.padding(top = 12.dp)) {
        SwitchRow("Background in the album’s colour", ui.tint, { ui.tint = it })
    }
}
