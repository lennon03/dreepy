package app.dreepy.player.library

/**
 * When does listening count as a play: a real share of the song heard (half, or 4 minutes of a long one), once per start
 * (shared/plays.ts). The player feeds [listen] with what it sees and calls `Library.recordPlay` when `played` comes back true.
 */
object PlayCounting {
    data class Listen(val id: Long, val posSec: Double, val atMs: Long, val heardSec: Double, val counted: Boolean)

    /** One look at the player: `posSec` in the song, `atMs` on a wall (or monotonic) clock. */
    data class Sample(val id: Long, val posSec: Double, val atMs: Long, val playing: Boolean, val durationSec: Double)

    data class Step(val state: Listen, /** This is the moment the song counts. */ val played: Boolean)

    fun playAfter(durationSec: Double): Double = minOf(240.0, durationSec / 2)

    fun listen(was: Listen?, s: Sample): Step {
        // from the start again after it counted (repeat one, or pressed again): a new play
        val fresh = was == null || was.id != s.id || (was.counted && s.posSec < 2 && s.posSec < was.posSec - 1)
        var heard = 0.0
        var counted = false
        if (!fresh) {
            heard = was!!.heardSec
            counted = was.counted
            if (s.playing) {
                // only what ran in real time: a seek forward moves the position further than the clock
                val moved = s.posSec - was.posSec
                if (moved > 0 && moved <= (s.atMs - was.atMs) / 1000.0 + 1) heard += moved
            }
        }
        val played = !counted && s.durationSec > 0 && heard >= playAfter(s.durationSec)
        return Step(Listen(s.id, s.posSec, s.atMs, heard, counted || played), played)
    }
}
