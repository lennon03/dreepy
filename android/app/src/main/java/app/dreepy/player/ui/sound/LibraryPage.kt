package app.dreepy.player.ui.sound

import app.dreepy.player.ui.common.open
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.text.selection.SelectionContainer
import app.dreepy.player.ui.common.Button
import app.dreepy.player.ui.common.SoftButton
import androidx.compose.material3.Text
import app.dreepy.player.ui.common.TextButton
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
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.AppGraph
import app.dreepy.player.ui.theme.Dreepy
import app.dreepy.player.ui.common.plural
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode

/** What the song picker offers. Some providers call the less usual formats by no audio type. */
private val SONG_TYPES = arrayOf("audio/*", "application/ogg", "application/octet-stream", "video/mp4", "video/webm", "video/x-matroska")

/** Library settings: the folders, scanning, what the last scan did, sync and lyrics. */
@Composable
fun LibraryPage(graph: AppGraph, onSync: () -> Unit) {
    val context = LocalContext.current
    val folders by graph.library.folders.collectAsStateWithLifecycle()
    val songs by graph.library.songs.collectAsStateWithLifecycle()
    val scan by graph.library.scan.collectAsStateWithLifecycle()
    val report by graph.library.scanReport.collectAsStateWithLifecycle()
    val confirm = LocalConfirm.current
    var missing by remember { mutableStateOf(graph.library.mediaPermission()) }
    var then by remember { mutableStateOf<String?>(null) } // what the permission was asked for
    var shown by remember { mutableStateOf(false) }
    var copied by remember { mutableStateOf(false) }
    val tree = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri -> uri?.let(graph.library::addFolder) }
    // needs no permission: the picker grants each file
    val files = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris -> graph.library.addSongs(uris) }
    // asked before adding and scanning; both go on without it
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        missing = graph.library.mediaPermission()
        if (then == "add") tree.open(context, null) else if (missing == null || then == "scan") graph.library.rescan()
    }
    fun after(what: String) {
        then = what
        val permission = graph.library.mediaPermission()
        if (permission != null) ask.launch(permission) else if (what == "add") tree.open(context, null) else graph.library.rescan()
    }
    SectionTitle("Folders") {
        SoftButton(onClick = { files.open(context, SONG_TYPES) }, Modifier.padding(end = 8.dp)) { Text("Add songs") }
        Button(onClick = { after("add") }) { Text("Add folders") }
    }
    Card {
        if (folders.isEmpty()) SetRow("No folders yet")
        folders.forEach { f ->
            SetRow(f.name, sub = if (f.single) plural(songs.count { it.folderId == f.id }, "song") else null) {
                TextButton(onClick = {
                    val what = if (f.single) "the songs added one by one" else "“${f.name}”"
                    confirm(Confirm("Remove ${if (f.single) "songs" else "folder"}", "Remove $what? Your files are not deleted.", "Remove") { graph.library.removeFolder(f.id) })
                }) { Text("Remove") }
            }
        }
    }
    Card(Modifier.padding(top = 12.dp)) {
        SetRow(
            "Scan again",
            sub = when {
                scan.running -> "Scanning… ${scan.done} / ${if (scan.total > 0) scan.total.toString() else "?"}"
                scan.error != null -> scan.error
                else -> plural(songs.size, "song")
            },
        ) { SoftButton(enabled = !scan.running && folders.isNotEmpty(), onClick = { after("scan") }) { Text("Rescan") } }
        Divider()
        MeasureRows(graph, songs.size, scan.running)
        val permission = missing
        if (permission != null) {
            Divider()
            SetRow("Music permission", sub = "Finds new songs faster") {
                SoftButton(onClick = { then = "allow"; ask.launch(permission) }) { Text("Allow") }
            }
        }
    }
    SectionTitle("Scan report") {
        SoftButton(enabled = report.isNotEmpty(), onClick = {
            context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Dreepy scan report", report.joinToString("\n")))
            copied = true
        }) { Text(if (copied) "Copied" else "Copy", Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
    }
    Card {
        if (report.isEmpty()) SetRow("No scan yet")
        else {
            FoldRow("Last scan", shown) { shown = !shown }
            if (shown) SelectionContainer {
                Text(report.joinToString("\n"), Modifier.padding(horizontal = 16.dp, vertical = 8.dp), style = Hint.copy(fontFamily = FontFamily.Monospace))
            }
        }
    }
    TagSection(graph)
    SectionTitle("Sync")
    Card {
        SetRow("Sync with a computer", sub = "Over Wi-Fi") { SoftButton(onClick = onSync) { Text("Sync") } }
    }
    SectionTitle("Lyrics")
    val ui = UiPrefs.of(context)
    Card { SwitchRow("Look up missing lyrics online", ui.lyricsWeb, { ui.lyricsWeb = it }, "Sends the title, artist, album and length to lrclib.net") }
}

/** Writing the measured loudness into the files: off unless switched on here. */
@Composable
private fun TagSection(graph: AppGraph) {
    val t by graph.tags.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var asked by remember { mutableStateOf<String?>(null) } // the folder the picker was opened for
    var wrong by remember { mutableStateOf(false) }
    // the picker is the only way to the right to write; it has to be the same folder
    val allow = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        wrong = uri.toString() != asked
        if (!wrong) {
            context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            graph.tags.retry()
        }
    }
    SectionTitle("ReplayGain")
    Card {
        SwitchRow("Write ReplayGain into files", t.enabled, graph.tags::setEnabled, "Changes your music files: adds the measured loudness to their tags")
        if (t.enabled && (t.working || t.written > 0)) {
            Divider()
            SetRow(if (t.working) "Writing…" else "Done", sub = "${plural(t.written, "file")} written")
        }
        if (t.enabled) t.locked.forEach { folder ->
            Divider()
            SetRow(folder.name, sub = if (wrong && asked == folder.uri) "Pick this same folder" else "Dreepy may only read it") {
                SoftButton(onClick = {
                    asked = folder.uri
                    val tree = Uri.parse(folder.uri)
                    allow.open(context, DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)))
                }) { Text("Allow") }
            }
        }
        if (t.enabled && t.left.isNotEmpty()) SelectionContainer {
            Text(
                "Not written:\n" + t.left.takeLast(20).joinToString("\n") { "• $it" },
                Modifier.padding(horizontal = 16.dp, vertical = 8.dp), style = Hint,
            )
        }
    }
}

