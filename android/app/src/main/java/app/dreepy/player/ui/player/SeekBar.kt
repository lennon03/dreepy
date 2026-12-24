package app.dreepy.player.ui.player

import kotlin.math.abs
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.Animatable
import app.dreepy.player.ui.common.snapSpring
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.common.EaseOut
import app.dreepy.player.ui.common.LocalPace
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.Anim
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
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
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
import app.dreepy.player.ui.common.keySteps

private const val WAVE_SEC = .5
private const val MOST_BARS = 140
private val PLAYED = Color(0xFF507FC4)
private val AHEAD = Color.White.copy(alpha = .65f)

/** The waveforms that have grown in once: they are simply there the next time. */
private val grown = HashSet<Long>()
private const val GROW_MS = 260f
private const val APART_MS = 8f
private const val ALL_MS = GROW_MS + 30 * APART_MS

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

/** A seek that was asked for: the second, and when. */
internal data class Sought(val sec: Double, val atNanos: Long)

/** `sec`: what the bars show for a report. `arrived`: the seek is over and reports count again. */
internal data class Reported(val sec: Double, val arrived: Boolean)

/**
 * The player reports the position a few times a second and the bars run on in between, so a report can be a little behind
 * what is drawn: a small step back is not taken. After a seek, reports from before it are passed over (for a while).
 */
