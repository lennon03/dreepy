package app.dreepy.player.ui.common

import java.util.Locale
import java.text.NumberFormat

/** "3:07", "1:02:03". */
fun fmtTime(sec: Double): String {
    val s = if (sec.isFinite() && sec > 0) sec.toLong() else 0L
    val h = s / 3600
    val m = (s % 3600) / 60
    val r = s % 60
    return if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, r) else String.format(Locale.US, "%d:%02d", m, r)
}

fun plural(n: Int, word: String): String = "${NumberFormat.getIntegerInstance().format(n)} $word${if (n == 1) "" else "s"}"

/** 44100 -> "44.1", 96000 -> "96". */
fun khz(rate: Int): String = if (rate % 1000 == 0) (rate / 1000).toString() else String.format(Locale.getDefault(), "%.1f", rate / 1000.0)
