package app.dreepy.player.usb

import android.content.Context

/**
 * The volume each DAC was left at. A DAC never seen starts at -20 dB; only what the user chose is remembered, so
 * nothing but the user raises it, and never above 0 dB ([DacVolume.snap]).
 */
class DacLevels(context: Context) {
    private val levels = context.getSharedPreferences("dac-volume", Context.MODE_PRIVATE)

    /** The dB a DAC is to start at, known before its range is: what the user left it at, else -20. */
    fun wanted(key: String): Double = minOf(0.0, levels.getFloat(key, DacVolume.NEW_DB.toFloat()).toDouble())

    /** What to set on a DAC that was just claimed. */
    fun start(key: String, volume: DacVolume): Int = volume.snap(wanted(key))

    /** A level the user chose, as the DAC took it. */
    fun chose(key: String, q: Int) {
        levels.edit().putFloat(key, q / 256f).apply()
    }
}