/** "Measure all songs": songs are otherwise measured when they are played or queued. */
@Composable
private fun MeasureRows(graph: AppGraph, songs: Int, scanning: Boolean) {
    val m by graph.player.measureStatus.collectAsStateWithLifecycle()
    val context = LocalContext.current
    // the run does not wait for the answer: without the permission it only has no notification
    val notify = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    SetRow(
        "Loudness of every song",
        sub = when {
            m.running -> "Measuring… ${minOf(m.done + 1, m.total)} / ${m.total}" + (m.part?.let { ", ${Math.round(it * 100)}%" } ?: "")
            m.missing > 0 -> "${plural(m.missing, "song")} not measured"
            songs > 0 -> "All measured"
            else -> "No songs yet"
        },
    ) {
        if (m.running) SoftButton(onClick = { graph.player.stopMeasuring() }) { Text("Stop") }
        else SoftButton(enabled = m.missing > 0 && !scanning, onClick = {
            graph.player.measureAll()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) notify.launch(Manifest.permission.POST_NOTIFICATIONS)
        }) { Text("Measure") }
    }
    if (m.failed.isNotEmpty()) SelectionContainer {
        Text(
            "${plural(m.failed.size, "file")} could not be measured:\n" + m.failed.take(20).joinToString("\n") { "• $it" },
            Modifier.padding(horizontal = 16.dp, vertical = 8.dp), style = Hint,
        )
    }
}
