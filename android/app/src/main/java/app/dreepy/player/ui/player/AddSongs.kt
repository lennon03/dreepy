package app.dreepy.player.ui.player

import app.dreepy.player.ui.common.IconBtn
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.Animatable
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.EaseOut
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.LocalMotion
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
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role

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
            env.nav.queued()
            added = added + s.id
        }
        Box(Modifier.fillMaxWidth().padding(horizontal = 4.dp).padding(bottom = 8.dp).heightIn(min = 46.dp).clip(RoundedCornerShape(23.dp)).background(Dreepy.bg3).padding(horizontal = 16.dp), contentAlignment = Alignment.CenterStart) {
            if (query.isEmpty()) Text("Search your library…", color = Dreepy.textOff, fontSize = 16.sp)
            BasicTextField(
                query, { query = it }, Modifier.fillMaxWidth().semantics { contentDescription = "Search songs to add" }, singleLine = true,
                textStyle = TextStyle(color = Dreepy.text, fontSize = 16.sp), cursorBrush = SolidColor(Dreepy.lit),
            )
        }
        LazyColumn {
            if (songs.isEmpty()) item { Text("No results", Modifier.fillMaxWidth().padding(24.dp).semantics { liveRegion = LiveRegionMode.Polite }, color = Dreepy.text2) }
            items(songs, key = { it.id }) { s ->
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 60.dp).clickable(role = Role.Button) { add(s) }.padding(start = 8.dp, end = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Cover(s, 96, Modifier.size(44.dp))
                    Column(Modifier.weight(1f)) {
                        Text(s.title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(s.artist, fontSize = 13.sp, color = Dreepy.text2, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    val done = s.id in added
                    if (LocalMotion.current[Anim.ADDED]) IconBtn(Ic.Plus, "Add ${s.title}", { add(s) }) { PlusCheck(done) }
                    else IconBtn(if (done) Ic.Check else Ic.Plus, "Add ${s.title}", { add(s) })
                }
            }
        }
    }
}

/** The plus turns a quarter and is a check. */
@Composable
private fun PlusCheck(done: Boolean) {
    val t = remember { Animatable(if (done) 1f else 0f) }
    val length = ms(180)
    LaunchedEffect(done) { t.animateTo(if (done) 1f else 0f, tween(length, easing = EaseOut)) }
    Box(Modifier.size(21.dp)) {
        Icon(Ic.Plus, Modifier.graphicsLayer { rotationZ = 90f * t.value; alpha = 1f - t.value }, 21.dp)
        Icon(Ic.Check, Modifier.graphicsLayer { rotationZ = 90f * (t.value - 1f); alpha = t.value }, 21.dp)
    }
}
