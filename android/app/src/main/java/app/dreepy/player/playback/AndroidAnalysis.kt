package app.dreepy.player.playback

import android.content.Context
import android.net.Uri
import android.util.Log
import app.dreepy.core.LoudnessAnalyzer
import app.dreepy.core.LoudnessMeter
import app.dreepy.core.LoudnessProfile
import app.dreepy.core.loudnessProfileFromJson
import app.dreepy.core.loudnessProfileToJson
import app.dreepy.core.spatialHrtfId
import app.dreepy.player.library.Library
import app.dreepy.player.library.Measurement
import app.dreepy.player.library.Song
import app.dreepy.player.sound.HeadModels
import java.util.concurrent.Executors
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Decodes songs for their numbers, off the main thread. */
class AndroidAnalysis(
    context: Context,
    private val scope: CoroutineScope,
    private val library: Library,
    private val heads: HeadModels,
) : Analysis {
    private val context = context.applicationContext
    private val waves = Executors.newFixedThreadPool(Snippets.WORKERS)
    private val waveLock = Mutex()

    private fun open(song: Song, render: String?): PcmSource =
        if (render != null) atmosSource(context, heads, song, render) else MediaSource(context, song.uri, song.bits ?: 0)

    private suspend fun <T> decode(song: Song, render: String?, block: suspend (PcmSource) -> T): T? = withContext(Dispatchers.Default) {
        try {
            open(song, render).use { block(it) }
        } catch (e: SecurityException) {
            throw e
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("Dreepy", "could not decode ${song.fileName}", e)
            null
        }
    }

    /** Feeds the whole song to `push`; false when it has no sound. */
    private suspend fun feed(source: PcmSource, progress: (Float) -> Unit, push: (ByteArray) -> Unit): Boolean {
        val mono = source.format.channels == 1
        val total = source.durationSec * source.format.sampleRate * source.format.channels * 4
        var done = 0L
        var told = 0f
        while (true) {
            currentCoroutineContext().ensureActive()
            val piece = source.read() ?: break
            if (piece.isEmpty()) continue
            done += piece.size
            push(if (mono) Pcm.monoToStereo(piece) else piece) // a mono song counts as heard in both ears
            val part = if (total > 0) (done / total).toFloat().coerceIn(0f, 1f) else 0f
            if (part - told >= 0.02f) {
                told = part
                withContext(Dispatchers.Main.immediate) { progress(part) }
            }
        }
        return done > 0
    }

    override suspend fun measure(song: Song, render: String?, progress: (Float) -> Unit): Measurement? = decode(song, render) { source ->
        val channels = maxOf(2, source.format.channels)
        LoudnessMeter(source.format.sampleRate.toUInt(), channels.toUInt()).use { meter ->
            if (!feed(source, progress, meter::push)) return@use null
            val m = meter.finish()
            val gain = m.trackGainDb ?: return@use null // silence
            Measurement(
                trackGainDb = gain,
                loudnessLufs = m.lufs,
                peakDb = m.peakDb,
                channels = if (render == null) source.format.channels else null,
                sampleRate = source.format.sampleRate,
                durationSec = source.durationSec.takeIf { it > 0 },
                spatialRender = render,
            )
        }
    }

    override suspend fun labProfile(song: Song, render: String?): LoudnessProfile? {
        // an Atmos song's profile is that of one render, and the library keeps one per song: it is made each time
        if (render == null) library.loudnessProfile(song.id)?.let { stored -> loudnessProfileFromJson(stored)?.let { return it } }
        val made = decode(song, render) { source ->
            val channels = maxOf(2, source.format.channels)
            LoudnessAnalyzer(source.format.sampleRate.toUInt(), channels.toUInt()).use { analyzer ->
                if (feed(source, {}, analyzer::push)) analyzer.finish() else null
            }
        } ?: return null
        if (render == null) library.saveLoudnessProfile(song.id, loudnessProfileToJson(made))
        return made
    }

    override suspend fun waveform(song: Song) = waveLock.withLock {
        if (library.waveform(song.id) != null) return@withLock
        val levels = runInterruptible(Dispatchers.IO) {
            try {
                Snippets.read(context, Uri.parse(song.uri), song.durationSec, waves)
            } catch (e: Exception) {
                Log.w("Dreepy", "no waveform for ${song.fileName}", e)
                null
            }
        } ?: return@withLock
        library.saveWaveform(song.id, levels)
    }

    override fun wantHead(mode: String) {
        val id = spatialHrtfId(mode) ?: return
        scope.launch(Dispatchers.IO) { heads.load(id) }
    }
}
