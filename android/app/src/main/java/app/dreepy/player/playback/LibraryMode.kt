package app.dreepy.player.playback

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.Immutable
import androidx.core.content.ContextCompat
import java.util.concurrent.CopyOnWriteArraySet
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Library mode, for a shared room: music never comes out of the phone's speaker, only over Bluetooth, a wire or USB.
 * Anything not known to be one of those counts as a speaker.
 */
@Immutable
data class LibraryModeState(val enabled: Boolean = false, val privateOutput: Boolean = false) {
    /** Nothing may start. */
    val blocked: Boolean get() = enabled && !privateOutput
}

/** The phone's sound outputs, as their `AudioDeviceInfo` types. */
interface OutputDevices {
    fun types(): List<Int>
    /** [changed] whenever the list may have changed; [leaving] when sound may be about to move to the speaker. */
    fun watch(changed: () -> Unit, leaving: () -> Unit)
}

object PrivateOutputs {
    private val TYPES = setOf(
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
        AudioDeviceInfo.TYPE_LINE_ANALOG, AudioDeviceInfo.TYPE_LINE_DIGITAL, AudioDeviceInfo.TYPE_USB_DEVICE,
        AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_ACCESSORY,
        23, // TYPE_HEARING_AID
        26, // TYPE_BLE_HEADSET
        27, // TYPE_BLE_SPEAKER
    )

    fun isPrivate(type: Int) = type in TYPES
}

class LibraryMode(private val prefs: SharedPreferences, private val devices: OutputDevices) {
    constructor(context: Context) : this(context.getSharedPreferences("privacy", Context.MODE_PRIVATE), PhoneOutputs(context))

    private val flow = MutableStateFlow(LibraryModeState(prefs.getBoolean(KEY, false), present()))
    val state: StateFlow<LibraryModeState> = flow
    private val sinks = CopyOnWriteArraySet<GuardedSink>()

    init {
        devices.watch(changed = ::refresh, leaving = { if (flow.value.enabled) sinks.forEach(GuardedSink::cut) })
    }

    private fun present() = devices.types().any(PrivateOutputs::isPrivate)

    fun setEnabled(on: Boolean) {
        prefs.edit().putBoolean(KEY, on).apply()
        flow.value = LibraryModeState(on, present())
        if (flow.value.blocked) sinks.forEach(GuardedSink::cut)
    }

    fun refresh() {
        flow.value = flow.value.copy(privateOutput = present())
        if (flow.value.blocked) sinks.forEach(GuardedSink::cut)
    }

    /** [sink] under this rule. */
    fun guard(sink: AudioSink): AudioSink = GuardedSink(sink, this).also { sinks += it }

    internal fun gone(sink: GuardedSink) {
        sinks -= sink
    }

    companion object {
        const val NOTICE = "Library mode: connect headphones or Bluetooth to play"
        private const val KEY = "libraryMode"
    }
}

/**
 * The check in the audio path: before every piece that is written the route is looked at, and the sink is muted until it is
 * known to be private. A speaker, or a route Android does not tell within a second, ends the sink.
 */
class GuardedSink(private val inner: AudioSink, private val mode: LibraryMode) : AudioSink by inner {
    private var unknownFrames = 0L
    @Volatile private var muted = false

    private fun silence(on: Boolean) {
        if (muted == on) return
        muted = on
        inner.mute(on)
    }

    override fun start() {
        val s = mode.state.value
        if (s.blocked) return silence(true)
        // silent until the route is known; a sink that cannot reach the speaker needs no look
        if (s.enabled && inner.canReachSpeaker) silence(inner.routedType()?.let(PrivateOutputs::isPrivate) != true) else silence(false)
        inner.start()
    }

    override fun write(pcm: ByteArray, bytes: Int): Boolean {
        val s = mode.state.value
        if (!s.enabled) {
            silence(false)
            return inner.write(pcm, bytes)
        }
        if (s.blocked) {
            cut()
            return false
        }
        if (inner.canReachSpeaker) {
            val type = inner.routedType()
            if (type == null) {
                silence(true)
                unknownFrames += bytes / 4 / format.channels
                if (unknownFrames > format.sampleRate) {
                    cut()
                    return false
                }
            } else if (PrivateOutputs.isPrivate(type)) {
                unknownFrames = 0
                silence(false)
            } else {
                cut()
                return false
            }
        }
        return inner.write(pcm, bytes)
    }

    /** At once, from any thread. */
    fun cut() {
        if (!inner.canReachSpeaker) return
        silence(true)
        runCatching { inner.pause() }
    }

    override fun drain() {
        // a drain plays out what is buffered
        if (mode.state.value.blocked) cut() else inner.drain()
    }

    override fun close() {
        mode.gone(this)
        inner.close()
    }
}

/** Android's outputs, watched for leaving headphones. */
class PhoneOutputs(context: Context) : OutputDevices {
    private val context = context.applicationContext
    private val audio = this.context.getSystemService(AudioManager::class.java)

    override fun types(): List<Int> = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map { it.type }

    override fun watch(changed: () -> Unit, leaving: () -> Unit) {
        val main = Handler(Looper.getMainLooper())
        audio.registerAudioDeviceCallback(object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = changed()
            override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) {
                if (removed.any { it.isSink && PrivateOutputs.isPrivate(it.type) }) leaving()
                changed()
            }
        }, main)
        // sent before Android moves the sound to the speaker
        ContextCompat.registerReceiver(context, object : BroadcastReceiver() {
            override fun onReceive(c: Context, i: Intent) = leaving()
        }, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED)
    }
}
