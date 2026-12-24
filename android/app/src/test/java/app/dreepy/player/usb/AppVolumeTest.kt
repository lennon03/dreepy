package app.dreepy.player.usb

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** "DAC at full, volume in Dreepy": it must never be louder than what was chosen, at any step. */
class AppVolumeTest {
    private var dac = -20 * 256
    private var takes = true
    private val gainAtWrite = ArrayList<Double>()
    private lateinit var app: AppVolume

    /** What reaches the ear, in dB below full: the DAC's level and the samples' gain together. */
    private fun heardDb() = dac / 256.0 + 20 * Math.log10(app.gain())

    private fun make() {
        app = AppVolume { q ->
            gainAtWrite.add(app.gain())
            if (takes) dac = q
            takes
        }
    }

    @Test
    fun theSamplesGoDownBeforeTheDacGoesUp() {
        make()
        assertTrue(app.hold(dac, 0))
        assertEquals(0, dac)
        assertEquals("already turned down when the DAC was raised", 0.1, gainAtWrite.single(), 1e-9)
        assertEquals(-20.0, heardDb(), 1e-9)
        app.choose(-30 * 256)
        assertEquals(-30.0, heardDb(), 1e-9)
        app.choose(6 * 256) // never above the DAC's full
        assertEquals(0.0, heardDb(), 1e-9)
    }

    @Test
    fun theDacGoesDownBeforeTheSamplesAreLetThrough() {
        make()
        app.hold(dac, 0)
        app.choose(-26 * 256)
        gainAtWrite.clear()
        assertTrue(app.release())
        assertEquals(-26 * 256, dac)
        assertTrue("still turned down while the DAC was lowered", gainAtWrite.single() < 1.0)
        assertEquals(1.0, app.gain(), 0.0)
        assertNull(app.heard)
    }

    @Test
    fun aDacThatDoesNotTakeItStaysQuiet() {
        make()
        takes = false
        assertFalse(app.hold(dac, 0))
        // where the DAC is stays unknown: turned down as if it were at full
        assertEquals(0.1, app.gain(), 1e-9)
        takes = true
        app.hold(dac, 0)
        takes = false
        assertFalse(app.release())
        assertTrue(app.gain() < 1.0)
    }

    private fun samples16(vararg v: Int) = ByteBuffer.allocate(v.size * 2).order(ByteOrder.LITTLE_ENDIAN).also { b -> v.forEach { b.putShort(it.toShort()) } }.array()

    @Test
    fun samplesAreScaledAtEveryWidth() {
        val random = java.util.Random(1)
        for (bits in listOf(24, 32)) {
            val width = Pcm.bytes(bits)
            val values = longArrayOf(1000000, -1000000, 0, 2)
            val from = ByteArray(values.size * width) { (values[it / width] shr (8 * (it % width))).toByte() }
            val into = ByteArray(from.size)
            scale(from, into, from.size, bits, 0.5, 0.5, random)
            val want = ByteArray(from.size) { (longArrayOf(500000, -500000, 0, 1)[it / width] shr (8 * (it % width))).toByte() }
            assertArrayEquals("$bits bits", want, into)
        }
        val into = ByteArray(8)
        scale(samples16(20000, -20000, 30000, -32768), into, 8, 16, 0.5, 0.5, random)
        val got = ByteBuffer.wrap(into).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
        for ((i, want) in listOf(10000, -10000, 15000, -16384).withIndex()) assertTrue("dither is one step at most", Math.abs(got.get(i) - want) <= 1)
    }
}
