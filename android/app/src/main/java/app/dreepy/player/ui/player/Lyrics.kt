package app.dreepy.player.ui.player

import androidx.compose.ui.unit.Dp
import app.dreepy.player.ui.common.fadedEdges
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.Animatable
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.common.EaseOut
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.Anim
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
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode

/** The lyrics of the song that plays. With times, the line at hand is lit and kept in the middle; a tap plays from it. */
@Composable
fun LyricsPanel(library: Library?, song: Song, web: Boolean, playing: Boolean, timeSec: () -> Double, side: Dp = 24.dp, onSeek: (Double) -> Unit) {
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
            error = "${e.message ?: "Lyrics could not be fetched"}. Check your connection."
        }
        busy = false
    }
    val found = lyrics
    if (found == null) {
        Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
            Text(
                if (error.isNotEmpty()) error else if (busy) "Looking for lyrics…" else "No lyrics for this song.",
                color = Color.White.copy(alpha = .75f), fontSize = 15.sp, textAlign = TextAlign.Center,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
        return
    }
    val motion = LocalMotion.current
    // eased and grown, or coloured and scrolled as before
    val breathes = Anim.LYRICS in motion.chosen
    // a tapped line lights at once, before the player says it is there
    var tapped by remember(found) { mutableStateOf<Int?>(null) }
    val heard = if (found.synced) lineAt(found.lines, timeSec() + .15) else -1
    LaunchedEffect(tapped, heard) {
        if (tapped == null) return@LaunchedEffect
        if (tapped != heard) delay(1000)
        tapped = null
    }
    val at = tapped ?: heard
    val list = rememberLazyListState()
    var touched by remember { mutableLongStateOf(0L) }
    val density = LocalDensity.current
    LaunchedEffect(list) {
        list.interactionSource.interactions.collect { touched = System.currentTimeMillis() }
    }
    val scrollMs = ms(420)
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val middle = with(density) { (maxHeight / 2 - 30.dp).roundToPx() }
        LaunchedEffect(at, found) {
            // not away from where the reader scrolled to
            if (at < 0 || System.currentTimeMillis() - touched <= 4000) return@LaunchedEffect
            if (!breathes) list.animateScrollToItem(at, -middle)
            else if (motion.still) list.scrollToItem(at, -middle)
            else {
                val item = list.layoutInfo.visibleItemsInfo.firstOrNull { it.index == at }
                if (item == null) list.animateScrollToItem(at, -middle)
                else list.animateScrollBy((item.offset - middle).toFloat(), tween(scrollMs, easing = EaseOut))
            }
        }
        LazyColumn(Modifier.fillMaxSize().fadedEdges(28.dp, 48.dp), state = list, contentPadding = PaddingValues(start = side, end = side, top = 24.dp, bottom = 56.dp)) {
            itemsIndexed(found.lines) { i, line ->
                val light = when {
                    !found.synced -> 1f
                    i == at -> 1f
                    i < at -> .45f
                    else -> .6f
                }
                val grows = breathes && !motion.still && found.synced
                Text(
                    line.text,
                    Modifier.fillMaxWidth()
                        .then(line.timeSec?.let { t -> Modifier.clickable(onClickLabel = "Play from here") { touched = 0; tapped = i; onSeek(t) } } ?: Modifier)
                        .then(if (grows) Modifier.breathe(light, i == at, i == tapped) else Modifier)
                        .then(if (i == at) Modifier.semantics { selected = true } else Modifier).padding(vertical = 9.dp),
                    color = if (grows || light == 1f) Color.White else Color.White.copy(alpha = light),
                    fontSize = if (found.synced) 25.sp else 20.sp, lineHeight = if (found.synced) 32.sp else 26.sp,
                    fontWeight = FontWeight.Bold, letterSpacing = (-.2).sp,
                )
            }
        }
    }
}

/**
 * A synced line's light and size, eased as they change: the line at hand is at full size, the others a little smaller from
 * the left. Laid out at full size, so nothing wraps anew. `now`: it takes its state at once.
 */
@Composable
private fun Modifier.breathe(light: Float, current: Boolean, now: Boolean): Modifier {
    val alpha = remember { Animatable(light) }
    val size = remember { Animatable(if (current) 1f else .96f) }
    val length = ms(260)
    LaunchedEffect(light, current, now) {
        val to = if (current) 1f else .96f
        if (now) {
            alpha.snapTo(light)
            size.snapTo(to)
        } else {
            launch { alpha.animateTo(light, tween(length)) }
            size.animateTo(to, tween(length, easing = EaseOut))
        }
    }
    return graphicsLayer {
        this.alpha = alpha.value
        scaleX = size.value
        scaleY = scaleX
        transformOrigin = TransformOrigin(0f, .5f)
        compositingStrategy = CompositingStrategy.ModulateAlpha
    }
}
