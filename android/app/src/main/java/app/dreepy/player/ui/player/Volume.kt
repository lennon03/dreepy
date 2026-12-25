package app.dreepy.player.ui.player

import androidx.compose.ui.platform.LocalContext
import android.widget.Toast
import androidx.compose.runtime.withFrameNanos
import kotlin.math.abs
import kotlinx.coroutines.Job
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.animateDpAsState
import kotlinx.coroutines.delay
import androidx.compose.animation.core.tween
import android.os.SystemClock
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.exponentialDecay
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.keySteps
import kotlin.math.roundToInt
import kotlinx.coroutines.launch

/**
 * The volume the slider moves: the phone's media volume (what its volume keys move), or the DAC's while Dreepy drives one.
 * The player's preamp and the rest of the sound settings stay in Settings.
 */
interface PlayerVolume {
    /** 0..1 of the whole range. */
    val level: Float
    /** How many steps the range has. */
    val steps: Int
    /** Why more volume than this is not given; null while it is. */
    val over: String? get() = null
    fun set(level: Float)
}

private val WARNING = Color(0xFFFF453A)

/** A swipe at least this fast (bar widths a second) sends the volume on its way; slower, it stays where it was left. */
private const val FLICK = .6f

/**
 * How fast it then travels, in bar widths a second, until it is touched or reaches the end. Steady and unhurried whatever
 * the swipe, so that there is time to stop it: from silent to full takes over two seconds even at the loosest.
 */
private fun cruise(loose: Float) = .12f + .33f * loose

/** For this long after the finger last moved the volume, a reading from elsewhere may be an old one of ours. */
private const val ECHO_MS = 500L

@Composable
internal fun VolumeRow(volume: PlayerVolume, modifier: Modifier, loose: Float, side: Dp = 12.dp) {
    val muted = volume.level <= 0f
    var before by remember { mutableStateOf(.3f) }
    Row(modifier.fillMaxWidth().padding(horizontal = side), verticalAlignment = Alignment.CenterVertically) {
        IconBtn(if (muted) Ic.VolumeOff else Ic.VolumeLow, if (muted) "Unmute" else "Mute", {
            if (muted) volume.set(before)
            else {
                before = volume.level
                volume.set(0f)
            }
        }, iconSize = 18.dp, color = if (muted) Color.White else Color.White.copy(alpha = .7f))
        VolumeTrack(volume, loose, Modifier.weight(1f))
        val over = volume.over
        val context = LocalContext.current
        if (over != null) IconBtn(Ic.AlertTriangle, "Volume warning", { Toast.makeText(context, over, Toast.LENGTH_LONG).show() }, iconSize = 20.dp, color = WARNING)
        else Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) { Icon(Ic.Volume, size = 18.dp, color = Color.White.copy(alpha = .7f)) }
    }
}

/** A slim bar. A tap jumps there; a drag pushes it from where it is, and a flick sets it going until it is touched. */
@Composable
private fun VolumeTrack(volume: PlayerVolume, loose: Float, modifier: Modifier = Modifier) {
    val vol by rememberUpdatedState(volume)
    val slack by rememberUpdatedState(loose)
    val at = remember { Animatable(volume.level.coerceIn(0f, 1f)).apply { updateBounds(0f, 1f) } }
    var held by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    // a change from outside (the volume keys) moves the bar; our own rounding to the steps does not
    val steps = volume.steps.coerceAtLeast(1)
    var sentAt by remember { mutableStateOf(0L) }
    var glide by remember { mutableStateOf<Job?>(null) }
    var gliding by remember { mutableStateOf(false) }
    // not keyed on whether the bar is moving: the slide below would end itself the moment it began
    LaunchedEffect(volume.level, steps, held, gliding) {
        if (held || gliding) return@LaunchedEffect
        // late readings of what was just set would pull the bar back: wait for the last word, then slide to it
        delay((sentAt + ECHO_MS - SystemClock.uptimeMillis()).coerceIn(0L, ECHO_MS))
        if ((at.value * steps).roundToInt() != (vol.level * steps).roundToInt()) at.animateTo(vol.level, spring(dampingRatio = .9f, stiffness = 220f))
    }
    fun send(v: Float) {
        if ((v * steps).roundToInt() != (vol.level * steps).roundToInt()) {
            sentAt = SystemClock.uptimeMillis()
            vol.set(v)
        }
    }
    fun jump(v: Float) {
        scope.launch {
            at.snapTo(v.coerceIn(0f, 1f))
            send(at.value)
        }
    }
    // the bar swells under a finger and while it glides or follows a volume key
    val swell by animateDpAsState(if (held || gliding || at.isRunning) 13.dp else 7.dp, spring(stiffness = 500f), label = "volume bar")
    Canvas(
        modifier.height(48.dp).keySteps { way -> jump(at.value + way.toFloat() / steps) }.semantics {
            contentDescription = "Volume"
            progressBarRangeInfo = ProgressBarRangeInfo(at.value, 0f..1f)
            setProgress { jump(it); true }
        }.pointerInput(Unit) {
            awaitEachGesture {
                val down = awaitFirstDown()
                // a finger stops a glide
                val caught = gliding
                glide?.cancel()
                gliding = false
                scope.launch { at.stop() }
                held = true
                val speed = VelocityTracker()
                speed.addPosition(down.uptimeMillis, down.position)
                var over = 0f
                // a swipe up or down is the sheet's
                val first = awaitHorizontalTouchSlopOrCancellation(down.id) { change, o -> change.consume(); over = o }
                if (first == null) {
                    held = false
                    if (!caught && currentEvent.changes.none { it.pressed || it.isConsumed }) jump(down.position.x / size.width)
                    return@awaitEachGesture
                }
                var v = (at.value + over / size.width).coerceIn(0f, 1f)
                speed.addPosition(first.uptimeMillis, first.position)
                jump(v)
                var last = first.position.x
                val ok = horizontalDrag(down.id) { change ->
                    change.consume()
                    speed.addPosition(change.uptimeMillis, change.position)
                    v = (v + (change.position.x - last) / size.width).coerceIn(0f, 1f)
                    last = change.position.x
                    jump(v)
                }
                val run = speed.calculateVelocity().x / size.width
                if (ok && slack > 0f && abs(run) > FLICK) {
                    // before the finger counts as gone, or one frame would be drawn as if nothing went on
                    gliding = true
                    val way = if (run > 0) 1f else -1f
                    val pace = cruise(slack)
                    // by the clock, not an animation: with the phone's animations off that would land at the end at once
                    glide = scope.launch {
                        var last = withFrameNanos { it }
                        while (true) {
                            val now = withFrameNanos { it }
                            val step = way * pace * ((now - last) / 1e9f).coerceIn(0f, .05f)
                            last = now
                            at.snapTo((at.value + step).coerceIn(0f, 1f))
                            send(at.value)
                            if (at.value <= 0f || at.value >= 1f) break
                        }
                        gliding = false
                    }
                }
                held = false
            }
        },
    ) {
        val h = swell.toPx()
        val y = (size.height - h) / 2
        val x = at.value
        drawRoundRect(Color.White.copy(alpha = .28f), Offset(0f, y), Size(size.width, h), CornerRadius(h / 2))
        if (x > 0) drawRoundRect(Color.White.copy(alpha = .88f), Offset(0f, y), Size(size.width * x, h), CornerRadius(h / 2))
    }
}
