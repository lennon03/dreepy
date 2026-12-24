package app.dreepy.player.ui.theatre

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

// The colour behind theatre mode (web/player/theatre/color.ts, from Hummingbird). Pure; colours are 0..1.
private const val BUCKETS = 24

/** Pixels grouped by hue, weighted by how colourful they are; the heaviest group's average, or the plain average of a grey picture. */
fun dominantColor(argb: IntArray): FloatArray? {
    val sums = Array(BUCKETS) { DoubleArray(4) } // weight, r, g, b
    val plain = DoubleArray(4)
    var colorful = 0.0
    for (p in argb) {
        if ((p ushr 24) < 128) continue
        val r = (p shr 16 and 255) / 255.0
        val g = (p shr 8 and 255) / 255.0
        val b = (p and 255) / 255.0
        plain[0] += 1.0; plain[1] += r; plain[2] += g; plain[3] += b
        val hi = max(r, max(g, b))
        val lo = min(r, min(g, b))
        val chroma = hi - lo
        if (chroma < .08) continue
        val hue = (if (hi == r) ((g - b) / chroma).mod(6.0) else if (hi == g) (b - r) / chroma + 2 else (r - g) / chroma + 4) / 6
        val weight = chroma * max(.2, 1 - abs(hi + lo - 1)) // near-black and near-white say little about the art
        colorful += weight
        val s = sums[min(BUCKETS - 1, (hue * BUCKETS).toInt())]
        s[0] += weight; s[1] += r * weight; s[2] += g * weight; s[3] += b * weight
    }
    if (plain[0] == 0.0) return null
    // smoothed across neighbouring hues, so a gradient is not split between two groups
    fun around(i: Int) = sums[(i + BUCKETS - 1) % BUCKETS][0] * .5 + sums[i][0] + sums[(i + 1) % BUCKETS][0] * .5
    var at = 0
    for (i in 1 until BUCKETS) if (around(i) >= around(at)) at = i
    val s = sums[at]
    val from = if (s[0] > 0 && colorful / plain[0] > .02) s else plain
    return floatArrayOf((from[1] / from[0]).toFloat(), (from[2] / from[0]).toFloat(), (from[3] / from[0]).toFloat())
}

/** A deep shade so light text stays readable: hue (degrees), saturation at most .55, lightness .13 to .24. */
fun toneOf(c: FloatArray): FloatArray {
    val (r, g, b) = c
    val hi = max(r, max(g, b))
    val lo = min(r, min(g, b))
    val d = hi - lo
    val l = (hi + lo) / 2
    val s = if (d == 0f) 0f else d / (1 - abs(2 * l - 1))
    val h = if (d == 0f) 0f else (if (hi == r) ((g - b) / d + 6) % 6 else if (hi == g) (b - r) / d + 2 else (r - g) / d + 4) * 60
    return floatArrayOf(h, min(s, .55f), l.coerceIn(.13f, .24f))
}