internal fun reported(report: Double, shown: Double, sought: Sought?, nowNanos: Long): Reported {
    if (sought != null) {
        val there = report > sought.sec - 1 && report < sought.sec + 2
        if (!there && nowNanos - sought.atNanos < 1_500_000_000) return Reported(shown, false)
        if (!there) return Reported(report, true)
    }
    val back = shown - report
    return Reported(if (back > 0 && back < .4) shown else report, sought != null)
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
 * it moves through the song and seeks when the finger lets go; nothing else on the screen changes meanwhile. Without levels
 * yet (or ever) the bars are a plain track. The position moves every frame, so only the drawing reads it; the rest follows
 * the whole second.
 */
@Composable
fun SeekBar(
    library: Library?,
    song: Song,
    positionOf: () -> Position,
    playing: Boolean,
    bars: Boolean,
    measured: Boolean,
    small: Boolean,
    onSeek: (Double) -> Unit,
    badge: @Composable () -> Unit,
) {
    val position = positionOf()
    val duration = if (position.durationSec > 0) position.durationSec else song.durationSec
    val per = max(WAVE_SEC, duration / MOST_BARS)
    val wave = rememberWave(library, song, bars, measured)
    val heights = remember(wave, duration) { if (wave != null && duration > 0) barsOf(wave, max(1, kotlin.math.ceil(duration / per).toInt())) else null }
    var scrub by remember(song.id) { mutableStateOf<Double?>(null) }

    // between two reports of the position the bars move on by the clock
    var clock by remember { mutableDoubleStateOf(position.timeSec) }
    // where the finger let go, until the player says it is there: a report from before the seek must not pull the bars back
    var sought by remember(song.id) { mutableStateOf<Sought?>(null) }
    LaunchedEffect(position, playing, song.id) {
        val from = reported(position.timeSec, clock, sought, System.nanoTime())
        if (from.arrived) sought = null
        clock = from.sec
        if (!playing) return@LaunchedEffect
        val start = withFrameNanos { it }
        while (true) {
            val now = withFrameNanos { it }
            val ahead = (now - start) / 1e9
            clock = from.sec + min(.25, ahead)
            if (ahead >= .25) break
        }
    }
    val motion = LocalMotion.current
    // 0 to 1: levels that have just come in grow from the track, middle outwards
    val grow = remember(song.id) { Animatable(if (motion[Anim.WAVE] && song.id !in grown) 0f else 1f) }
    val all = ms(ALL_MS.toInt())
    LaunchedEffect(song.id, heights != null) {
        if (heights == null || !bars) return@LaunchedEffect
        grown.add(song.id)
        grow.animateTo(1f, tween(all, easing = LinearEasing))
    }
    // under the finger the bars stand a little taller and the times are bigger
    val lift = remember { Animatable(0f) }
    val pace = LocalPace.current
    val up = ms(140)
    // only the taking and the letting go are watched here, not every move of the finger
    val taken by remember(song.id) { derivedStateOf { scrub != null } }
    LaunchedEffect(taken, motion) {
        if (!motion[Anim.WAVE]) lift.snapTo(0f)
        else if (taken) lift.animateTo(1f, tween(up, easing = EaseOut))
        else lift.animateTo(0f, snapSpring(pace, .002f))
    }
    val times = Modifier.graphicsLayer {
        scaleX = 1f + .1f * lift.value
        scaleY = scaleX
    }
    val end = if (duration > 0) duration else Double.MAX_VALUE
    fun at() = min(scrub ?: clock, end)
    val second by remember(song.id, end) { derivedStateOf { min(scrub ?: clock, end).toInt() } }

    val now by rememberUpdatedState(duration to per)
    val seek by rememberUpdatedState(onSeek)
    val line = !bars
    val height = if (line) 30.dp else if (small) 52.dp else 72.dp

    Column(Modifier.fillMaxWidth()) {
        Box(
            Modifier.fillMaxWidth().height(height)
                .semantics {
                    contentDescription = "Position"
                    stateDescription = fmtTime(second.toDouble())
                    progressBarRangeInfo = ProgressBarRangeInfo(second.toFloat(), 0f..max(duration, .001).toFloat())
                    setProgress { seek(it.toDouble()); true }
                }
                .keySteps { way -> if (duration > 0) seek((at() + 5.0 * way).coerceIn(0.0, duration)) }
                .pointerInput(song.id, line) {
                    awaitEachGesture {
                        val down = awaitFirstDown()
                        val (dur, step) = now
                        val from = at()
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
                        val ok = horizontalDrag(down.id) { change ->
                            change.consume()
                            scrub = to(change.position.x)
                        }
                        if (ok) scrub?.let { sought = Sought(it, System.nanoTime()); clock = it; seek(it) }
                        scrub = null
                    }
                },
        ) {
            Canvas(Modifier.fillMaxSize().graphicsLayer { if (!line) scaleY = 1f + .08f * lift.value }) {
                val at = at()
                val mid = size.width / 2
                val rest = size.height
                if (line) {
                    val edge = 24.dp.toPx()
                    val h = (if (scrub == null) 7.dp else 11.dp).toPx()
                    val w = size.width - 2 * edge
                    val played = if (duration > 0) (at / duration * w).toFloat() else 0f
                    drawRoundRect(Color.White.copy(alpha = .35f), Offset(edge, (rest - h) / 2), Size(w, h), CornerRadius(h / 2))
                    if (played > 0) drawRoundRect(Color.White.copy(alpha = .78f), Offset(edge, (rest - h) / 2), Size(played, h), CornerRadius(h / 2))
                    return@Canvas
                }
                val tall = rest
                val middle = rest / 2
                val pitch = 8.dp.toPx()
                val bar = 5.dp.toPx()
                val pxPerSec = (pitch / per).toFloat()
                if (heights != null) {
                    var i = max(0, floor((at - mid / pxPerSec) / per).toInt())
                    while (i < heights.size) {
                        val x = mid + ((i * per - at) * pxPerSec).toFloat()
                        if (x > size.width) break
                        var h = max(bar, heights[i] * (tall - 8.dp.toPx()))
                        val t = grow.value
                        if (t < 1f) {
                            val share = ((t * ALL_MS - abs(x - mid) / pitch * APART_MS) / GROW_MS).coerceIn(0f, 1f)
                            val track = 6.dp.toPx()
                            h = track + (h - track) * EaseOut.transform(share)
                        }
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
        }
        Row(
            Modifier.fillMaxWidth().height(22.dp).padding(horizontal = 24.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(fmtTime(second.toDouble()), times, fontSize = 12.sp, color = Color.White.copy(alpha = .75f))
            badge()
            Text("-" + fmtTime(max(0.0, duration - second)), times, fontSize = 12.sp, color = Color.White.copy(alpha = .75f))
        }
    }
}
