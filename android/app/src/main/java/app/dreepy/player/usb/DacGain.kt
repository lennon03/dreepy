package app.dreepy.player.usb

import kotlin.math.pow

/**
 * The DAC's own preamp and volume limit. Both only ever take away. The limit is a ceiling on the DAC's volume where
 * Dreepy can move it, and the same number of dB taken off the samples where it cannot.
 */
object DacGain {
    const val PREAMP_MIN = -30.0
    const val LIMIT_MIN = 20

    fun preamp(db: Double): Double = if (db.isNaN()) 0.0 else db.coerceIn(PREAMP_MIN, 0.0)

    fun limit(percent: Int): Int = percent.coerceIn(LIMIT_MIN, 100)

    /** The loudest the DAC may be set, in dB. */
    fun ceilingDb(percent: Int): Double = -64.0 * (100 - limit(percent)) / 100

    /** What the samples are multiplied by. `dacMoves`: the ceiling is held by the DAC's own volume. */
    fun factor(preampDb: Double, percent: Int, dacMoves: Boolean): Float {
        val db = preamp(preampDb) + if (dacMoves) 0.0 else ceilingDb(percent)
        return if (db == 0.0) 1f else 10.0.pow(db / 20).toFloat()
    }
}
