package app.dreepy.player.sound

import android.content.Context
import android.util.AtomicFile
import android.util.Log
import app.dreepy.core.LevelInput
import app.dreepy.core.MathResult
import app.dreepy.core.Settings
import app.dreepy.core.TrackLevel
import app.dreepy.core.combinedResponseDb
import app.dreepy.core.computeLevel
import app.dreepy.core.forkBuiltin
import app.dreepy.core.logFreqs
import app.dreepy.core.originalLevel
import app.dreepy.core.settingsFromJson
import app.dreepy.core.settingsToJson
import app.dreepy.core.switchCutDb
import app.dreepy.core.unreadSystemDb
import app.dreepy.player.playback.UsbLevel
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Android's host volume limit: the phone's volume is never cut by the app. */
private const val VOLUME_WARN_LIMIT = 100.0
private val FREQS by lazy { logFreqs(96u, 20.0, 20000.0) }

/** What the player knows about the song, for the level math. */
data class PlayContext(
    /** Null when nothing is loaded. */
    val track: TrackLevel? = null,
    val sampleRate: Double = 48000.0,
    /** The peak headroom is kept for (`headroomPeakDb`), dBFS. */
    val peakDb: Double = 0.0,
    /** The loudness lab's hybrid mode stands in for the volume groups. */
    val labEq: Boolean = false,
)

/**
 * The sound settings (the core's `Settings`, stored as its JSON) and what the chain does now (`live`). Everything that
 * edits the sound goes through `update`; the player applies `live` to its processor, the screens draw it.
 */
class SoundStore(context: Context, private val scope: CoroutineScope, private val phone: PhoneVolume, private val usb: StateFlow<UsbLevel>) {
    private val file = AtomicFile(File(context.filesDir, "settings.json"))
    private val stored = MutableStateFlow(load())
    val settings: StateFlow<Settings> = stored
    val volume: StateFlow<Volume> = phone.volume

    val context = MutableStateFlow(PlayContext())
    /** Set by ear: fixed group boosts by group id replace the volume curve while not null. */
    val boostOverride = MutableStateFlow<Map<String, Double>?>(null)
    /** "Hold for original": no boost and no equalizer, never louder. */
    val holdOriginal = MutableStateFlow(false)
    /** While a marker or the loud volume is measured the volume cap is left out. */
    val measuring = MutableStateFlow(false)
    private val prefs = context.getSharedPreferences("sound", Context.MODE_PRIVATE)
    private val follow = MutableStateFlow(prefs.getBoolean("followPhone", true))
    /** Off: the boost does not follow the phone's volume, it follows the app's own slider (as when it cannot be read). */
    val followPhone: StateFlow<Boolean> = follow

    private data class Now(val volume: Volume, val usb: UsbLevel, val context: PlayContext, val override: Map<String, Double>?, val flags: Triple<Boolean, Boolean, Boolean>)

    private val now = combine(phone.volume, usb, this.context, boostOverride, combine(holdOriginal, measuring, follow, ::Triple), ::Now)

    /** What the chain does now. */
    val live: StateFlow<MathResult> = combine(stored, now) { s, n -> compute(s, n) }
        .stateIn(scope, SharingStarted.Eagerly, compute(stored.value, Now(phone.volume.value, usb.value, this.context.value, null, Triple(false, false, follow.value))))

    private var saveJob: Job? = null

    /** What the chain does for `of`, at once (`live` follows a moment later): a new song's gain is set before its first sample. */
    fun levelFor(of: PlayContext): MathResult =
        compute(stored.value, Now(phone.volume.value, usb.value, of, boostOverride.value, Triple(holdOriginal.value, measuring.value, follow.value)))

