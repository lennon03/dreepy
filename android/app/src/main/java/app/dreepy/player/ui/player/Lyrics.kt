package app.dreepy.player.ui.player

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.Library
import app.dreepy.player.library.Lyrics
import app.dreepy.player.library.Song
import app.dreepy.player.library.lineAt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.collect

/** The lyrics of the song that plays. With times, the line at hand is lit and kept in the middle; a tap plays from it. */
@Composable
fun LyricsPanel(library: Library?, song: Song, web: Boolean, playing: Boolean, timeSec: () -> Double, onSeek: (Double) -> Unit) {
    var lyrics by remember(song.id) { mutableStateOf<Lyrics?>(null) }
    var busy by remember(song.id) { mutableStateOf(true) }
    var error by remember(song.id) { mutableStateOf("") }
    // a file that could not be read before playing is looked at again then
    val again = lyrics == null && playing
    LaunchedEffect(song.id, web, again) {
        if (library == null || lyrics != null) return@LaunchedEffect
        busy = true
        error = ""
        try {
            lyrics = library.lyrics(song, web)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = e.message ?: "Lyrics could not be fetched."
        }
        busy = false
    }
    val found = lyrics
    if (found == null) {
        Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
            Text(
                if (error.isNotEmpty()) error else if (busy) "Looking for lyrics…" else "No lyrics for this song.",
                color = Color.White.copy(alpha = .66f), fontSize = 15.sp, textAlign = TextAlign.Center,
            )
        }
        return
    }
    val at = if (found.synced) lineAt(found.lines, timeSec() + .15) else -1
    val list = rememberLazyListState()
    var touched by remember { mutableLongStateOf(0L) }
    val density = LocalDensity.current
    LaunchedEffect(list) {
        list.interactionSource.interactions.collect { touched = System.currentTimeMillis() }
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val middle = with(density) { (maxHeight / 2 - 30.dp).roundToPx() }
        LaunchedEffect(at, found) {
            // not away from where the reader scrolled to
            if (at >= 0 && System.currentTimeMillis() - touched > 4000) list.animateScrollToItem(at, -middle)
        }
        LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(start = 24.dp, end = 24.dp, top = 8.dp, bottom = 40.dp)) {
            itemsIndexed(found.lines) { i, line ->
                val color = when {
                    !found.synced -> Color.White
                    i == at -> Color.White
                    i < at -> Color.White.copy(alpha = .25f)
                    else -> Color.White.copy(alpha = .44f)
                }
                Text(
                    line.text, Modifier.fillMaxWidth().then(line.timeSec?.let { t -> Modifier.clickable { touched = 0; onSeek(t) } } ?: Modifier).padding(vertical = 9.dp),
                    color = color, fontSize = if (found.synced) 25.sp else 20.sp, lineHeight = if (found.synced) 32.sp else 26.sp,
                    fontWeight = FontWeight.ExtraBold,
                )
            }
        }
    }
}
