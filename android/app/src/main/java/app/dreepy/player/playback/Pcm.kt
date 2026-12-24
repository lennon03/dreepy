package app.dreepy.player.playback

/**
 * Decoder output (little endian, the encoding MediaCodec names) to the player's float32 little endian, sample for sample: an integer
 * sample s of depth b becomes s / 2^(b-1), which a float holds exactly up to 24 bits (32-bit files lose the rest).
 */
object Pcm {
    enum class Encoding(val bytes: Int) { U8(1), S16(2), S24(3), S32(4), F32(4) }

    fun toFloat(src: ByteArray, length: Int, encoding: Encoding): ByteArray {
        val samples = length / encoding.bytes
        if (encoding == Encoding.F32) return src.copyOf(samples * 4)
        val out = ByteArray(samples * 4)
        for (i in 0 until samples) {
            val at = i * encoding.bytes
            val v = when (encoding) {
                Encoding.U8 -> ((src[at].toInt() and 255) - 128) / 128f
                Encoding.S16 -> ((src[at].toInt() and 255) or (src[at + 1].toInt() shl 8)).toShort() / 32768f
                Encoding.S24 -> (((src[at].toInt() and 255) shl 8 or ((src[at + 1].toInt() and 255) shl 16) or (src[at + 2].toInt() shl 24)) shr 8) / 8388608f
                else -> (int(src, at)) / 2147483648f
            }
            put(out, i, v)
        }
        return out
    }

    private fun int(b: ByteArray, at: Int): Int =
        (b[at].toInt() and 255) or ((b[at + 1].toInt() and 255) shl 8) or ((b[at + 2].toInt() and 255) shl 16) or (b[at + 3].toInt() shl 24)

    fun put(out: ByteArray, sample: Int, v: Float) {
        val bits = v.toRawBits()
        val at = sample * 4
        out[at] = bits.toByte()
        out[at + 1] = (bits shr 8).toByte()
        out[at + 2] = (bits shr 16).toByte()
        out[at + 3] = (bits ushr 24).toByte()
    }

    fun get(b: ByteArray, sample: Int): Float = Float.fromBits(int(b, sample * 4))

    fun fromFloats(samples: FloatArray, from: Int = 0, to: Int = samples.size): ByteArray {
        val out = ByteArray((to - from) * 4)
        for (i in from until to) put(out, i - from, samples[i])
        return out
    }

    /** A mono stream on both sides (heard in both ears, as the convolution and the loudness meter need it). */
    fun monoToStereo(mono: ByteArray): ByteArray {
        val out = ByteArray(mono.size * 2)
        for (i in 0 until mono.size / 4) {
            System.arraycopy(mono, i * 4, out, i * 8, 4)
            System.arraycopy(mono, i * 4, out, i * 8 + 4, 4)
        }
        return out
    }
}
