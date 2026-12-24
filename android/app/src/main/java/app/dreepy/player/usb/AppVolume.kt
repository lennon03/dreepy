package app.dreepy.player.usb

import kotlin.math.floor
import kotlin.math.min
import kotlin.math.pow

/**
 * "DAC at full, volume in Dreepy": the DAC's own control is held at its top and the samples are turned down to the level
 * the user chose. Only the user turns this on. The order keeps it from ever being loud: the samples go down before the DAC
 * goes up, and the DAC goes down again before the samples are let through. `write` sets the DAC and reads it back; false:
 * it did not take it. Levels are 1/256 dB.
 */
internal class AppVolume(private val write: (Int) -> Boolean) {
    /** What the user hears while the DAC is held at full; null: the DAC's own control is in charge. */
    @Volatile
    var heard: Int? = null
        private set
    @Volatile
    private var top = 0

    /** What the samples are multiplied by, never above 1. */
    fun gain(): Double = heard?.let { min(1.0, 10.0.pow((it - top) / 256.0 / 20)) } ?: 1.0

    /** `now`: what the DAC is set to; `full`: its top. Call with nothing streaming. */
    fun hold(now: Int, full: Int): Boolean {
        if (heard != null) return true
        top = full
        heard = min(now, full)
        if (write(full)) return true
        if (write(now)) heard = null // else where the DAC is stays unknown, and the samples stay turned down
        return false
    }

    fun choose(q: Int) {
        if (heard != null) heard = min(q, top)
    }

    /** The DAC goes back to what the user hears. If it does not take that, the samples stay turned down. */
    fun release(): Boolean {
        val level = heard ?: return true
        if (!write(level)) return false
        heard = null
        return true
    }

    /** The DAC is gone, or another one is opened: there is nothing to put back. */
    fun gone() {
        heard = null
    }
}

/**
 * Turns integer PCM (signed, little endian, `bits` wide) down on its way out. A change of level is spread over the piece so
 * it does not click; 16-bit gets dither.
 */
internal class GainOutput(private val inner: Output, private val bits: Int, private val gain: () -> Double) : Output by inner {
    private var scratch = ByteArray(0)
    private var last = gain()
    private val random = java.util.Random(1)

    override fun write(data: ByteArray, length: Int): Int {
        val to = gain()
        if (to == 1.0 && last == 1.0) return inner.write(data, length)
        if (scratch.size < length) scratch = ByteArray(length)
        scale(data, scratch, length, bits, last, to, random)
        val took = inner.write(scratch, length)
        if (took > 0) last += (to - last) * took / length
        return took
    }

    override fun drain() = inner.drain()

    override fun played(): Long = inner.played()
}

/** `length` bytes of `from` into `into`, each sample times a gain that goes from `start` to `end`. */
internal fun scale(from: ByteArray, into: ByteArray, length: Int, bits: Int, start: Double, end: Double, random: java.util.Random) {
    val width = Pcm.bytes(bits)
    val count = length / width
    val max = (1L shl (8 * width - 1)) - 1
    val dither = width == 2
    for (i in 0 until count) {
        val at = i * width
        var sample = from[at + width - 1].toLong() // the top byte carries the sign
        for (b in width - 2 downTo 0) sample = (sample shl 8) or (from[at + b].toLong() and 255)
        var v = sample * (start + (end - start) * i / count)
        if (dither) v += random.nextDouble() - random.nextDouble()
        val q = floor(v + 0.5).toLong().coerceIn(-max - 1, max)
        for (b in 0 until width) into[at + b] = (q shr (8 * b)).toByte()
    }
}
