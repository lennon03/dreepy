// The phone's side of the lasting link with a computer: switch, pairing, the paired computers. Shown on the Sync page.
package app.dreepy.player.ui.sync

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.link.LinkHost
import app.dreepy.player.link.LinkState
import app.dreepy.player.ui.common.Button
import app.dreepy.player.ui.theme.Dreepy

@Composable
fun LinkPanel(link: LinkHost) {
    val state by link.state.collectAsStateWithLifecycle()
    LinkPanel(
        state, link::setEnabled, link::openPairing, link::closePairing, link::answer, link::unpair, link::playOnComputer,
    )
}

@Composable
fun LinkPanel(
    state: LinkState,
    onEnabled: (Boolean) -> Unit,
    onPair: () -> Unit,
    onCancel: () -> Unit,
    onAnswer: (Boolean) -> Unit,
    onUnpair: (String) -> Unit,
    onPlay: (String) -> Unit,
) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Dreepy.bg1)
            .border(1.dp, Dreepy.border, RoundedCornerShape(16.dp)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Stay connected to a computer", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            Switch(state.enabled, onEnabled, Modifier.semantics { contentDescription = "Stay connected to a computer" })
        }
        if (!state.enabled) return@Column
        for (c in state.computers) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(c.name, style = MaterialTheme.typography.bodyMedium)
                Text(
                    if (c.connected) "Connected" else "Not reachable now",
                    style = MaterialTheme.typography.bodySmall, color = if (c.connected) Dreepy.good else Dreepy.text2,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (c.connected) Button({ onPlay(c.id) }) { Text("Play on computer") }
                    Button({ onUnpair(c.id) }) { Text("Unpair") }
                }
            }
        }
        val request = state.request
        when {
            request != null -> {
                Text("“${request.name}” wants to pair. Does the computer show this number?", style = MaterialTheme.typography.bodyMedium)
                val number = "%06d".format(request.number)
                Text(
                    "${number.take(3)} ${number.drop(3)}",
                    fontSize = 40.sp, lineHeight = 52.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 2.sp,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button({ onAnswer(true) }) { Text("Yes, pair") }
                    Button({ onAnswer(false) }) { Text("No") }
                }
            }
            state.pairing -> {
                Text("In Dreepy on the computer: Settings, Dreepy, Phone, Pair. Enter this address.", style = MaterialTheme.typography.bodyMedium)
                Text(state.address, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
                Button(onCancel) { Text("Cancel") }
            }
            else -> Button(onPair) { Text(if (state.computers.isEmpty()) "Pair a computer" else "Pair another") }
        }
        state.message?.let {
            Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodySmall, color = Dreepy.text2)
        }
        Text(
            "Only on your own Wi-Fi. A paired computer can read your library, start songs and change the sound settings.",
            style = MaterialTheme.typography.bodySmall, color = Dreepy.text2,
        )
    }
}
