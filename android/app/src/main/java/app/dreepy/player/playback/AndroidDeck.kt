package app.dreepy.player.playback

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import app.dreepy.core.ApplyOptions
import app.dreepy.core.AtmosDecoder
import app.dreepy.core.LabPlayback
import app.dreepy.core.LabTick
import app.dreepy.core.LoudnessProfile
import app.dreepy.core.Processor
import app.dreepy.core.activeLoudnessLab
import app.dreepy.core.flatAtDb
import app.dreepy.core.spatialHrtfId
import app.dreepy.player.library.Song
import app.dreepy.player.sound.HeadModels
import app.dreepy.player.sound.PlayContext
import app.dreepy.player.sound.Room
import app.dreepy.player.sound.RoomStore
import app.dreepy.player.sound.SoundStore
import java.io.IOException
import java.util.concurrent.Executors
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking

private val APPLY = ApplyOptions(applyVolume = true, applyReplayGain = true)

/** Opens an Atmos source in `render`, fetching the head model if it has to. */
fun atmosSource(context: Context, heads: HeadModels, song: Song, render: String): AtmosSource {
    val id = spatialHrtfId(render)
    val head = id?.let { runBlocking { heads.load(it) } ?: throw IOException("The head model is not there") }
    val decoder = AtmosDecoder(render, head)
    return try {
        AtmosSource(context, song.uri, decoder)
    } catch (e: Throwable) {
        decoder.close()
        throw e
    }
}

/**
 * The Atmos source for listening: binaural decoding is too slow for one phone core, so it is read ahead, on several
 * cores when the phone has them.
 */
fun playingAtmosSource(context: Context, heads: HeadModels, song: Song, render: String): PcmSource {
    val cores = Runtime.getRuntime().availableProcessors()
    val workers = if (spatialHrtfId(render) == null || song.durationSec <= 0) 1 else (cores / 2).coerceIn(1, 3)
    return AheadSource(
        workers, { atmosSource(context, heads, song, render) },
        onThread = { android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO) },
    )
}

/** The core's processor as the engine's chain. */
class ProcessorChain(val processor: Processor, private val closing: (ProcessorChain) -> Unit) : Chain {
    override fun process(pcm: ByteArray): ByteArray = processor.process(pcm)
    override fun reset() = processor.reset()
    override fun close() {
        closing(this) // nobody else may reach it once it is closed
        processor.close()
    }
}

/**
 * The engine with Android's decoders and outputs, the core's processor fed from the sound settings, and the loudness lab's stage.
 * Its own calls come on the main thread.
 */
