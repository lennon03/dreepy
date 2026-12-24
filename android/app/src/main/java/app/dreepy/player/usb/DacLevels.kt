package app.dreepy.player.usb

import android.content.Context

/**
 * The volume each DAC was left at. A DAC never seen starts at -20 dB; only what the user chose is remembered, so
 * nothing but the user raises it, and never above 0 dB ([DacVolume.snap]).
 */
class DacLevels(context: Context) {
    private val levels = context.getSharedPreferences("dac-volume", Context.MODE_PRIVATE)

    /** What to set on a DAC that was just claimed. */
    fun start(key: String, volume: DacVolume): Int = volume.snap(levels.getFloat(key, DacVolume.NEW_DB.toFloat()).toDouble())

    /** A level the user chose, as the DAC took it. */
    fun chose(key: String, q: Int) {
        levels.edit().putFloat(key, q / 256f).apply()
    }
}
