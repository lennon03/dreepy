package app.dreepy.player.ui.player

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.GraphicsLayerScope
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import app.dreepy.player.library.Song
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.EaseOut
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.LocalPace
import app.dreepy.player.ui.common.snapSpring
import kotlin.math.abs
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Which way the songs are going: back only when that was asked, or the queue's place went down by one. */
class Turns {
    /** 1 forwards, -1 back: of the last change of song. */
    var way = 1
        private set
    private var asked = 0
    private var askedAt = 0L
    private var id: Long? = null
    private var index = -1

    /** A button or a swipe asked for the next (1) or the previous (-1) song. */
    fun ask(to: Int) {
        asked = to
        askedAt = System.nanoTime()
    }

    fun see(state: PlayerState) {
        val now = state.current?.id
        if (now != id) {
            val recent = asked != 0 && System.nanoTime() - askedAt < 1_500_000_000
            val back = !state.shuffle && (state.index == index - 1 || (index == 0 && state.index == state.queue.size - 1 && state.queue.size > 2))
            way = if (recent) asked else if (back) -1 else 1
            asked = 0
            id = now
        }
        index = state.index
    }
}

val LocalTurns = staticCompositionLocalOf { Turns() }

/** The finger's hold on one cover: how far it has it (px), and whose song that was. */
class Swipe {
    var id by mutableStateOf<Long?>(null)
    var x by mutableFloatStateOf(0f)
    /** Speed at the release, px per second. */
    var speed = 0f
}

/**
 * The cover follows a sideways finger: left for the next song, right for the one before. `moves`: it is drawn moving
 * (else the song only changes at the release). Put [swiped] on what is to move.
 */
@Composable
fun Modifier.swipeSongs(swipe: Swipe, current: Long, onNext: () -> Unit, onPrev: () -> Unit): Modifier {
    if (Anim.SWIPE !in LocalMotion.current.chosen) return this
    val turns = LocalTurns.current
    val now by rememberUpdatedState(current)
    val next by rememberUpdatedState(onNext)
    val prev by rememberUpdatedState(onPrev)
    val pace by rememberUpdatedState(LocalPace.current)
    val scope = rememberCoroutineScope()
    // gone with a song of its own: nothing is kept for a later visit
    LaunchedEffect(current) {
        if (swipe.id != current) {
            swipe.id = null
            swipe.x = 0f
        }
    }
    return pointerInput(swipe) {
        val velocity = VelocityTracker()
        var settling: Job? = null
        fun back(speed: Float) {
            settling = scope.launch {
                val x = Animatable(swipe.x)
                x.animateTo(0f, snapSpring(pace, .5f), speed) { swipe.x = value }
            }
        }
        detectHorizontalDragGestures(
            onDragStart = {
                settling?.cancel()
                velocity.resetTracking()
                if (swipe.id != now) swipe.x = 0f
                swipe.id = now
            },
            onDragEnd = {
                val v = velocity.calculateVelocity().x
                val x = swipe.x
                val go = abs(x) > size.width * .35f || (abs(v) > 600.dp.toPx() && v * x > 0)
                if (!go || x == 0f) back(v)
                else {
                    val to = if (x < 0) 1 else -1
                    swipe.speed = v
                    turns.ask(to)
                    val was = now
                    if (to > 0) next() else prev()
                    // nothing came of it (the song restarted, the queue ended): back it goes
                    settling = scope.launch {
                        delay(300)
                        if (now == was) back(0f)
                    }
                }
            },
            onDragCancel = { back(0f) },
        ) { change, dx ->
            velocity.addPosition(change.uptimeMillis, change.position)
            change.consume()
            swipe.x += dx
        }
    }
}

/** Draws a thing where the finger has it: it follows, pales and shrinks a little towards one width away. */
fun GraphicsLayerScope.swiped(x: Float) {
    if (x == 0f) return
    val far = (abs(x) / size.width.coerceAtLeast(1f)).coerceAtMost(1f)
    translationX = x
    alpha = 1f - .6f * far
    scaleX = 1f - .08f * far
    scaleY = scaleX
}

private class Turn(val from: Song, val way: Int, val start: Float, val speed: Float) {
    val t = Animatable(0f)
    var done by mutableStateOf(false)
}

/**
 * `content` for the song, and at a change of song the old one leaving one way while the new one comes from the other.
 * `shift`: how far they go, in px, from the width; `small`: how much smaller at the far end; `swipe`: a finger may have
 * moved the old one already, and then it leaves for good. `prepare` holds the old one until the new one can be drawn.
 */
@Composable
fun SongTurn(
    song: Song,
    modifier: Modifier = Modifier,
    shift: GraphicsLayerScope.() -> Float,
    small: Float = 0f,
    swipe: Swipe? = null,
    wait: Int = 0,
    length: Int = 280,
    prepare: suspend (Song) -> Unit = {},
    content: @Composable (Song) -> Unit,
) {
    val motion = LocalMotion.current
    val turns = LocalTurns.current
    val pace = LocalPace.current
    val before = remember { arrayOf(song) }
    val turn = remember(song.id) {
        // not watched: the finger's place changes every frame and only the layers care
        Snapshot.withoutReadObservation {
            val from = before[0]
            val held = swipe != null && swipe.id == from.id && swipe.x != 0f
            if (from.id == song.id || motion.still || (!motion[Anim.SONG] && !held)) null
            else Turn(from, turns.way, if (held) swipe.x else 0f, if (held) swipe.speed else 0f)
        }
    }
    before[0] = song
    LaunchedEffect(turn) {
        if (turn == null) return@LaunchedEffect
        prepare(song)
        delay((wait * pace).toLong())
        // swiped, it goes on at the finger's speed
        if (turn.start != 0f) turn.t.animateTo(1f, snapSpring(pace, .002f), abs(turn.speed) / 1000f)
        else turn.t.animateTo(1f, tween((length * pace).toInt(), easing = EaseOut))
        turn.done = true
    }
    Box(modifier) {
        if (turn != null && !turn.done) key(turn.from.id) {
            Box(
                Modifier.clearAndSetSemantics {}.graphicsLayer {
                    val v = turn.t.value.coerceIn(0f, 1f)
                    val w = size.width.coerceAtLeast(1f)
                    val far = (abs(turn.start) / w).coerceAtMost(1f)
                    val gone = if (turn.start != 0f) w else shift()
                    translationX = turn.start + (-turn.way * gone - turn.start) * v
                    // words are not read through each other: one line goes, then the next comes. A cover stays till it is covered
                    alpha = (1f - .6f * far) * (if (small == 0f) (1f - 2.2f * v).coerceAtLeast(0f) else 1f - v)
                    scaleX = (1f - .08f * far) * (1f - v) + (1f - small) * v
                    scaleY = scaleX
                },
            ) { content(turn.from) }
        }
        key(song.id) {
            Box(
                Modifier.graphicsLayer {
                    if (turn == null) return@graphicsLayer
                    val v = turn.t.value.coerceIn(0f, 1f)
                    val from = if (turn.start != 0f) size.width else shift()
                    translationX = turn.way * from * (1f - v)
                    alpha = if (small == 0f) ((v - .35f) / .65f).coerceAtLeast(0f) else v
                    scaleX = 1f - small * (1f - v)
                    scaleY = scaleX
                },
            ) { content(song) }
        }
    }
}
