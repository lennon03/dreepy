package app.dreepy.player.ui.player

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.Library
import app.dreepy.player.library.Song
import app.dreepy.player.playback.Position
import app.dreepy.player.ui.common.fmtTime
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlinx.coroutines.delay

private const val WAVE_SEC = .5
private const val MOST_BARS = 140
private val PLAYED = Color(0xFF507FC4)
private val AHEAD = Color.White.copy(alpha = .65f)

/**
 * `count` bar heights, 0.06 to 1, from a song's levels (one byte per half second, dB from -60 in quarters): the loudest at
 * the top, 24 dB below it at the floor (web/core/web/wave.ts `barsOf`).
 */
fun barsOf(wave: ByteArray, count: Int): FloatArray {
    if (wave.isEmpty() || count <= 0) return FloatArray(0)
    val db = DoubleArray(count) { i ->
        val a = (i.toLong() * wave.size / count).toInt()
        val z = max(a + 1, ((i + 1).toLong() * wave.size / count).toInt())
        var e = 0.0
        for (j in a until z) e += 10.0.pow((if (j < wave.size) (wave[j].toInt() and 255) / 4.0 - 60 else -60.0) / 10)
        10 * log10(e / (z - a))
    }
    val top = max(-36.0, db.max())
    return FloatArray(count) { max(.06, max(0.0, min(1.0, (db[it] - top + 24) / 24)).pow(1.4)).toFloat() }
}

/** The song's levels, asked for a moment after it starts (skipping through songs reads none of them). */
@Composable
private fun rememberWave(library: Library?, song: Song, on: Boolean, measured: Boolean): ByteArray? {
    var got by remember(song.id) { mutableStateOf<ByteArray?>(null) }
    LaunchedEffect(song.id, on, measured) {
        if (!on || got != null || library == null) return@LaunchedEffect
        delay(250)
        // the player reads them while it loads the song; a long one takes a while
        repeat(40) {
            got = library.waveform(song.id)
            if (got != null) return@LaunchedEffect
            delay(1500)
        }
    }
    return got
}

/**
 * Where the song is: its loudness as bars that scroll past the middle, or (a setting) a thin line across. A drag anywhere on
 * it moves through the song and seeks when the finger lets go; meanwhile the time shows big and the bars grow downwards over
 * the controls, which the player hides (`onSeeking`). Without levels yet (or ever) the bars are a plain track.
 */
