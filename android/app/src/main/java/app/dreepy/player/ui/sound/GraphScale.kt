package app.dreepy.player.ui.sound

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// The pure rules of the graphs (web/eq/graphScale.ts): the dB scale of "by volume", which marker names fit under an axis,
// and how a boost is written.

data class DbScale(val low: Double, val top: Double, val step: Double)

/** 0 to +12 dB, whatever the boost; 15, 20 or 30 (then tens) only when a boost is larger. Below 0 only for cuts. */
fun dbScale(values: List<Double>): DbScale {
    val v = values.filter { it.isFinite() }
    val top0 = max(0.0, v.maxOrNull() ?: 0.0)
    val bottom = min(0.0, v.minOrNull() ?: 0.0)
    val top = listOf(12.0, 15.0, 20.0, 30.0).firstOrNull { top0 <= it + 0.05 } ?: (ceil(top0 / 10) * 10)
    val step = if (top == 12.0) 3.0 else if (top >= 30) 10.0 else 5.0
    return DbScale(if (bottom < -0.05) -ceil((-bottom - 0.05) / step) * step else 0.0, top, step)
}

/** A tick of the dB axis, with a real minus sign. */
fun dbTick(v: Double): String {
    val n = trimNumber(abs(v), 1)
    return if (v > 0) "+$n" else if (v < 0) "−$n" else "0"
}

/** A boost as written above the graphs: "+9.7", "−2.0", "0". */
fun signed(v: Double): String =
    if (!v.isFinite()) "-" else if (abs(v) < 0.05) "0" else (if (v > 0) "+" else "−") + fixed(abs(v), 1)

data class FittedName(val i: Int, val text: String, val x: Float, val row: Int)

data class NameMark(val name: String, val at: Float)

/**
 * Which marker names are written under an axis: at most two rows, centred under their place and kept between `left` and
 * `right`. The current marker's goes first, then the loudest, the quietest and the others. `marks` are quietest first;
 * `charWidth` is half a character, as 3.35 in the web's 12 px text.
 */
fun fitNames(marks: List<NameMark>, current: Int, left: Float, right: Float, cut: Int, charWidth: Float = 3.35f): List<FittedName> {
    val order = (listOf(current, marks.size - 1, 0) + marks.indices.toList()).filter { it in marks.indices }.distinct()
    data class Put(val name: FittedName, val half: Float)
    val put = mutableListOf<Put>()
    for (i in order) {
        val m = marks[i]
        val text = if (m.name.length > cut) m.name.take(cut - 1) + "…" else m.name
        val half = text.length * charWidth + charWidth * 2 / 3.35f
        val x = min(right - half, max(left + half, m.at))
        val row = listOf(0, 1).firstOrNull { r -> put.all { it.name.row != r || abs(it.name.x - x) > it.half + half + 8 * charWidth / 3.35f } }
        if (row != null) put += Put(FittedName(i, text, x, row), half)
    }
    return put.map { it.name }.sortedBy { it.i }
}

/** The marker last passed going up (-1 below the quietest). `dbs` are quietest first. */
fun passedMark(dbs: List<Double>, db: Double): Int = dbs.indexOfLast { db >= it - 0.05 }

fun nameCut(widthDp: Float): Int = if (widthDp < 400) 16 else 24

fun niceStep(span: Double, target: Int = 5): Double {
    val raw = span / target
    val mag = Math.pow(10.0, kotlin.math.floor(kotlin.math.log10(raw)))
    val n = raw / mag
    return (if (n < 1.5) 1.0 else if (n < 3.5) 2.0 else if (n < 7.5) 5.0 else 10.0) * mag
}

/** `x` to `d` places, without "-0". */
fun fixed(x: Double, d: Int = 2): String =
    if (!x.isFinite()) "-" else String.format(java.util.Locale.getDefault(), "%.${d}f", if (abs(x) < 0.005) 0.0 else x)

/** At most `d` places, no trailing zeros. */
fun trimNumber(x: Double, d: Int = 2): String {
    val s = fixed(x, d)
    val point = java.text.DecimalFormatSymbols.getInstance().decimalSeparator
    return if (point in s) s.trimEnd(java.text.DecimalFormatSymbols.getInstance().zeroDigit).trimEnd(point) else s
}

fun sgn(x: Double, d: Int = 1): String = (if (x > 0) "+" else "") + fixed(x, d)
fun formatDb(g: Double): String = (if (g > 0) "+" else "") + trimNumber(if (abs(g) < 0.05) 0.0 else g, 1) + "\u00a0dB"
fun formatHz(f: Double): String = if (f >= 1000) "${trimNumber(f / 1000, 2)}\u00a0kHz" else "${f.roundToInt()}\u00a0Hz"
