package app.dreepy.player.ui.player

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.Song
import app.dreepy.player.library.songsInAlbumOrder
import app.dreepy.player.ui.common.CircBtn
import app.dreepy.player.ui.common.Cover
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Sheet
import app.dreepy.player.ui.theme.Dreepy

private const val MOST = 60

/** "Add songs to queue": the library's search, each result with a + that puts it at the queue's end. */
@Composable
fun AddSongs(env: Env) {
    Sheet(Unit.takeIf { env.nav.adding }, { env.nav.adding = false }, "Add songs to queue") {
        var query by remember { mutableStateOf("") }
        var added by remember { mutableStateOf(emptySet<Long>()) }
        val songs = remember(query, env.data) {
            if (query.isBlank()) songsInAlbumOrder(env.data.albums).take(MOST) else env.data.search(query, MOST).songs
        }
        fun add(s: Song) {
            env.act.player.addToQueue(listOf(s))
            added = added + s.id
        }
        Box(Modifier.fillMaxWidth().padding(horizontal = 4.dp).padding(bottom = 8.dp).height(44.dp).clip(RoundedCornerShape(22.dp)).background(Color(0xFF16161A)).padding(horizontal = 16.dp), contentAlignment = Alignment.CenterStart) {
            if (query.isEmpty()) Text("Search your library", color = Dreepy.textOff, fontSize = 16.sp)
            BasicTextField(
                query, { query = it }, Modifier.fillMaxWidth().semantics { contentDescription = "Search songs to add" }, singleLine = true,
                textStyle = TextStyle(color = Dreepy.text, fontSize = 16.sp), cursorBrush = SolidColor(Dreepy.accent),
            )
        }
        LazyColumn {
            if (songs.isEmpty()) item { Text("No results", Modifier.fillMaxWidth().padding(24.dp), color = Dreepy.text2) }
            items(songs, key = { it.id }) { s ->
                Row(
                    Modifier.fillMaxWidth().height(60.dp).clickable { add(s) }.padding(start = 8.dp, end = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Cover(s, 96, Modifier.size(44.dp))
                    Column(Modifier.weight(1f)) {
                        Text(s.title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(s.artist, fontSize = 13.sp, color = Dreepy.text2, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    CircBtn(if (s.id in added) Ic.Check else Ic.Plus, "Add ${s.title}", { add(s) })
                }
            }
        }
    }
}