@Composable
fun SeekBar(
    library: Library?,
    song: Song,
    position: Position,
    playing: Boolean,
    bars: Boolean,
    measured: Boolean,
    small: Boolean,
    onSeek: (Double) -> Unit,
    onSeeking: (Boolean) -> Unit,
    badge: @Composable () -> Unit,
) {
    val duration = if (position.durationSec > 0) position.durationSec else song.durationSec
    val per = max(WAVE_SEC, duration / MOST_BARS)
    val wave = rememberWave(library, song, bars, measured)
    val heights = remember(wave, duration) { if (wave != null && duration > 0) barsOf(wave, max(1, kotlin.math.ceil(duration / per).toInt())) else null }
    var scrub by remember(song.id) { mutableStateOf<Double?>(null) }

    // between two reports of the position the bars move on by the clock
    var clock by remember { mutableDoubleStateOf(position.timeSec) }
    LaunchedEffect(position, playing, song.id) {
        clock = position.timeSec
        if (!playing) return@LaunchedEffect
        val start = withFrameNanos { it }
        while (true) {
            val now = withFrameNanos { it }
            val ahead = (now - start) / 1e9
            clock = position.timeSec + min(.25, ahead)
            if (ahead >= .25) break
        }
    }
    val at = min(scrub ?: clock, if (duration > 0) duration else Double.MAX_VALUE)

    val now by rememberUpdatedState(Triple(at, duration, per))
    val seek by rememberUpdatedState(onSeek)
    val seeking by rememberUpdatedState(onSeeking)
    val line = !bars
    val height = if (line) 30.dp else if (small) 52.dp else 72.dp

    Column(Modifier.fillMaxWidth()) {
        Box(
            Modifier.fillMaxWidth().height(height)
                .semantics {
                    contentDescription = "Position"
                    stateDescription = fmtTime(at)
                    progressBarRangeInfo = ProgressBarRangeInfo(at.toFloat(), 0f..max(duration, .001).toFloat())
                    setProgress { seek(it.toDouble()); true }
                }
                .pointerInput(song.id, line) {
                    awaitEachGesture {
                        val down = awaitFirstDown()
                        val (from, dur, step) = now
                        if (dur <= 0) return@awaitEachGesture
                        // a vertical swipe is the sheet's
                        var startX = down.position.x
                        val first = awaitHorizontalTouchSlopOrCancellation(down.id) { change, _ ->
                            change.consume()
                            startX = change.position.x
                        } ?: return@awaitEachGesture
                        fun to(x: Float): Double {
                            val moved = (x - startX) / density
                            // the bars go with the finger; along the line, the playhead does
                            val sec = if (line) from + moved * dur / max(1f, size.width / density - 48f) else from - moved * step / 8
                            return sec.coerceIn(0.0, dur)
                        }
                        scrub = to(first.position.x)
                        seeking(true)
                        val ok = horizontalDrag(down.id) { change ->
                            change.consume()
                            scrub = to(change.position.x)
                        }
                        if (ok) scrub?.let { seek(it); clock = it }
                        scrub = null
                        seeking(false)
                    }
                },
        ) {
            Canvas(Modifier.fillMaxSize()) {
                val mid = size.width / 2
                val rest = size.height
                if (line) {
                    val edge = 24.dp.toPx()
                    val h = (if (scrub == null) 7.dp else 11.dp).toPx()
                    val w = size.width - 2 * edge
                    val played = if (duration > 0) (at / duration * w).toFloat() else 0f
                    drawRoundRect(Color.White.copy(alpha = .2f), Offset(edge, (rest - h) / 2), Size(w, h), CornerRadius(h / 2))
                    if (played > 0) drawRoundRect(Color.White.copy(alpha = .78f), Offset(edge, (rest - h) / 2), Size(played, h), CornerRadius(h / 2))
                    return@Canvas
                }
                val big = scrub != null
                val tall = if (big) 150.dp.toPx() else rest
                val middle = if (big) rest + 8.dp.toPx() + tall / 2 else rest / 2
                val pitch = 8.dp.toPx()
                val bar = 5.dp.toPx()
                val pxPerSec = (pitch / per).toFloat()
                if (heights != null) {
                    var i = max(0, floor((at - mid / pxPerSec) / per).toInt())
                    while (i < heights.size) {
                        val x = mid + ((i * per - at) * pxPerSec).toFloat()
                        if (x > size.width) break
                        val h = max(bar, heights[i] * (tall - 8.dp.toPx()))
                        drawRoundRect(if (x + bar / 2 < mid) PLAYED else AHEAD, Offset(x, middle - h / 2), Size(bar, h), CornerRadius(bar / 2))
                        i++
                    }
                } else {
                    val from = max(0f, mid - (at * pxPerSec).toFloat())
                    val to = min(size.width, mid + ((duration - at) * pxPerSec).toFloat())
                    val h = 6.dp.toPx()
                    drawRect(PLAYED, Offset(from, middle - h / 2), Size(max(0f, mid - from), h))
                    drawRect(AHEAD, Offset(mid, middle - h / 2), Size(max(0f, to - mid), h))
                }
            }
            if (scrub != null) Text(
                fmtTime(scrub!!), Modifier.align(Alignment.Center).offset(y = if (line) 60.dp else 0.dp).fillMaxWidth(),
                fontSize = 52.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center,
            )
        }
        Row(
            Modifier.fillMaxWidth().offset(y = if (scrub != null && !line) 162.dp else 0.dp).height(22.dp).padding(horizontal = 24.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(fmtTime(at), fontSize = 12.sp, color = Color.White.copy(alpha = .66f))
            Box { if (scrub == null) badge() }
            Text(if (scrub != null) fmtTime(duration) else "-" + fmtTime(max(0.0, duration - at)), fontSize = 12.sp, color = Color.White.copy(alpha = .66f))
        }
    }
}
