package app.dreepy.player.usb

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CoroutineDispatcher
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.atomic.AtomicBoolean
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import app.dreepy.player.playback.AudioSink
import app.dreepy.player.playback.OpenedSink
import app.dreepy.player.playback.PcmFormat
import app.dreepy.player.playback.Player
import app.dreepy.player.playback.RemoteVolume
import app.dreepy.player.playback.UsbLevel
import app.dreepy.player.playback.UsbOutput
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * The player's sound on a USB DAC without Android resampling, mixing or turning it down: Android 14's bit-perfect mixer,
 * else Dreepy's own USB driver. Never loud by itself: switching into it, a DAC arriving and one leaving leave the song
 * paused, a chosen DAC is never replaced, and the DAC's volume is only ever raised by the user.
 *
 * [open] and the sinks run on the playback thread, everything else on the main thread; `lock` guards the state. The
 * player is only called from the main thread and never under the lock.
 */
class UsbOutputImpl internal constructor(
    context: Context,
    private val scope: CoroutineScope,
    private val mixer: MixerRoute,
    /** Where the DAC's volume is written. Unconfined: there and then, as the tests want it. */
    private val writer: CoroutineDispatcher = Dispatchers.Unconfined,
    driverFactory: (DacDriver.Events) -> DacDriver,
) : UsbOutput {
    constructor(context: Context, scope: CoroutineScope) :
        this(context, scope, AndroidMixer(context.applicationContext), Dispatchers.IO.limitedParallelism(1), { UpstreamDriver(context.applicationContext, it) })

    private val context = context.applicationContext
    private val prefs = this.context.getSharedPreferences("usb", Context.MODE_PRIVATE)
    private val main = Handler(Looper.getMainLooper())
    private val lock = Any()
    private var player: Player? = null

    /** The open stream: Android's mixer (`mixer`) or our driver. */
    private class Session(
        val stream: Stream,
        val mixer: MixerStream?,
        val deviceId: Int,
        val name: String,
        val rate: Int,
        val bits: Int,
    ) {
        var sourceBits = 0
        var owner: Sink? = null
    }

    private var session: Session? = null
    /** A DAC that needed our driver keeps it until unplugged: Android's mixer would play it at another level. */
    private var needed: String? = null
    /** While Android's audio comes and goes because we took or gave back the DAC, that is not a DAC plugged or pulled. */
    private var quietUntil = 0L
    private var opening = false
    private var held = false
    /** The rate our driver last set the DAC to. */
    private var driverRate = 0
    private var followed: Heard? = null

    private val state = MutableStateFlow(
        UsbUi(
            on = prefs.getBoolean("on", false),
            device = prefs.getString("device", null),
            follow = prefs.getBoolean("follow", false),
            route = RouteChoice.entries.firstOrNull { it.id == prefs.getString("route", null) } ?: RouteChoice.AUTO,
            pure = prefs.getBoolean("pure", false),
            full = prefs.getBoolean("full", false),
            preampDb = DacGain.preamp(prefs.getFloat("preamp", 0f).toDouble()),
            limit = DacGain.limit(prefs.getInt("limit", 100)),
            steps = prefs.getInt("steps", DEFAULT_STEPS).takeIf { it in STEP_CHOICES } ?: DEFAULT_STEPS,
        ),
    )
    val ui: StateFlow<UsbUi> = state
    private val levelState = MutableStateFlow(UsbLevel())
    override val level: StateFlow<UsbLevel> = levelState
    private val remote = MutableStateFlow<RemoteVolume?>(null)
    override val remoteVolume: StateFlow<RemoteVolume?> = remote

    private val driver: DacDriver = driverFactory(object : DacDriver.Events {
        override fun attached() = devicesChanged()

        override fun detached(ours: Boolean) {
            synchronized(lock) {
                quietUntil = 0
                if (needed != null && driver.dacs().none { sameDac(needed, it.name) }) needed = null
            }
            if (ours) lost("The DAC was unplugged") // also with nothing playing
            devicesChanged()
        }

        override fun allowed() = devicesChanged()
    })

    init {
        val audio = this.context.getSystemService(AudioManager::class.java)
        audio.registerAudioDeviceCallback(object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) {
                if (added.any(::isUsbOutput) && !synchronized(lock) { ours() }) devicesChanged()
            }

            override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) {
                if (synchronized(lock) { session?.mixer != null && removed.any { it.id == session?.deviceId } }) {
                    lost("The DAC was unplugged")
                }
                if (removed.any(::isUsbOutput) && !synchronized(lock) { ours() }) devicesChanged()
            }
        }, main)
        // sent before Android moves the sound elsewhere: stop at once. Our driver sends to the DAC or nowhere.
        ContextCompat.registerReceiver(this.context, object : BroadcastReceiver() {
            override fun onReceive(c: Context, i: Intent) {
                synchronized(lock) { if (!ours()) session?.stream?.pause() }
            }
        }, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun attach(player: Player) {
        this.player = player
    }

    /** The sound is on our driver, or just left it. */
    private fun ours() = driver.isOpen || SystemClock.elapsedRealtime() < quietUntil

    // ---------- each song (playback thread) ----------

    override fun open(format: PcmFormat): OpenedSink? = synchronized(lock) {
        opening = true
        try {
            held = false
            // asked before the routes are tried: trying one closes the stream
            val driven = session?.let { it.mixer == null } == true
            val now = state.value
            if (!now.on) return normal(driven, null)
            if (format.channels > 2) return normal(driven, "A ${format.channels}-channel file: the DAC gets stereo only")
            val wanted = now.device
            val needs = needed != null && (wanted == null || sameDac(wanted, needed))
            val reason = try {
                Route.open(
                    now.route.id,
                    needs,
                    { tryMixer(wanted, format) },
                    { why -> tryDriver(wanted, format, why) },
                )
            } catch (e: RuntimeException) {
                Log.w("Dreepy", "USB output not opened", e)
                "Android could not open the DAC: ${e.message}"
            }
            val s = session
            if (reason != null || s == null) {
                val ask = now.route != RouteChoice.MIXER && driver.problem() == null &&
                    driver.find(wanted)?.let { !driver.permitted(it) } == true
                return normal(driven, reason, ask)
            }
            s.sourceBits = format.bits
            gain = DacGain.factor(now.preampDb, now.limit, dacMoves())
            val sink = Sink(s, format, now.pure)
            s.owner = sink
            state.value = state.value.copy(active = true, note = null, needsPermission = false)
            publish()
            OpenedSink(sink, paused = false)
        } finally {
            opening = false
        }
    }

    /**
     * The song plays the normal way, and why. Coming off our own driver it waits for a press of play: Android has to
     * take the DAC back (till then the sound would come out of the speaker), and the phone's volume counts again.
     */
    private fun normal(driven: Boolean, reason: String?, needsPermission: Boolean = false): OpenedSink? {
        closeAll()
        state.value = state.value.copy(note = reason, needsPermission = needsPermission)
        if (driven) {
            held = true
            main.post { player?.pause() }
        }
        return null
    }

    /** True once after [open] said null because the sound just left the driver: the song must load paused. */
    override fun takeHold(): Boolean = synchronized(lock) { held.also { held = false } }

    private fun tryMixer(wanted: String?, format: PcmFormat): String? {
        if (mixer.sdk < 34) return "Android's bit-perfect mixer needs Android 14 or newer"
        // a chosen DAC that is not there is never replaced by another one
        val device = mixer.devices().firstOrNull { wanted == null || sameDac(wanted, it.name) }
            ?: return if (wanted == null) "No USB DAC is connected" else "$wanted is not connected"
        val chosen = Formats.choose(device.formats, format.sampleRate, format.bits)
            ?: return Formats.why(device.formats, format.sampleRate, format.bits, device.name)
        session?.let {
            // the next song in the same format goes on on the same stream
            if (it.mixer != null && it.deviceId == device.id && it.rate == chosen.rate && it.bits == chosen.bits && it.stream.alive()) {
                return null
            }
        }
        closeAll()
        val opened = mixer.open(device, chosen)
        val stream = opened.stream ?: return opened.reason
        session = session(stream.output, stream, device.id, device.name, chosen)
        return null
    }

    private fun tryDriver(wanted: String?, format: PcmFormat, mixerWhy: String?): String? {
        driver.problem()?.let { return if (mixerWhy == null) it else "$mixerWhy. $it" }
        val dac = driver.find(wanted) ?: return if (wanted == null) "No USB DAC is connected" else "$wanted is not connected"
        if (!driver.permitted(dac)) {
            val also = if (mixerWhy == null) "" else " ($mixerWhy)"
            return "Dreepy's own USB driver needs your permission to use ${dac.name}$also"
        }
        session?.let {
            if (it.mixer == null && driver.holds(dac) && it.rate == format.sampleRate && it.stream.alive()) {
                if (Formats.choose(driver.formats(), format.sampleRate, format.bits)?.bits == it.bits) return null
            }
        }
        closeStream()
        quietUntil = SystemClock.elapsedRealtime() + 3000
        // some DACs say yes to a new rate and go on at the old one, which plays the song too fast: a change of rate
        // starts from a fresh claim
        if (driver.holds(dac) && driverRate != format.sampleRate) driver.close()
        driver.open(dac)?.let { return it }
        val formats = driver.formats()
        val chosen = Formats.choose(formats, format.sampleRate, format.bits) ?: return if (formats.isEmpty()) {
            "${driver.name} offers no stereo format the driver can send"
        } else {
            Formats.why(formats, format.sampleRate, format.bits, driver.name)
        }
        driver.configure(format.sampleRate, chosen.bits)?.let { return "${driver.name}: $it" }
        driverRate = format.sampleRate
        session = session(driver.output(format.sampleRate, chosen.bits), null, dac.id, driver.name, chosen)
        needed = driver.name
        return null
    }

    private fun session(out: Output, mixer: MixerStream?, deviceId: Int, name: String, format: Formats.Format): Session {
        lateinit var made: Session
        val stream = Stream(out, format.rate, 2 * Pcm.bytes(format.bits), object : Stream.Listener {
            override fun gone() {
                val instead = driver.wrongRate()?.takeIf { mixer == null }
                val why = if (instead == null) "The sound could no longer go to the DAC"
                else "The DAC stayed at ${Formats.khz(instead)} for a ${Formats.khz(format.rate)} song, so Dreepy stopped"
                main.post { if (synchronized(lock) { session === made }) lost(why) }
            }

            override fun routed() = mixer?.routed() ?: true // our driver: there is nowhere else it could go
        })
        made = Session(stream, mixer, deviceId, name, format.rate, format.bits)
        return made
    }

    /** The DAC's preamp and limit as one factor; read by the playback thread. */
    @Volatile private var gain = 1f
    /** The loudest sample lately handed to the DAC's stream, 1 being full; falls off so it tells of now. */
    @Volatile private var peak = 0f

    private inner class Sink(private val of: Session, override val format: PcmFormat, override val pure: Boolean) : AudioSink {
        override val description =
            "USB: ${of.name}, " + if (of.mixer != null) "Android's bit-perfect mixer route" else "Dreepy's USB driver"
        private var floats = FloatArray(0)
        private var pcm = ByteArray(0)
        /** The stream's frames that are not this sink's: the last song's, still waiting when it started. */
        private var base = of.stream.framesPlayed() + of.stream.queued()

        private val mine get() = of.owner === this

        // our driver sends to the DAC or nowhere; Android's mixer route could fall back to the speaker
        override val canReachSpeaker = of.mixer != null
        override fun routedType(): Int = if (of.mixer?.routed() != false) AudioDeviceInfo.TYPE_USB_DEVICE else AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
        override fun mute(on: Boolean) {
            if (on && mine) of.stream.pause()
        }

        override fun write(pcm: ByteArray, bytes: Int): Boolean {
            if (!mine) return false
            val count = bytes / 4
            val mono = format.channels == 1
            val out = if (mono) 2 * count else count
            if (floats.size < out) floats = FloatArray(out)
            if (this.pcm.size < out * 4) this.pcm = ByteArray(out * 4)
            ByteBuffer.wrap(pcm, 0, count * 4).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(floats, 0, count)
            if (mono) for (i in count - 1 downTo 0) {
                floats[2 * i + 1] = floats[i]
                floats[2 * i] = floats[i]
            }
            val by = gain
            if (by != 1f) for (i in 0 until out) floats[i] *= by
            var top = peak * .9f
            for (i in 0 until out) top = maxOf(top, kotlin.math.abs(floats[i]))
            peak = top
            return of.stream.write(this.pcm, Pcm.convert(floats, out, this.pcm, of.bits))
        }

        override fun start() {
            if (mine) of.stream.play()
        }

        override fun pause() {
            if (mine) of.stream.pause()
        }

        override fun flush() {
            if (!mine) return
            of.stream.flush()
            base = 0
        }

        override fun framesPlayed(): Long = maxOf(0, of.stream.framesPlayed() - base)

        override fun drain() {
            if (!mine || !of.stream.playing()) return
            of.stream.drain()
            val end = SystemClock.elapsedRealtime() + 3000
            while (of.stream.alive() && of.stream.playing() &&
                (of.stream.queued() > 0 || of.stream.framesPlayed() < of.stream.framesWritten()) &&
                SystemClock.elapsedRealtime() < end
            ) {
                Thread.sleep(10)
            }
        }

        override fun close() = synchronized(lock) {
            if (mine && session === of) {
                closeStream()
                publish()
            }
        }
    }

    // ---------- closing ----------

    private fun closeStream() {
        val was = session ?: return
        session = null
        was.stream.close()
        was.mixer?.close()
    }

    /** The stream, and our claim on the DAC: Android gets it back. */
    private fun closeAll() {
        closeStream()
        if (driver.isOpen) {
            driver.close()
            quietUntil = SystemClock.elapsedRealtime() + 3000
        }
        state.value = state.value.copy(active = false, needsPermission = false)
        publish()
    }

    /** Main thread. */
    private fun lost(reason: String) {
        if (synchronized(lock) { session == null && !driver.isOpen }) return
        player?.pause() // never on to the speaker
        synchronized(lock) {
            closeAll()
            state.value = state.value.copy(note = reason)
        }
        player?.reopenOutput()
    }

    // ---------- the level and the DAC's volume ----------

    /** Under the lock: what the app sees of the DAC now. */
    private fun publish() {
        val active = state.value.active
        val volume = driver.volume()
        // over the ceiling (a new limit, or a level left from before one): down to it, never up
        val top = volume?.let { ceiling(it) }
        cap = top ?: Int.MAX_VALUE
        if (top != null && driver.level() > top) driver.choose(top)
        gain = DacGain.factor(state.value.preampDb, state.value.limit, dacMoves())
        val q = driver.level()
        val db = if (state.value.follow && active && session?.mixer == null && volume != null) q / 256.0 else null
        val before = levelState.value.dacDb
        if (db != before) {
            val r = heard(followed, before, db, session?.stream?.playing() == true, SystemClock.elapsedRealtime())
            followed = r.heard
            if (r.drop) session?.stream?.drop()
        }
        levelState.value = UsbLevel(active, db)
        val steps = state.value.steps
        remote.value = if (volume == null) null else remote.value?.takeIf { it is Remote && it.volume === volume && it.q == q && it.steps == steps }
            ?: Remote(volume, q, steps)
        state.value = state.value.copy(status = status())
    }

    /** A new one for each level, so whoever watches the flow hears of it. */
    private inner class Remote(val volume: DacVolume, val q: Int, val steps: Int) : RemoteVolume {
        private val marks = volume.`in`(steps)
        override val max get() = marks.steps()
        override fun current() = marks.index(target())
        override fun set(index: Int) {
            if (driver.volume() === volume) ask(marks.at(index))
        }
        override fun step(direction: Int) {
            if (driver.volume() === volume) ask(marks.step(target(), direction))
        }
    }

    // Writing the DAC's volume takes USB transfers that block, so nothing on screen waits for one and none takes the
    // lock: what was asked for last is kept here and written by one writer, and what it had not got to yet is skipped.
    private class Ask(val q: Int)

    private val asked = AtomicReference<Ask?>(null)
    private val writing = AtomicBoolean(false)

    /** The limit on the DAC's volume as last worked out, for readers that take no lock. */
    @Volatile private var cap = Int.MAX_VALUE

    /** Where the DAC is, or is on its way to. */
    private fun target() = asked.get()?.q ?: driver.level()

    private fun ask(q: Int) {
        asked.set(Ask(minOf(q, cap)))
        send()
    }

    private fun send() {
        if (!writing.compareAndSet(false, true)) return
        scope.launch(writer) {
            try {
                while (true) {
                    val next = asked.get() ?: break
                    synchronized(lock) { if (driver.volume() != null) chosen(next.q) }
                    asked.compareAndSet(next, null)
                }
            } finally {
                writing.set(false)
            }
            if (asked.get() != null) send()
        }
    }

    /** The DAC's volume is what plays the sound's level: our driver, a volume control, and not "DAC at full". */
    private fun dacMoves() = session?.mixer == null && driver.volume() != null && !state.value.full

    /** The limit on the DAC's volume; null where the samples carry it instead. */
    private fun ceiling(volume: DacVolume): Int? =
        if (dacMoves() && state.value.limit < 100) volume.snap(DacGain.ceilingDb(state.value.limit)) else null

    private fun chosen(asked: Int) {
        val q = driver.volume()?.let { ceiling(it) }?.let { minOf(it, asked) } ?: asked
        driver.choose(q)
        publish()
    }

    override fun volumeKey(direction: Int): Boolean {
        val volume = driver.volume() ?: return false
        ask(volume.`in`(state.value.steps).step(target(), direction))
        return true
    }

    /** The settings' slider. */
    fun setDacVolume(db: Double) {
        driver.volume()?.let { ask(it.snap(db)) }
    }

    // ---------- the settings ----------

    private fun change(next: (UsbUi) -> UsbUi) = synchronized(lock) {
        state.value = next(state.value)
        val now = state.value
        prefs.edit().putBoolean("on", now.on).putString("device", now.device).putBoolean("follow", now.follow)
            .putString("route", now.route.id).putBoolean("pure", now.pure).putBoolean("full", now.full)
            .putFloat("preamp", now.preampDb.toFloat()).putInt("limit", now.limit).putInt("steps", now.steps).apply()
    }

    fun setOn(on: Boolean) {
        player?.pause()
        change { it.copy(on = on, note = if (on) it.note else null) }
        if (!on) release()
        player?.reopenOutput() // loads paused: nothing gets louder by itself
        if (on) {
            refresh()
            askIfNeeded()
        }
    }

    /** Another way to the DAC: stop, give the DAC back, load again paused. */
    fun setRoute(route: RouteChoice): Job? {
        change { it.copy(route = route) }
        if (!state.value.on) return null
        val driven = synchronized(lock) { session?.let { it.mixer == null } == true }
        player?.pause()
        release()
        return scope.launch {
            if (driven) delay(1500) // Android needs a moment to have the DAC back before its mixer can take it
            player?.reopenOutput()
            askIfNeeded()
        }
    }

    fun setDac(name: String?) {
        change { it.copy(device = name) }
        if (!state.value.on) return
        player?.pause()
        release()
        player?.reopenOutput()
        askIfNeeded()
    }

    /** Both ways stop first: the processed sound and the bare file must not follow each other while playing. */
    fun setPure(pure: Boolean) {
        if (state.value.on) player?.pause()
        change { it.copy(pure = pure) }
        if (state.value.on) player?.reopenOutput() // what waits was made the other way
    }

    /** "DAC at full, volume in Dreepy". The DAC is let go first, at the level that was heard, so nothing jumps. */
    fun setFull(full: Boolean) {
        if (state.value.on) player?.pause()
        release()
        synchronized(lock) { driver.holdFull(full) }
        change { it.copy(full = full) }
        if (state.value.on) player?.reopenOutput()
    }

    fun setDacPreamp(db: Double) = synchronized(lock) {
        change { it.copy(preampDb = DacGain.preamp(db)) }
        publish()
    }

    fun setDacLimit(percent: Int) = synchronized(lock) {
        change { it.copy(limit = DacGain.limit(percent)) }
        scope.launch(writer) { synchronized(lock) { publish() } }
    }

    fun setDacSteps(steps: Int) = synchronized(lock) {
        change { it.copy(steps = steps) }
        publish()
    }

    fun setFollow(follow: Boolean) = synchronized(lock) {
        change { it.copy(follow = follow) }
        publish()
    }

    /** The user switched it off or chose another way, so the next song starts at Android's mixer again. */
    private fun release() = synchronized(lock) {
        closeAll()
        needed = null
    }

    /** Android's USB permission, for our own driver. */
    fun allow() = synchronized(lock) {
        if (driver.problem() == null) {
            driver.find(state.value.device)?.let { if (!driver.permitted(it)) driver.ask(it) }
        }
    }

    // the tap that switched it on (or chose the DAC or route) is one Android's question can come from; not asked where
    // the mixer is meant to take it
    private fun askIfNeeded() {
        val now = state.value
        if (now.route == RouteChoice.MIXER) return
        val mixes = now.devices.any { (now.device == null || sameDac(now.device, it.name)) && it.formats.isNotEmpty() }
        if (now.route == RouteChoice.DRIVER || !mixes) allow()
    }

    // ---------- what there is ----------

    /** The driver's figures this moment, for Diagnostics. */
    fun live(): DriverStats? = synchronized(lock) { session?.takeIf { it.mixer == null }?.let { driver.stats() } }

    /** The peak of what is being sent, in dBFS; null for silence. */
    fun sentPeakDb(): Double? = peak.takeIf { it > 0 }?.let { 20 * kotlin.math.log10(it.toDouble()) }

    /** Looks at the DACs again. */
    fun refresh() = synchronized(lock) {
        val driverProblem = driver.problem()
        val listed = mixer.devices()
        // a DAC our driver holds is gone from Android's list
        val others = driver.dacs().filter { d -> listed.none { sameDac(it.name, d.name) } }.map { MixerDevice(-1, it.name, emptyList()) }
        state.value = state.value.copy(
            sdk = mixer.sdk,
            devices = listed + others,
            driverProblem = driverProblem,
            problem = if (mixer.sdk < 34) driverProblem else null,
        )
        publish()
    }

    /** A DAC arrived or left, or may be used now: a song playing the normal way moves to it, paused. */
    private fun devicesChanged() {
        refresh()
        val now = state.value
        val there = now.devices.any { now.device == null || sameDac(now.device, it.name) }
        if (now.on && !now.active && !synchronized(lock) { opening } && there && now.problem == null) {
            player?.pause()
            player?.reopenOutput()
        }
    }

    private fun status(): UsbStatus? {
        val s = session ?: return null
        val stats = if (s.mixer == null) driver.stats() else null
        val volume = driver.volume()?.takeIf { s.mixer == null }
        return UsbStatus(
            device = s.name,
            rate = s.rate,
            bits = s.bits,
            sourceBits = s.sourceBits,
            // claimed only with the DAC's word for the rate and transfers that went out, or with Android's on both counts
            confirmed = s.mixer?.confirmed() ?: (stats!!.rateConfirmed && stats.transfers > 0),
            mixer = s.mixer?.figures(),
            driver = stats,
            volume = volume?.let { DacDb(driver.level() / 256.0, it.bottomDb(), it.topDb()) },
            starved = s.stream.starved(),
            dropped = s.stream.framesDropped(),
            written = s.stream.framesWritten(),
            queued = s.stream.queued(),
            turnedDown = gain != 1f || (s.mixer == null && driver.turnsDown()),
            skipped = s.stream.framesSkipped(),
            speed = s.stream.speed(),
        )
    }
}
