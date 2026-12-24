package app.dreepy.player.ui.library

import app.dreepy.player.ui.common.open
import androidx.compose.ui.platform.LocalContext
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.Library
import app.dreepy.player.library.Song
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.MenuItem
import app.dreepy.player.ui.common.Menu
import app.dreepy.player.ui.common.WideBtn
import app.dreepy.player.ui.common.glass
import app.dreepy.player.ui.common.plural
import app.dreepy.player.ui.theme.Dreepy

/** Over a list of songs: play them, shuffle them, pick some. */
@Composable
fun ListActions(env: Env, songs: () -> List<Song>, count: Int) {
    Row(
        Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 2.dp, bottom = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        WideBtn(Modifier.weight(1f), {
            env.act.player.setShuffle(false)
            env.act.play(songs())
        }, Ic.PlayerPlay, "Play", enabled = count > 0)
        WideBtn(Modifier.weight(1f), { env.act.shuffle(songs()) }, Ic.ArrowsShuffle, "Shuffle", label = "Shuffle all", enabled = count > 0)
        WideBtn(
            Modifier.width(48.dp), { env.nav.toggleSelecting() }, Ic.Check, label = "Select", enabled = count > 0,
            tint = if (env.nav.selected != null) Color(0xFF4DA3FF) else null,
        )
    }
}

/** What to do with the picked songs. */
@Composable
fun SelectionBar(env: Env, modifier: Modifier = Modifier) {
    val selected = env.nav.selected ?: return
    val songs = selected.values.flatMap { it() }.distinctBy { it.id }
    fun act(run: () -> Unit) {
        run()
        env.nav.selected = null
    }
    Row(
        modifier.padding(horizontal = 12.dp).fillMaxWidth().height(52.dp).glass(androidx.compose.foundation.shape.RoundedCornerShape(26.dp))
            .padding(horizontal = 6.dp).semantics { contentDescription = "Selection" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconBtn(Ic.X, "Cancel selection", { env.nav.selected = null })
        Text(
            "${plural(songs.size, "track")} selected", Modifier.weight(1f), fontSize = 14.sp, fontWeight = FontWeight.SemiBold,
            maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
        IconBtn(Ic.PlayerPlay, "Play selected", { act { env.act.play(songs) } }, enabled = songs.isNotEmpty())
        IconBtn(Ic.Menu2, "Add selected to queue", { act { env.act.player.addToQueue(songs) } }, enabled = songs.isNotEmpty())
        IconBtn(Ic.PlaylistAdd, "Add selected to playlist", { act { env.nav.addTo = songs.map { it.id } } }, enabled = songs.isNotEmpty())
    }
}

fun sortMenu(env: Env, l: Listing): Menu =
    l.sorts.map { s -> MenuItem(s.label, checked = l.by == s.id) { env.nav.setSort(l.view, s.id, false) } } + listOf(
        null,
        MenuItem("Ascending", checked = !l.desc) { env.nav.setSort(l.view, l.by, false) },
        MenuItem("Descending", checked = l.desc) { env.nav.setSort(l.view, l.by, true) },
    )

fun viewMenu(env: Env, l: Listing): Menu =
    LEVELS.mapIndexed { i, label -> MenuItem(label, checked = (env.nav.zoom[l.view] ?: l.level) == i) { env.nav.setZoom(l.view, i) } }

/** Asks for the media index's permission (both ways go on), then for a folder. */
@Composable
fun rememberFolderPicker(library: Library): () -> Unit {
    val context = LocalContext.current
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri: Uri? -> uri?.let(library::addFolder) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { picker.open(context, null) }
    return {
        val missing = library.mediaPermission()
        if (missing != null) permission.launch(missing) else picker.open(context, null)
    }
}
