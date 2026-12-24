package app.dreepy.player.playback

import app.dreepy.core.LoudnessProfile
import app.dreepy.core.TrackLevel
import app.dreepy.player.library.Song

/** The loudness lab as it applies now (shared/loudness/config.ts `activeLab`). */
enum class Lab { NONE, ISO_STATIC, DYNAMIC, HYBRID }

/** What the rules ask the core (and the head models) for. */
interface Rules {
    /** The render that plays: the setting, or stereo while its head model is not there. */
    fun playRender(mode: String): String
    fun spatialGain(gainDb: Double?, measuredIn: String?, render: String): Double
    fun needsSpatialGain(gainDb: Double?, measuredIn: String?, render: String): Boolean
    fun headroomPeakDb(peakDb: Double?, labGain: Boolean, convolution: Boolean, multichannel: Boolean): Double
}

/** What a song was loaded with. It stays until the next load: the gain never changes while a song plays. */
data class Frozen(val songId: Long, val level: TrackLevel, val peakDb: Double?, val multichannel: Boolean, val render: String?) {
    val binaural get() = render != null && render != "stereo"
}

object Gains {
    const val REFERENCE_LUFS = -18.0

    fun freeze(song: Song, rules: Rules, render: String?): Frozen {
        if (song.spatial && render != null) {
            val gain = rules.spatialGain(song.trackGainDb, song.spatialRender, render)
            // the peak of an Atmos song is only that of the render it was measured in
            val counts = song.trackGainDb != null && song.spatialRender == render
            return Frozen(song.id, TrackLevel(gain, null), if (counts) song.peakDb else null, false, render)
        }
        // no gain: both null, the core's fixed gain for songs that could not be measured applies
        return Frozen(song.id, TrackLevel(song.trackGainDb, song.loudnessLufs), song.peakDb, (song.channels ?: 2) > 2, null)
    }

    /** Iso-static and up: the lab's ISO-weighted loudness stands in for the measured one. */
    fun labLevel(frozen: Frozen, lab: Lab, profile: LoudnessProfile?): TrackLevel {
        val iso = profile?.isoLufs
        if (lab == Lab.NONE || iso == null || !(iso > -70)) return frozen.level
        return TrackLevel(Math.round((REFERENCE_LUFS - iso) * 100) / 100.0, iso)
    }

    /** The peak headroom is kept for, dBFS. */
    fun peak(frozen: Frozen, rules: Rules, lab: Lab, convolution: Boolean): Double = rules.headroomPeakDb(
        frozen.peakDb,
        lab == Lab.DYNAMIC || lab == Lab.HYBRID,
        convolution && !frozen.binaural,
        frozen.multichannel,
    )
}

/** When listening counts as a play (shared/plays.ts). */
class PlayCounter {
    private var id = 0L
    private var pos = 0.0
    private var at = 0L
    private var heard = 0.0
    private var counted = false
    private var fresh = true

    /** `now`: ms. True at the moment the song counts. */
    fun look(songId: Long, position: Double, now: Long, playing: Boolean, durationSec: Double): Boolean {
        val again = fresh || id != songId || (counted && position < 2 && position < pos - 1)
        if (again) {
            fresh = false
            id = songId
            heard = 0.0
            counted = false
        } else if (playing) {
            // only what ran in real time: a seek forward moves the position further than the clock
            val moved = position - pos
            if (moved > 0 && moved <= (now - at) / 1000.0 + 1) heard += moved
        }
        pos = position
        at = now
        if (counted || durationSec <= 0 || heard < minOf(240.0, durationSec / 2)) return false
        counted = true
        return true
    }
}
