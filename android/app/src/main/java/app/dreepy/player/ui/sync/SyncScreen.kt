// The phone's end of a library sync (web/android/shell/SyncPage.svelte): the server runs while this screen is in front,
// and the computer's page does the rest.
package app.dreepy.player.ui.sync

import app.dreepy.player.ui.common.open
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.AppGraph
import app.dreepy.player.library.Folder
import app.dreepy.player.sync.PhoneApp
import app.dreepy.player.sync.SafTree
import app.dreepy.player.sync.SinglesTree
import app.dreepy.player.sync.statOf
import app.dreepy.player.sync.SyncSession
import app.dreepy.player.sync.SyncState
import app.dreepy.player.ui.theme.Dreepy
import java.security.SecureRandom
import kotlinx.coroutines.launch
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.Role

/** Library settings opens it; the server runs only while it is in front. */
@Composable
fun SyncScreen(graph: AppGraph, onBack: () -> Unit) {
    val context = LocalContext.current
    val all by graph.library.folders.collectAsStateWithLifecycle()
    val songs by graph.library.songs.collectAsStateWithLifecycle()
    // the songs added one by one come last, and only while there are any: they can only be copied from the phone
    val folders = all.filterNot { it.single } + all.filter { f -> f.single && songs.any { it.folderId == f.id } }
    var loaded by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        graph.library.awaitLoaded()
        loaded = true
    }
    var chosen by rememberSaveable { mutableLongStateOf(0L) }
    val folder = folders.firstOrNull { it.id == chosen } ?: folders.firstOrNull()

    val session = remember { SyncSession() }
    val state by session.state.collectAsStateWithLifecycle()
    // bumped to start the server again (with a new code)
    var run by remember { mutableIntStateOf(0) }
    var notice by remember { mutableStateOf<String?>(null) }

    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(folder, loaded, run, lifecycle) {
        // out of sight, the server is off; back again, it starts again
        val watch = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_START && loaded && folder != null) {
                val files = if (folder.single) {
                    val resolver = context.contentResolver
                    SinglesTree({ graph.library.songs.value.filter { it.folderId == folder.id } }, statOf(resolver), resolver::openInputStream)
                } else {
                    val tree = Uri.parse(folder.uri)
                    SafTree(context.contentResolver, tree, mayWrite(context, tree))
                }
                session.start(files, PhoneApp(graph.library, folder.id, deviceId(context), files))
            } else if (event == Lifecycle.Event.ON_STOP) {
                session.stop()
            }
        }
        lifecycle.addObserver(watch)
        onDispose {
            lifecycle.removeObserver(watch)
            session.stop()
        }
    }
    val last by rememberUpdatedState(folder)
    DisposableEffect(Unit) {
        onDispose {
            // a sync that broke off left files the library has not seen
            val f = last
            if (session.unread > 0 && f != null && !f.single) graph.scope.launch { graph.library.rescanFolder(f.id) }
        }
    }

    val view = LocalView.current
    val on = state.address.isNotEmpty()
    DisposableEffect(on) {
        view.keepScreenOn = on
        onDispose { view.keepScreenOn = false }
    }

    // picking a folder only gave reading: writing is asked for when a sync first wants it
    val pick = rememberLauncherForActivityResult(PickToWrite()) { picked ->
        val f = last
        if (picked != null && f != null) {
            if (picked.toString() != f.uri) notice = "That is another folder. Choose the same one."
            else {
                notice = null
                context.contentResolver.takePersistableUriPermission(picked, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                run++
            }
        }
    }

    SyncPage(
        loaded = loaded,
        folders = folders,
        folder = folder,
        state = if (notice != null && state.error == null) state.copy(error = notice) else state,
        onFolder = {
            notice = null
            chosen = it
        },
        onRetry = {
            notice = null
            run++
        },
        onAllow = {
            val tree = Uri.parse(folder!!.uri)
            pick.open(context, DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)))
        },
        onBack = onBack,
    )
}

private class PickToWrite : ActivityResultContracts.OpenDocumentTree() {
    override fun createIntent(context: Context, input: Uri?): Intent = super.createIntent(context, input).addFlags(
        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION,
    )
}

private fun mayWrite(context: Context, tree: Uri) =
    context.contentResolver.persistedUriPermissions.any { it.isWritePermission && it.uri == tree }

