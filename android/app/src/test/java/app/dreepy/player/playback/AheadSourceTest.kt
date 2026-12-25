package app.dreepy.player.playback

import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

private const val RATE = 8000

/** Stereo whose every sample is its frame number, so what comes out says where it was read from. */
private class Ramp(private val frames: Int, private val step: Int) : PcmSource {
    private var at = 0
    var closed = false
    override val format = PcmFormat(RATE, 2, 0)
    override val durationSec = frames.toDouble() / RATE

    override fun read(): ByteArray? {
        if (at >= frames) return null
        val n = minOf(step, frames - at)
        val out = ByteBuffer.allocate(n * 8).order(ByteOrder.LITTLE_ENDIAN)
        repeat(n) {
            out.putFloat(at.toFloat())
            out.putFloat(at.toFloat())
            at++
        }
        return out.array()
    }

    override fun seek(timeSec: Double) {
        at = minOf(frames, Math.round(timeSec * RATE).toInt())
    }

    override fun close() {
        closed = true
    }
}

class AheadSourceTest {
    private fun all(source: PcmSource): FloatArray {
        val out = ArrayList<Float>()
        while (true) {
            val pcm = source.read() ?: break
            val f = ByteBuffer.wrap(pcm).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            for (i in 0 until f.limit() step 2) out.add(f[i])
        }
        return out.toFloatArray()
    }

    private fun ramp(from: Int, to: Int) = FloatArray(to - from) { (from + it).toFloat() }

    @Test
    fun givesTheWholeSongInOrderWithAnyNumberOfWorkers() {
        // lengths: shorter than a piece, exactly two, ending within the fade, and several pieces
        for (frames in listOf(100, RATE * 2, RATE * 2 + 100, RATE * 9 + 1234)) {
            for (workers in 1..3) {
                val source = AheadSource(workers, { Ramp(frames, 700) }, pieceSec = 1, ahead = 4)
                assertArrayEquals("$frames frames, $workers workers", ramp(0, frames), all(source), 0.01f)
                source.close()
            }
        }
    }

    @Test
    fun seeksAndReadsOnFromThere() {
        val opened = ArrayList<Ramp>()
        val source = AheadSource(3, { Ramp(RATE * 6, 700).also(opened::add) }, pieceSec = 1, ahead = 4)
        source.read()
        source.seek(2.5)
        val rest = all(source)
        assertEquals(RATE * 6 - 20000, rest.size)
        assertArrayEquals(ramp(20000, RATE * 6), rest, 0.01f)
        source.seek(0.0)
        assertEquals(RATE * 6, all(source).size)
        source.close()
        assertEquals(3, opened.count { it.closed })
    }
}
