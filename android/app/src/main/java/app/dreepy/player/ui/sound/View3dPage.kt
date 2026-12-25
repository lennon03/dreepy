package app.dreepy.player.ui.sound

import android.content.Context
import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.core.Camera
import app.dreepy.core.SongView
import app.dreepy.core.SpatialView
import app.dreepy.core.spatialCamera
import app.dreepy.player.AppGraph
import app.dreepy.player.playback.AccessUnits
import app.dreepy.player.playback.MediaSource
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

/** How much of the song the view reads ahead of the player, and how far behind it may be before it jumps there. */
private const val AHEAD_SEC = 6.0
private const val BEHIND_SEC = 1.0

/**
 * Keeps the view known around the place the player is at, until cancelled: reading from the song's start would take a
 * phone longer than the listener waits. `at` says where the player is.
 */
private suspend fun feed(context: Context, uri: String, view: SongView, at: () -> Double) {
    val job = currentCoroutineContext()
    withContext(Dispatchers.IO) {
        val units = AccessUnits.open(context, uri)
        if (units != null) {
            units.use { follow(view, at, { sec -> units.seek(sec) to 48000 }) { units.next()?.let(view::pushAccessUnit) == true } }
        } else {
            MediaSource(context, uri, 0).use { source ->
                val channels = source.format.channels
                val rate = source.format.sampleRate
                follow(view, at, { sec -> source.seek(sec); Math.round(sec * rate) to rate }) {
                    val pcm = source.read()
                    if (pcm != null) view.pushStereo(if (channels == 2) pcm else firstTwo(pcm, channels), rate.toUInt())
                    pcm != null
                }
            }
        }
        job.ensureActive()
    }
}

/** `seek` gives the sample it landed on and the rate; `more` gives the view the next piece, false after the last. */
private suspend fun follow(view: SongView, at: () -> Double, seek: (Double) -> Pair<Long, Int>, more: () -> Boolean) {
    var from = -1.0
    var ended = false
    while (true) {
        currentCoroutineContext().ensureActive()
        val now = at()
        val known = view.knownSeconds()
        if (from < 0 || now < from - 0.1 || now > known + BEHIND_SEC && !ended) {
            val (sample, rate) = seek((now - 0.1).coerceAtLeast(0.0))
            view.restart(sample.toULong(), rate.toUInt())
            from = sample.toDouble() / rate
            ended = false
        } else if (ended || known > now + AHEAD_SEC) {
            delay(100)
        } else if (!more()) {
            view.finish()
            ended = true
        }
    }
}

/** Float32 frames of `channels` as frames of two; a mono song is in both. */
internal fun firstTwo(pcm: ByteArray, channels: Int): ByteArray {
    val from = ByteBuffer.wrap(pcm).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
    val frames = from.limit() / channels
    val out = ByteBuffer.allocate(frames * 8).order(ByteOrder.LITTLE_ENDIAN)
    for (i in 0 until frames) {
        out.putFloat(from[i * channels])
        out.putFloat(from[i * channels + if (channels > 1) 1 else 0])
    }
    return out.array()
}

/** The 3D view of the song that plays: the Studio or the Living room. Drag to turn it, pinch to come closer. */
@Composable
fun View3dPage(graph: AppGraph) {
    val context = LocalContext.current
    val player by graph.player.state.collectAsStateWithLifecycle()
    val position by graph.player.position.collectAsStateWithLifecycle()
    var living by rememberSaveable { mutableStateOf(true) }
    var above by rememberSaveable { mutableStateOf(false) }
    val uri = player.current?.uri
    val song = remember(uri) { SongView() }
    val view = remember { SpatialView() }
    var camera by remember(above) { mutableStateOf(spatialCamera(above)) }
    var width by remember { mutableStateOf(0) }
    var picture by remember { mutableStateOf<ImageBitmap?>(null) }
    var unreadable by remember(uri) { mutableStateOf(false) }

    val heard by rememberUpdatedState(position.timeSec)
    LaunchedEffect(uri) {
        if (uri == null) return@LaunchedEffect
        try {
            feed(context, uri, song) { heard }
        } catch (e: java.io.IOException) {
            unreadable = true
        } catch (e: SecurityException) {
            unreadable = true
        }
    }
    DisposableEffect(song) { onDispose { picture = null } }

    val now by rememberUpdatedState(Triple(position.timeSec, player.playing, camera))
    LaunchedEffect(song, living, width) {
        if (width <= 0) return@LaunchedEffect
        // the living room is pixel art: drawn small and shown without smoothing
        val w = if (living) 420 else minOf(width, 720)
        val h = w * 3 / 4
        var seen = -1.0
        var seenAt = 0L
        var drawn: Triple<Double, Boolean, Camera>? = null
        var known = -1.0
        while (true) {
            val frame = withFrameNanos { it }
            val (time, playing, camera) = now
            if (time != seen) {
                seen = time
                seenAt = frame
            }
            // the player says where it is ten times a second; between, the clock goes on
            val at = time + if (playing) ((frame - seenAt) / 1e9).coerceIn(0.0, 0.3) else 0.0
            val next = Triple(at, playing, camera)
            val knows = song.knownSeconds()
            // paused and still: keep drawing only until the bars have come to rest
            if (!playing && drawn == next && knows == known) continue
            drawn = next
            known = knows
            picture = withContext(Dispatchers.Default) {
                val rgba = view.draw(song, at, living, camera, w.toUInt(), h.toUInt())
                Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { copyPixelsFromBuffer(ByteBuffer.wrap(rgba)) }.asImageBitmap()
            }
        }
    }

    Row(Modifier.padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(!living, { living = false }, { Text("Studio") })
        FilterChip(living, { living = true }, { Text("Living room") })
        FilterChip(above, { above = !above }, { Text("From above") })
    }
    val shown = picture
    val box = Modifier.fillMaxWidth().aspectRatio(4f / 3f).onSizeChanged { width = it.width }
        .pointerInput(above) {
            detectTransformGestures { _, pan, zoom, _ ->
                camera = Camera(
                    (camera.azimuth - pan.x / size.width * 2f).coerceIn(-0.87f, 0.87f),
                    (camera.pitch + pan.y / size.height * 1.5f).coerceIn(0.25f, 1.18f),
                    (camera.zoom * zoom).coerceIn(0.8f, 3f),
                )
            }
        }.semantics { contentDescription = "3D view of the speakers" }
    if (shown == null) androidx.compose.foundation.layout.Box(box)
    else Image(shown, null, box, contentScale = ContentScale.Fit, filterQuality = if (living) FilterQuality.None else FilterQuality.Low)
    if (uri == null) Note("Play a song to see it in the room.")
    if (unreadable) Note("This file could not be read for the view.")
}
