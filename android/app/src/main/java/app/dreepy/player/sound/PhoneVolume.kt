package app.dreepy.player.sound

import android.os.HandlerThread
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** The phone's media volume, for the volume boost. Only the user's own slider sets it (`set`). */
data class Volume(
    /** False when it could not be read: the boost then counts with `unreadSystemDb`. */
    val available: Boolean,
    /** 0 = full. */
    val db: Double,
    /** 0..1, the share of the volume steps. */
    val scalar: Double,
    val muted: Boolean,
    val minDb: Double,
    val maxDb: Double,
    /** The number of steps of the phone's volume. */
    val steps: Int = 15,
)

class PhoneVolume(context: Context) {
    private val context = context.applicationContext
    private val audio = this.context.getSystemService(AudioManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val state = MutableStateFlow(read())
    val volume: StateFlow<Volume> = state
    private val emit = Runnable { state.value = read() }

    init {
        // not in the SDK, but Android has sent these for every volume and route change for years
        val filter = IntentFilter("android.media.VOLUME_CHANGED_ACTION").apply {
            addAction("android.media.STREAM_MUTE_CHANGED_ACTION")
            addAction("android.media.STREAM_DEVICES_CHANGED_ACTION")
        }
        ContextCompat.registerReceiver(this.context, object : BroadcastReceiver() {
            override fun onReceive(c: Context, i: Intent) = changed()
        }, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        audio.registerAudioDeviceCallback(object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = changed()
            override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = changed()
        }, main)
    }

    /** A new route has its own volume, and Android may not use it yet when it says so: look again a little later. */
    fun changed() {
        // one reading for a burst of changes, as a slider makes them
        main.removeCallbacks(emit)
        main.post(emit)
        main.postDelayed(emit, 500)
    }

    // for a finger on the slider: Android is asked from a thread of its own, and only for where the finger is by now
    private val writer by lazy { Handler(HandlerThread("volume").apply { start() }.looper) }
    @Volatile private var asked = 0
    private val write = Runnable { set(asked) }

    fun ask(index: Int) {
        asked = index
        writer.removeCallbacks(write)
        writer.post(write)
    }

    /** The volume the slider asked for, in Android's steps. */
    fun set(index: Int) {
        try {
            audio.setStreamVolume(AudioManager.STREAM_MUSIC, index.coerceIn(0, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)), 0)
        } catch (_: SecurityException) {
            // "Do not disturb" can refuse; the slider then shows what there is
        }
        state.value = read()
    }

    private fun read(): Volume {
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val index = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
        val device = output()
        val muted = index == 0 || audio.isStreamMute(AudioManager.STREAM_MUSIC)
        val floor = db(1, max, device)
        return Volume(
            available = max > 0,
            db = if (muted) floor else db(index, max, device),
            scalar = if (max > 0) index.toDouble() / max else 0.0,
            muted = muted,
            minDb = floor,
            maxDb = db(max, max, device),
            steps = max,
        )
    }

    private fun db(index: Int, max: Int, device: Int): Double {
        if (Build.VERSION.SDK_INT >= 28) {
            try {
                val db = audio.getStreamVolumeDb(AudioManager.STREAM_MUSIC, index, device)
                if (!db.isNaN() && !db.isInfinite()) return maxOf(db.toDouble(), -100.0)
            } catch (_: IllegalArgumentException) {
                // a device Android has no curve for
            }
        }
        return curve(if (max > 0) 100.0 * index / max else 0.0)
    }

    /** The type of the device that media plays on. */
    private fun output(): Int {
        if (Build.VERSION.SDK_INT >= 33) {
            val media = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build()
            val routed = audio.getAudioDevicesForAttributes(media)
            if (routed.isNotEmpty()) return routed[0].type
        }
        // before Android 13 it cannot be asked: the order Android itself prefers
        val order = intArrayOf(
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE,
        )
        val outputs = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        for (type in order) if (outputs.any { it.type == type }) return type
        return AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
    }

    companion object {
        /** Close to AOSP's default media curve (share of the steps in %, dB). */
        fun curve(at: Double): Double {
            val p = arrayOf(1.0 to -58.0, 20.0 to -40.0, 60.0 to -17.0, 100.0 to 0.0)
            if (at <= p[0].first) return p[0].second
            for (i in 1 until p.size) {
                if (at <= p[i].first) return p[i - 1].second + (p[i].second - p[i - 1].second) * (at - p[i - 1].first) / (p[i].first - p[i - 1].first)
            }
            return 0.0
        }
    }
}
