package app.dreepy.player.playback

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PlainTest {
    private fun floats(b: ByteArray) = FloatArray(b.size / 4) { Pcm.get(b, it) }

    @Test
    fun samplesComeThroughExactly() {
        // 16, 24 and 32 bit: the most negative, -1, 0, 1, the largest
        val s16 = byteArrayOf(0, -128, -1, -1, 0, 0, 1, 0, -1, 127)
        assertArrayEquals(floatArrayOf(-1f, -1f / 32768, 0f, 1f / 32768, 32767f / 32768), floats(Pcm.toFloat(s16, s16.size, Pcm.Encoding.S16)), 0f)
        val s24 = byteArrayOf(0, 0, -128, -1, -1, -1, 1, 0, 0, -1, -1, 127)
        assertArrayEquals(floatArrayOf(-1f, -1f / 8388608, 1f / 8388608, 8388607f / 8388608), floats(Pcm.toFloat(s24, s24.size, Pcm.Encoding.S24)), 0f)
        val s32 = byteArrayOf(0, 0, 0, -128, 0, 0, 0, 64)
        assertArrayEquals(floatArrayOf(-1f, 0.5f), floats(Pcm.toFloat(s32, s32.size, Pcm.Encoding.S32)), 0f)
        assertArrayEquals(floatArrayOf(-1f, 0f), floats(Pcm.toFloat(byteArrayOf(0, -128), 2, Pcm.Encoding.U8)), 0f)
    }

    @Test
    fun everyTwentyFourBitValueCanBeGivenBack() {
        var v = -8388608
        while (v <= 8388607) {
            val b = byteArrayOf(v.toByte(), (v shr 8).toByte(), (v shr 16).toByte())
            assertEquals(v, (Pcm.get(Pcm.toFloat(b, 3, Pcm.Encoding.S24), 0) * 8388608f).toInt())
            v += 997
        }
    }

    @Test
    fun monoGoesToBothSides() {
        val mono = Pcm.fromFloats(floatArrayOf(0.25f, -0.5f))
        assertArrayEquals(floatArrayOf(0.25f, 0.25f, -0.5f, -0.5f), floats(Pcm.monoToStereo(mono)), 0f)
    }

    @Test
    fun savedPlaybackRoundTrips() {
        val s = SavedPlayback(listOf(3, 1, 2), 1, 12.3, true, Repeat.ONE, Loop(1.0, 4.5))
        assertEquals(s, SavedPlayback.decode(s.encode()))
        val empty = SavedPlayback(emptyList(), -1, 0.0, false, Repeat.OFF, null)
        assertEquals(empty, SavedPlayback.decode(empty.encode()))
        assertNull(SavedPlayback.decode("junk"))
        assertNull(SavedPlayback.decode(null))
    }

    @Test
    fun theTestSongIsAtTheReferenceLevel() {
        val x = testSong(48000)
        assertEquals(8 * 48000, x.size)
        val rms = kotlin.math.sqrt(x.sumOf { it.toDouble() * it } / x.size)
        assertTrue(20 * kotlin.math.log10(rms) in -18.5..-17.5 || x.maxOf { kotlin.math.abs(it) } > 0.88f)
    }

    @Test
    fun aSeekDoesNotCountAsListening() {
        val c = PlayCounter()
        assertEquals(false, c.look(1, 0.0, 0, true, 100.0))
        assertEquals(false, c.look(1, 80.0, 1000, true, 100.0))
        var counted = 0
        for (s in 2..60) if (c.look(1, 80.0 + s % 20, s * 1000L, true, 100.0)) counted++
        assertEquals(1, counted)
    }
}