/** Which phone this is: the computer remembers its answers per phone and folder. */
private fun deviceId(context: Context): String {
    val prefs = context.getSharedPreferences("sync", Context.MODE_PRIVATE)
    return prefs.getString("device", null) ?: ByteArray(8).also { SecureRandom().nextBytes(it) }
        .joinToString("") { "%02x".format(it.toInt() and 0xff) }
        .also { prefs.edit().putString("device", it).apply() }
}

private fun files(n: Int) = if (n == 1) "1 file" else "$n files"

@Composable
fun SyncPage(
    loaded: Boolean,
    folders: List<Folder>,
    folder: Folder?,
    state: SyncState,
    onFolder: (Long) -> Unit,
    onRetry: () -> Unit,
    onAllow: () -> Unit,
    onBack: () -> Unit,
) {
    Column(Modifier.fillMaxSize().statusBarsPadding().semantics { paneTitle = "Sync with computer" }) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(48.dp).clickable(role = Role.Button, onClick = onBack).semantics { contentDescription = "Back" }, contentAlignment = Alignment.Center) {
                Text("‹", fontSize = 30.sp, color = Dreepy.text2)
            }
            Text("Sync with computer", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        }
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()
                .padding(horizontal = 20.dp).padding(top = 8.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            when {
                !loaded -> Hint("Reading the library…")
                folder == null -> Body("Add a music folder first (it can be empty).")
                else -> {
                    if (folders.size > 1) FolderChoice(folders, folder, onFolder)
                    Body("In Dreepy on your computer: Settings, Dreepy, Sync. Enter this address and code.")
                    state.error?.let {
                        Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, color = Dreepy.error, fontSize = 15.sp, lineHeight = 22.sp)
                        if (state.address.isEmpty()) Button(onRetry) { Text("Try again") }
                    }
                    if (state.address.isNotEmpty()) Connection(folder, state, onAllow)
                    Hint("Keep this screen open. Use the same Wi-Fi, not a guest network.")
                }
            }
        }
    }
}

@Composable
private fun Body(text: String) = Text(text, fontSize = 15.sp, lineHeight = 22.sp, color = Dreepy.text)

@Composable
private fun Hint(text: String) = Text(text, fontSize = 13.sp, lineHeight = 19.sp, color = Dreepy.text2)

@Composable
private fun Modifier.panel() = fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Dreepy.bg1)
    .border(1.dp, Dreepy.border, RoundedCornerShape(12.dp))

@Composable
private fun Connection(folder: Folder, state: SyncState, onAllow: () -> Unit) {
    SelectionContainer {
        Column(Modifier.panel().padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Hint("Address")
            Text(state.address, fontSize = 24.sp, lineHeight = 32.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
            Box(Modifier.padding(top = 16.dp)) { Hint("Code") }
            Text(
                "${state.code.take(3)} ${state.code.drop(3)}",
                fontSize = 44.sp, lineHeight = 56.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 3.5.sp,
            )
        }
    }
    Text(
        state.working.ifEmpty {
            when {
                state.done -> "Done. ${files(state.received)} received."
                state.received > 0 -> "${files(state.received)} received…"
                else -> "Waiting for the computer…"
            }
        },
        Modifier.semantics { liveRegion = LiveRegionMode.Polite }, fontSize = 15.sp, color = Dreepy.text,
    )
    if (folder.single) {
        Column(Modifier.panel().padding(16.dp)) {
            Body("Songs added one by one can only be copied from the phone.")
        }
    } else if (!state.writable) {
        Column(Modifier.panel().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Body("The computer can’t copy to “${folder.name}” yet.")
            Button(onAllow) { Text("Allow changes") }
            Hint("Choose the same folder again.")
        }
    }
}

@Composable
private fun FolderChoice(folders: List<Folder>, folder: Folder, onFolder: (Long) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("Folder", fontSize = 15.sp, color = Dreepy.text2)
        Box {
            TextButton({ open = true }) { Text("${folder.name} ▾") }
            DropdownMenu(open, { open = false }) {
                for (f in folders) DropdownMenuItem({ Text(f.name) }, {
                    open = false
                    onFolder(f.id)
                })
            }
        }
    }
}