class AndroidDeck(
    context: Context,
    private val scope: CoroutineScope,
    private val sound: SoundStore,
    private val room: RoomStore,
    private val heads: HeadModels,
    private val outputs: OutputProvider,
    private val external: (token: Int, Boolean) -> Unit,
    private val libraryMode: LibraryMode,
) : Deck, EngineListener {
    private val context = context.applicationContext
    private val app get() = this.context
    private val main = Handler(Looper.getMainLooper())
    private val engine = Engine(this)
    override var listener: EngineListener? = null

    /** The chain of the song that plays; null while there is none, or its sink is pure. Guarded by `lock`. */
    private var chain: ProcessorChain? = null
    private val lock = Any()
    private val roomLock = Any()
    private var roomWav: ByteArray? = null
    private var binaural = false
    private var token = 0

    /** Made when the lab is first used. */
    private val lab by lazy { LabPlayback() }
    private var labProfile: LoudnessProfile? = null
    /** The profile `lab` has: setting one makes it plan again, so only a change is told. */
    private var labHas: LoudnessProfile? = null
    private var timeSec = 0.0
    private var rate = 48000.0

    /** What the song loaded now plays on: the next one must fit it to follow without a gap. */
    private class OnOutput(val token: Int, val format: PcmFormat, val pure: Boolean, val external: Boolean, val spatial: Boolean)

    @Volatile private var onOutput: OnOutput? = null
    /** Set while the chain already processes the next song and the one before is still heard. Guarded by `lock`. */
    private var chainContext: PlayContext? = null
    /** Counts `cancelNext` and loads, so a source opened for an older plan is dropped. */
    @Volatile private var plan = 0
    private val opener = Executors.newSingleThreadExecutor { Thread(it, "dreepy-next").apply { isDaemon = true } }

    init {
        // any change of what the chain does: the level for what plays now is taken, never a stale one
        scope.launch { sound.live.collect { withChain { it.processor.apply(sound.levelFor(chainContext ?: sound.context.value), APPLY) } } }
        scope.launch(Dispatchers.Default) {
            combine(room.room, sound.holdOriginal, ::Pair).collect { (r, hold) ->
                val now = synchronized(lock) { chain } ?: return@collect
                try {
                    setRoom(now.processor, r, hold)
                } catch (_: IllegalStateException) {
                    // the song was closed meanwhile
                }
            }
        }
        scope.launch {
            while (isActive) {
                delay(100)
                labStage(0.12)
            }
        }
    }

    private inline fun withChain(block: (ProcessorChain) -> Unit) = synchronized(lock) { chain?.let(block) }

    private fun setRoom(p: Processor, r: Room, hold: Boolean) = synchronized(roomLock) {
        val wav = if (r.on) r.wav else null
        if (wav !== roomWav) {
            roomWav = wav
            try {
                p.setImpulseResponse(wav)
            } catch (e: Exception) {
                Log.w("Dreepy", "room file not taken", e)
            }
        }
        p.setConvolutionEnabled(wav != null && !binaural && !hold)
    }

    override fun prepareNext(forToken: Int, token: Int, spec: LoadSpec, context: PlayContext) {
        val mine = ++plan
        val song = spec.song ?: return
        opener.execute {
            val on = onOutput?.takeIf { it.token == forToken } ?: return@execute
            if (mine != plan || (spec.render != null) != on.spatial) return@execute
            var source: PcmSource? = null
            try {
                val opened = if (spec.render != null) playingAtmosSource(app, heads, song, spec.render) else MediaSource(app, song.uri, song.bits ?: 0)
                source = opened
                val native = opened.format
                val upmix = native.channels == 1 && room.room.value.on
                val format = if (upmix) native.copy(channels = 2) else native
                // a DAC's stream was opened for one format; the phone's own output takes any depth
                val fits = format.sampleRate == on.format.sampleRate && format.channels == on.format.channels &&
                    (!on.pure && !on.external || format.bits == on.format.bits) && !(on.pure && upmix)
                if (!fits || mine != plan) {
                    opened.close()
                    return@execute
                }
                val rate = format.sampleRate.toDouble()
                engine.prepare(
                    forToken,
                    Next(token, opened, upmix, switch = { switchLevel(context.copy(sampleRate = rate)) }, revert = { switchLevel(null) }),
                )
            } catch (e: Exception) {
                Log.w("Dreepy", "the next song is not ready ahead", e)
                source?.close()
            }
        }
    }

    override fun cancelNext() {
        plan++
        engine.cancelNext()
    }

    /** On the playback thread, between two samples: the chain takes the other song's level at once (null: the current one). */
    private fun switchLevel(to: PlayContext?): Unit = synchronized(lock) {
        chainContext = to
        chain?.processor?.applyNow(sound.levelFor(to ?: sound.context.value), APPLY)
    }

    override fun load(token: Int, spec: LoadSpec) {
        plan++
        synchronized(lock) {
            chainContext = null
            chain = null
            this.token = token
            labProfile = spec.profile
            binaural = spec.binaural
            timeSec = spec.startSec
        }
        engine.load(token, spec.startSec, spec.autoplay) { open(token, spec) }
    }

    /** On the playback thread. */
    private fun open(token: Int, spec: LoadSpec): Opened {
        val song = spec.song
        val source = when {
            song == null -> TestSource()
            spec.render != null -> playingAtmosSource(context, heads, song, spec.render)
            else -> MediaSource(context, song.uri, song.bits ?: 0)
        }
        var sink: AudioSink? = null
        try {
            val native = source.format
            val r = room.room.value
            var upmix = native.channels == 1 && r.on
            var format = if (upmix) native.copy(channels = 2) else native
            var offered = outputs.open(format)
            // an Atmos render and the test song never go past the chain; a pure sink gets the file's own channels
            if (offered?.sink?.pure == true && (song == null || spec.render != null || upmix)) {
                offered.sink.close()
                val again = upmix && song != null && spec.render == null
                upmix = false
                format = native
                offered = if (again) outputs.open(format) else null
            }
            // the sound just left the DAC's driver: it waits for a press of play
            val held = offered?.paused ?: ((outputs as? UsbOutput)?.takeHold() == true)
            val out = libraryMode.guard(offered?.sink ?: TrackSink(format))
            sink = out
            main.post { external(token, offered != null) }
            rate = format.sampleRate.toDouble()
            sound.context.update { it.copy(sampleRate = format.sampleRate.toDouble()) }
            var made: ProcessorChain? = null
            if (!out.pure) {
                val p = Processor(format.sampleRate.toUInt(), format.channels.toUInt())
                made = ProcessorChain(p) { closed -> synchronized(lock) { if (chain === closed) chain = null } }
                synchronized(roomLock) { roomWav = null }
                setRoom(p, r, sound.holdOriginal.value)
                synchronized(lock) {
                    if (this.token == token) {
                        p.apply(sound.levelFor(sound.context.value), APPLY)
                        chain = made
                    }
                }
                labStage(0.0)
            }
            onOutput = OnOutput(token, format, out.pure, offered != null, spec.render != null).takeIf { song != null }
            return Opened(source, out, made, upmix, held)
        } catch (e: Throwable) {
            sink?.close()
            source.close()
            throw e
        }
    }

    /** The loudness lab's gain and filters at the position. Unity while it is off. */
    private fun labStage(rampSec: Double) = synchronized(lock) {
        val c = chain ?: return
        val profile = labProfile
        val settings = sound.settings.value
        val config = activeLoudnessLab(settings)
        if (config == null || profile == null) {
            c.processor.setLab(null, rampSec)
            return
        }
        if (profile !== labHas) {
            labHas = profile
            lab.setProfile(profile)
        }
        val stage = lab.tick(
            LabTick(
                lab = config, timeSec = timeSec, levelDb = sound.live.value.levelDb, flatDb = flatAtDb(settings), sampleRate = rate,
                flat = sound.holdOriginal.value,
            ),
        )
        c.processor.setLab(stage, rampSec)
    }

    override fun setProfile(token: Int, profile: LoudnessProfile?) {
        synchronized(lock) { if (token == this.token) labProfile = profile }
    }

    override fun play() = engine.play()
    override fun pause() = engine.pause()
    override fun seek(timeSec: Double) = engine.seek(timeSec)
    override fun setLoop(loop: Loop?) = engine.setLoop(loop)
    override fun close() {
        plan++
        onOutput = null
        synchronized(lock) {
            chainContext = null
            chain = null
            token = -1
        }
        engine.close()
    }

    override fun opened(token: Int, durationSec: Double, output: String, pure: Boolean, held: Boolean) {
        main.post { listener?.opened(token, durationSec, output, pure, held) }
    }
    override fun position(token: Int, timeSec: Double) {
        if (token == this.token) this.timeSec = timeSec
        main.post { listener?.position(token, timeSec) }
    }
    override fun playing(token: Int) {
        main.post { listener?.playing(token) }
    }
    override fun ended(token: Int) {
        main.post { listener?.ended(token) }
    }
    override fun failed(token: Int, error: Throwable) {
        Log.w("Dreepy", "playback failed", error)
        main.post { listener?.failed(token, error) }
    }
    override fun advanced(token: Int, durationSec: Double) {
        onOutput?.let { onOutput = OnOutput(token, it.format, it.pure, it.external, it.spatial) }
        this.token = token
        timeSec = 0.0
        main.post {
            // the player now publishes this song's level itself
            synchronized(lock) { chainContext = null }
            listener?.advanced(token, durationSec)
        }
    }
    override fun sinkGone(token: Int, timeSec: Double) {
        main.post { listener?.sinkGone(token, timeSec) }
    }
}