    private fun compute(settings: Settings, n: Now): MathResult {
        val readable = n.flags.third && n.volume.available && !n.usb.active
        val percent = Math.round(n.volume.scalar * 100).toInt()
        val result = computeLevel(
            LevelInput(
                settings = if (n.context.labEq) settings.copy(volumeEqEnabled = false) else settings,
                systemVolumeDb = if (readable) n.volume.db else unreadSystemDb(settings),
                track = n.context.track,
                sampleRate = n.context.sampleRate,
                silent = readable && !n.volume.muted && percent > settings.volumeWarnPercent,
                peakDb = n.context.peakDb,
                noCap = n.flags.second,
                dacDb = n.usb.dacDb,
                boostOverride = n.override,
            )
        )
        return if (n.flags.first) originalLevel(result) else result
    }

    fun setFollowPhone(on: Boolean) {
        prefs.edit().putBoolean("followPhone", on).apply()
        follow.value = on
    }

    /** Edit the settings. An edit of the built-in profile's sound moves to a new profile. */
    fun update(change: (Settings) -> Settings) {
        stored.update { forkBuiltin(change(it), "p" + System.currentTimeMillis().toString(36)) }
        save()
    }

    /** Switch, add, duplicate or remove a profile: never a blast (`switchCutDb` comes off the app's volume). */
    fun changeProfile(change: (Settings) -> Settings) {
        stored.update { from ->
            val to = change(from)
            to.copy(playerVolumeDb = to.playerVolumeDb + switchCutDb(from, to, live.value.capCutDb))
        }
        save()
    }

    /**
     * A change from the paired computer. Nobody at the phone asked for it just now, so at no frequency does it come out
     * louder than before: what it would add is taken off the app's volume.
     */
    fun changeRemote(change: (Settings) -> Settings) {
        stored.update { from ->
            val changed = forkBuiltin(change(from), "p" + System.currentTimeMillis().toString(36))
            var to = changed.copy(playerVolumeDb = changed.playerVolumeDb + switchCutDb(from, changed, live.value.capCutDb))
            // in steps: while the volume cap or the clip protection holds the level, the first decibels change nothing
            var steps = 0
            var louder = louderBy(from, to)
            while (louder > 0.01 && to.playerVolumeDb > -60 && steps++ < 40) {
                to = to.copy(playerVolumeDb = (to.playerVolumeDb - maxOf(louder, 0.5)).coerceAtLeast(-60.0))
                louder = louderBy(from, to)
            }
            // where even that does not do it, nothing changes
            if (louder > 0.05 && to.playerVolumeDb > -60) from else to
        }
        save()
    }

    /** The most `to` is above `from` at any frequency now, dB: the level and the equalizer together. */
    fun louderBy(from: Settings, to: Settings): Double {
        val n = Now(phone.volume.value, usb.value, context.value, boostOverride.value, Triple(holdOriginal.value, measuring.value, follow.value))
        fun response(s: Settings): List<Double> {
            val r = compute(s, n)
            val eq = combinedResponseDb(r.fixed + r.groups.flatMap { it.filters }, FREQS, n.context.sampleRate)
            return eq.map { it + r.finalLevelDb }
        }
        return response(to).zip(response(from)).maxOf { (a, b) -> a - b }
    }

    /** An imported file replaces everything. */
    fun replace(next: Settings) {
        stored.value = next
        save()
    }

    private fun load(): Settings {
        val json = try {
            file.readFully().decodeToString()
        } catch (_: java.io.IOException) {
            ""
        }
        return settingsFromJson(json, VOLUME_WARN_LIMIT)
    }

    private fun save() {
        saveJob?.cancel()
        saveJob = scope.launch {
            delay(300)
            flush()
        }
    }

    /** Writes now (the app goes to the background). */
    fun flush() {
        saveJob?.cancel()
        saveJob = null
        val json = settingsToJson(stored.value)
        scope.launch(Dispatchers.IO) { write(json) }
    }

    @Synchronized
    private fun write(json: String) {
        var out: java.io.FileOutputStream? = null
        try {
            out = file.startWrite()
            out.write(json.encodeToByteArray())
            file.finishWrite(out)
        } catch (e: java.io.IOException) {
            out?.let(file::failWrite)
            Log.w("Dreepy", "settings not saved", e)
        }
    }
}
