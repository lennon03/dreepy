package app.dreepy.player.ui.player

import kotlin.math.exp
import kotlinx.coroutines.launch
import kotlinx.coroutines.Job
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.unit.Dp
import androidx.compose.foundation.layout.heightIn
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
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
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
/** A swipe at least this fast (dp a second) keeps the bars running; no faster than the second is taken. */
private const val FLICK_DP = 250f
private const val MOST_DP = 1400f
// white on any cover's colours: what has played is bright, what comes is not
private val PLAYED = Color.White.copy(alpha = .92f)
private val AHEAD = Color.White.copy(alpha = .28f)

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
    /** From the sides to the times (and the line). */
    inset: Dp = 24.dp,
    /** How far a swipe of the bars carries on: 0 they stop with the finger, 1 they run until touched. */
    loose: Float = 0f,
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
        val before = sought
        if (!playing) return@LaunchedEffect
        val start = withFrameNanos { it }
        while (true) {
            val now = withFrameNanos { it }
            // the finger let go somewhere else: this run is from before, and would draw the old place once more
            if (sought !== before) break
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
    val end = if (duration > 0) duration else Double.MAX_VALUE
    fun at() = min(scrub ?: clock, end)
    val second by remember(song.id, end) { derivedStateOf { min(scrub ?: clock, end).toInt() } }

    val now by rememberUpdatedState(duration to per)
    val seek by rememberUpdatedState(onSeek)
    val line = !bars
    val slack by rememberUpdatedState(loose)
    val scope = rememberCoroutineScope()
    // the bars running on after a swipe; not held in state: nothing is drawn from it
    val coast = remember(song.id) { arrayOfNulls<Job>(1) }
    DisposableEffect(song.id) { onDispose { coast[0]?.cancel() } }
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
                        // a finger stops running bars, and the song goes to where they stand
                        val caught = coast[0]?.isActive == true
                        coast[0]?.cancel()
                        coast[0] = null
                        fun land(sec: Double) {
                            sought = Sought(sec, System.nanoTime())
                            clock = sec
                            scrub = null
                            seek(sec)
                        }
                        if (dur <= 0) return@awaitEachGesture
                        // along the thin line the playhead is where the finger is: a tap goes there, a drag takes it along
                        fun under(x: Float) = ((x / density - inset.value) / max(1f, size.width / density - 2 * inset.value) * dur).coerceIn(0.0, dur)
                        // a vertical swipe is the sheet's
                        var startX = down.position.x
                        val first = awaitHorizontalTouchSlopOrCancellation(down.id) { change, _ ->
                            change.consume()
                            startX = change.position.x
                        }
                        if (first == null) {
                            if (caught) scrub?.let(::land)
                            // lifted where it was put down
                            else if (line && currentEvent.changes.none { it.pressed || it.isConsumed }) land(under(down.position.x))
                            return@awaitEachGesture
                        }
                        val speed = VelocityTracker()
                        speed.addPosition(down.uptimeMillis, down.position)
                        speed.addPosition(first.uptimeMillis, first.position)
                        fun to(x: Float): Double {
                            val moved = (x - startX) / density
                            // the bars go with the finger
                            val sec = if (line) under(x) else from - moved * step / 8
                            return sec.coerceIn(0.0, dur)
                        }
                        scrub = to(first.position.x)
                        val ok = horizontalDrag(down.id) { change ->
                            change.consume()
                            speed.addPosition(change.uptimeMillis, change.position)
                            scrub = to(change.position.x)
                        }
                        val left = scrub
                        val swipe = speed.calculateVelocity().x / density
                        if (ok && left != null && !line && slack > 0f && abs(swipe) > FLICK_DP) {
                            // by the clock, not an animation: with the phone's animations off that would jump to the end
                            coast[0] = scope.launch {
                                var run = -swipe.coerceIn(-MOST_DP, MOST_DP).toDouble() * step / 8
                                var sec: Double = left
                                var last = withFrameNanos { it }
                                val slowest = FLICK_DP / 4.0 * step / 8
                                val tau = if (slack >= 1f) Double.POSITIVE_INFINITY else .3 + 2.0 * slack / (1 - slack)
                                while (abs(run) > slowest) {
                                    val frame = withFrameNanos { it }
                                    val dt = ((frame - last) / 1e9).coerceIn(0.0, .05)
                                    last = frame
                                    // short of the very end, which would go on to the next song
                                    val top = max(0.0, dur - 2)
                                    sec = (sec + run * dt).coerceIn(0.0, max(top, left))
                                    scrub = sec
                                    if (sec <= 0 || sec >= top) break
                                    run *= exp(-dt / tau)
                                }
                                land(sec)
                            }
                        } else if (ok && left != null) land(left)
                        else scrub = null
                    }
                },
        ) {
            Canvas(Modifier.fillMaxSize()) {
                val at = at()
                val mid = size.width / 2
                val rest = size.height
                if (line) {
                    val edge = inset.toPx()
                    val h = 8.dp.toPx()
                    val w = size.width - 2 * edge
                    val played = if (duration > 0) (at / duration * w).toFloat() else 0f
                    drawRoundRect(AHEAD, Offset(edge, (rest - h) / 2), Size(w, h), CornerRadius(h / 2))
                    if (played > 0) drawRoundRect(PLAYED, Offset(edge, (rest - h) / 2), Size(played, h), CornerRadius(h / 2))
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
                        // they thin out towards the sides
                        val near = (min(x + bar, size.width - x) / 28.dp.toPx()).coerceIn(0f, 1f)
                        fun DrawScope.one(color: Color) =
                            drawRoundRect(color, Offset(x, middle - h / 2), Size(bar, h), CornerRadius(bar / 2), alpha = near)
                        // the middle is where the song is: the bar that lies on it is white up to there
                        if (x + bar <= mid) one(PLAYED)
                        else if (x >= mid) one(AHEAD)
                        else {
                            clipRect(right = mid) { one(PLAYED) }
                            clipRect(left = mid) { one(AHEAD) }
                        }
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
            Modifier.fillMaxWidth().heightIn(min = 22.dp).padding(horizontal = inset),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(fmtTime(second.toDouble()), fontSize = 12.sp, color = Color.White.copy(alpha = .8f))
            badge()
            Text("-" + fmtTime(max(0.0, duration - second)), fontSize = 12.sp, color = Color.White.copy(alpha = .8f))
        }
    }
}
