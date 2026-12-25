// The phone's side of the lasting link with a computer: switch, pairing, the paired computers. Shown on the Sync page.
package app.dreepy.player.ui.sync

import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.link.LinkHost
import app.dreepy.player.library.Folder
import app.dreepy.player.link.LinkState
import app.dreepy.player.ui.common.Button
import app.dreepy.player.ui.common.open
import app.dreepy.player.ui.theme.Dreepy

@Composable
fun LinkPanel(link: LinkHost, folders: List<Folder> = emptyList()) {
    val state by link.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    // the folder chosen for new songs, while the permission to write into it is asked for
    var wanted by rememberSaveable { mutableStateOf<Pair<Long, String>?>(null) }
    var refused by rememberSaveable { mutableStateOf<String?>(null) }
    val pick = rememberLauncherForActivityResult(PickToWrite()) { picked ->
        val (id, uri) = wanted ?: return@rememberLauncherForActivityResult
        wanted = null
        if (picked == null) return@rememberLauncherForActivityResult
        if (picked.toString() != uri) refused = "That is another folder. Choose the same one."
        else {
            refused = null
            context.contentResolver.takePersistableUriPermission(picked, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            link.setReceiveFolder(id)
        }
    }
    LinkPanel(
        state, link::setEnabled, link::openPairing, link::closePairing, link::answer, link::unpair, link::playOnComputer,
        folders = folders.filterNot { it.single },
        onReceive = { folder ->
            refused = null
            val tree = folder?.let { Uri.parse(it.uri) }
            when {
                folder == null -> link.setReceiveFolder(0)
                mayWrite(context, tree!!) -> link.setReceiveFolder(folder.id)
                else -> {
                    wanted = folder.id to folder.uri
                    pick.open(context, DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)))
                }
            }
        },
        receiveNote = refused,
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
    folders: List<Folder> = emptyList(),
    onReceive: (Folder?) -> Unit = {},
    receiveNote: String? = null,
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
        if (state.computers.isNotEmpty() && folders.isNotEmpty()) {
            val into = folders.firstOrNull { it.id == state.receiveFolder }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Get new songs from the computer", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                Switch(
                    into != null, { on -> onReceive(if (on) folders.first() else null) },
                    Modifier.semantics { contentDescription = "Get new songs from the computer" },
                )
            }
            if (into != null && folders.size > 1) {
                for (f in folders) {
                    Row(
                        Modifier.fillMaxWidth().selectable(f.id == into.id, role = Role.RadioButton) { onReceive(f) },
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        RadioButton(f.id == into.id, null)
                        Text(f.name, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            Text(
                if (into != null) "Songs you wished for arrive in “${into.name}” once the computer has them. Nothing there is replaced."
                else "Songs you wished for, sent by themselves once the computer has them.",
                style = MaterialTheme.typography.bodySmall, color = Dreepy.text2,
            )
            receiveNote?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Dreepy.text2) }
        }
        state.message?.let {
            Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodySmall, color = Dreepy.text2)
        }
        Text(
            "Only on your own Wi-Fi. A paired computer can read your library and wishlist, start songs and change the sound settings.",
            style = MaterialTheme.typography.bodySmall, color = Dreepy.text2,
        )
    }
}
