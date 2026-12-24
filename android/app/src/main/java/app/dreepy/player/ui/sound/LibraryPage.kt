package app.dreepy.player.ui.sound

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.AppGraph
import app.dreepy.player.ui.theme.Dreepy

private val MEDIA_PERMISSION =
    if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE

fun plural(n: Int, one: String) = "$n ${if (n == 1) one else "${one}s"}"

/** Library settings: the folders, scanning, what the last scan did, sync and lyrics. */
@Composable
fun LibraryPage(graph: AppGraph, onSync: () -> Unit) {
    val context = LocalContext.current
    val folders by graph.library.folders.collectAsStateWithLifecycle()
    val songs by graph.library.songs.collectAsStateWithLifecycle()
    val scan by graph.library.scan.collectAsStateWithLifecycle()
    val report by graph.library.scanReport.collectAsStateWithLifecycle()
    val confirm = LocalConfirm.current
    fun granted() = ContextCompat.checkSelfPermission(context, MEDIA_PERMISSION) == PackageManager.PERMISSION_GRANTED
    var allowed by remember { mutableStateOf(granted()) }
    var shown by remember { mutableStateOf(false) }
    var copied by remember { mutableStateOf(false) }
    val tree = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri -> uri?.let(graph.library::addFolder) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        allowed = ok
        if (ok) graph.library.rescan()
    }
    SectionTitle("Folders", "Your files stay on this device.") {
        Button(onClick = { tree.launch(null) }) { Text("Add folders") }
    }
    Card {
        if (folders.isEmpty()) SetRow("No folders yet")
        folders.forEach { f ->
            SetRow(f.name) {
                TextButton(onClick = {
                    confirm(Confirm("Remove folder", "Remove ${f.name} from the library? Your files are not deleted.", "Remove") { graph.library.removeFolder(f.id) })
                }) { Text("Remove") }
            }
        }
    }
    Card(Modifier.padding(top = 12.dp)) {
        SetRow(
            "Scan again",
            sub = when {
                scan.running -> "Scanning ${scan.done} / ${if (scan.total > 0) scan.total.toString() else "?"}"
                scan.error != null -> scan.error
                else -> "${plural(songs.size, "track")} in the library."
            },
        ) { OutlinedButton(enabled = !scan.running && folders.isNotEmpty(), onClick = { graph.library.rescan() }) { Text("Rescan") } }
        if (!allowed) {
            Divider()
            SetRow("Music permission", sub = "Lets Dreepy list new songs at once from Android's media index") {
                OutlinedButton(onClick = { ask.launch(MEDIA_PERMISSION) }) { Text("Allow") }
            }
        }
    }
    SectionTitle("Scan report") {
        OutlinedButton(enabled = report.isNotEmpty(), onClick = {
            context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Dreepy scan report", report.joinToString("\n")))
            copied = true
        }) { Text(if (copied) "Copied" else "Copy") }
    }
    Card {
        if (report.isEmpty()) SetRow("No scan yet")
        else {
            SetRow("${if (shown) "Hide" else "Show"} the last scan", onClick = { shown = !shown })
            if (shown) SelectionContainer {
                Text(report.joinToString("\n"), Modifier.padding(horizontal = 16.dp, vertical = 8.dp), style = Hint.copy(fontFamily = FontFamily.Monospace))
            }
        }
    }
    SectionTitle("Sync")
    Card {
        SetRow("Sync with a computer", sub = "Songs, playlists and likes over your Wi-Fi") { OutlinedButton(onClick = onSync) { Text("Open") } }
    }
    SectionTitle("Lyrics")
    val ui = UiPrefs.of(context)
    Card { SwitchRow("Look up missing lyrics online", ui.lyricsWeb, { ui.lyricsWeb = it }, "Sends the title, artist, album and length to lrclib.net") }
}
