package app.dreepy.player.playback

/** A song decoded on demand. All calls from one thread. */
interface PcmSource : AutoCloseable {
    val format: PcmFormat
    val durationSec: Double
    /** The next piece, interleaved float32 little endian in `format`'s channels; may be empty; null at the end. */
    fun read(): ByteArray?
    /** The next `read` starts at `timeSec`. */
    fun seek(timeSec: Double)
}

/** The test song, looping. */
class TestSource(private val rate: Int = 48000) : PcmSource {
    private val samples = testSong(rate)
    private var at = 0
    override val format = PcmFormat(rate, 1, 0)
    override val durationSec = samples.size.toDouble() / rate
    override fun read(): ByteArray {
        val end = minOf(at + 2048, samples.size)
        val out = Pcm.fromFloats(samples, at, end)
        at = if (end == samples.size) 0 else end
        return out
    }
    override fun seek(timeSec: Double) {
        at = (timeSec * rate).toInt().mod(samples.size)
    }
    override fun close() {}
}
