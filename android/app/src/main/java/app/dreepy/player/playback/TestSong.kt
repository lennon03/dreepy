package app.dreepy.player.playback

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The built-in test song, made in code (web/core/testsong.ts): a short loop of bass, kick, chords, melody and hi-hat, about
 * -18 dBFS RMS, mono.
 */
fun testSong(sampleRate: Int): FloatArray {
    val beat = 0.5 // seconds, 120 BPM
    val out = FloatArray((sampleRate * beat * 16).roundToInt())
    fun hz(midi: Int) = 440 * 2.0.pow((midi - 69) / 12.0)

    fun add(at: Double, len: Double, amp: Double, decay: Double, wave: (Double) -> Double) {
        val from = (at * sampleRate).roundToInt()
        val n = (len * sampleRate).roundToInt()
        var i = 0
        while (i < n && from + i < out.size) {
            val t = i.toDouble() / sampleRate
            val edge = minOf(1.0, t / 0.005, (len - t) / 0.02) // no clicks
            out[from + i] = (out[from + i] + amp * edge * exp(-decay * t) * wave(t)).toFloat()
            i++
        }
    }
    fun tone(f: Double): (Double) -> Double = { t -> sin(2 * PI * f * t) + 0.35 * sin(4 * PI * f * t) + 0.15 * sin(6 * PI * f * t) }

    var seed = 1L
    fun noise(): Double {
        seed = (seed * 48271) % 2147483647
        return (seed / 2147483647.0) * 2 - 1
    }

    val chords = listOf(listOf(57, 60, 64), listOf(53, 57, 60), listOf(48, 52, 55), listOf(55, 59, 62)) // Am F C G
    val melody = listOf(76, 72, 69, 72, 77, 72, 69, 72, 76, 72, 67, 72, 74, 71, 67, 71)
    chords.forEachIndexed { bar, c ->
        val start = bar * 4 * beat
        for (m in c) add(start, 4 * beat, 0.12, 0.4, tone(hz(m)))
        for (b in 0 until 4) {
            val at = start + b * beat
            add(at, beat * 0.9, 0.3, 3.0, tone(hz(c[0] - 24))) // bass
            add(at, 0.2, 0.6, 18.0) { t -> sin(2 * PI * (45 * t + (80.0 / 30) * (1 - exp(-30 * t)))) } // kick
            var last = 0.0
            add(at + beat / 2, 0.08, 0.12, 50.0) { val x = noise(); val y = x - last; last = x; y } // hat
            add(at, beat, 0.14, 4.0, tone(hz(melody[bar * 4 + b])))
        }
    }
    var sum = 0.0
    var peak = 0.0
    for (v in out) {
        sum += v.toDouble() * v
        peak = maxOf(peak, abs(v.toDouble()))
    }
    val gain = min(10.0.pow(-18.0 / 20) / sqrt(sum / out.size), 0.89 / peak)
    for (i in out.indices) out[i] = (out[i] * gain).toFloat()
    return out
}
