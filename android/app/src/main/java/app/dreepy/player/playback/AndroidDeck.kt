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
import app.dreepy.player.sound.Room
import app.dreepy.player.sound.RoomStore
import app.dreepy.player.sound.SoundStore
import java.io.IOException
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
) : Deck, EngineListener {
    private val context = context.applicationContext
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

    init {
        // any change of what the chain does: the level for what plays now is taken, never a stale one
        scope.launch { sound.live.collect { withChain { it.processor.apply(sound.levelFor(sound.context.value), APPLY) } } }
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

    override fun load(token: Int, spec: LoadSpec) {
        synchronized(lock) {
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
            spec.render != null -> atmosSource(context, heads, song, spec.render)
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
            val out = offered?.sink ?: TrackSink(format)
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
        synchronized(lock) {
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
    override fun sinkGone(token: Int, timeSec: Double) {
        main.post { listener?.sinkGone(token, timeSec) }
    }
}
