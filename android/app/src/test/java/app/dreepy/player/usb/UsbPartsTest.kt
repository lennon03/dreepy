package app.dreepy.player.usb

import java.io.ByteArrayOutputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** An output that keeps what it gets, at most 64 bytes a write. */
internal class FakeOutput : Output {
    val got = ByteArrayOutputStream()
    @Volatile var playing = false
    @Volatile var released = false
    @Volatile var dead = false
    @Volatile var flushes = 0

    @Synchronized override fun play() { playing = true }
    @Synchronized override fun pause() { playing = false }
    @Synchronized override fun flush() { flushes++ }
    @Synchronized override fun write(data: ByteArray, length: Int): Int {
        if (dead) return -1
        if (!playing) return 0
        val n = minOf(length, 64)
        got.write(data, 0, n)
        return n
    }

    @Synchronized fun bytes(): ByteArray = got.toByteArray()
    override fun release() { released = true }
}

internal fun sample(b: ByteArray, i: Int, width: Int): Long {
    var v = 0L
    for (k in 0 until width) v = v or ((b[i * width + k].toLong() and 0xff) shl (8 * k))
    return v shl (64 - 8 * width) shr (64 - 8 * width)
}

internal fun until(what: String, condition: () -> Boolean) {
    val end = System.nanoTime() + 5_000_000_000
    while (!condition()) {
        check(System.nanoTime() < end) { "never: $what" }
        Thread.sleep(5)
    }
}

class PcmTest {
    /** Every file sample as the player hands it over (s / 2^(b-1)): the same number, shifted to the output's width. */
    private fun exact(source: Int, bits: Int) {
        val n = 1 shl source
        val full = (1 shl (source - 1)).toFloat()
        val floats = FloatArray(n) { (it - n / 2) / full }
        val out = ByteArray(n * Pcm.bytes(bits))
        Pcm.convert(floats, n, out, bits)
        for (i in 0 until n) assertEquals("$source into $bits at $i", (i - n / 2).toLong() shl (bits - source), sample(out, i, Pcm.bytes(bits)))
    }

    @Test
    fun everyIntegerSampleGoesOutAsItself() {
        exact(16, 16)
        exact(16, 24)
        exact(16, 32)
        exact(24, 24)
        exact(24, 32)
    }

    @Test
    fun clipsSilencesNanAndKeepsProcessedSamples() {
        val out = ByteArray(64)
        Pcm.convert(floatArrayOf(2f, -2f, Float.NaN, 0.5f, 1000.5f / 32768), 5, out, 24)
        assertEquals(8388607, sample(out, 0, 3))
        assertEquals(-8388608, sample(out, 1, 3))
        assertEquals(0, sample(out, 2, 3))
        assertEquals(4194304, sample(out, 3, 3))
        // processed sound from a 16-bit file keeps more than 16 bits
        assertEquals(1000 * 256 + 128, sample(out, 4, 3))
    }
}

class DacVolumeTest {
    // -127..0 dB in 1 dB steps, in 1/256 dB
    private val v = DacVolume(-127 * 256, 0, 256)

    @Test
    fun aNewDacStartsAtMinus20() {
        assertEquals(-20 * 256, v.snap(DacVolume.NEW_DB))
    }

    @Test
    fun levelsStayInRangeOnTheDacsSteps() {
        assertEquals(0, v.snap(5.0))
        assertEquals(-127 * 256, v.snap(-200.0))
        assertEquals(-20 * 256, v.snap(-20.4))
    }

    @Test
    fun keysAndSliderSteps() {
        assertEquals(-18 * 256, v.step(-20 * 256, 1))
        assertEquals(0, v.step(-256, 1))
        assertEquals(0, v.step(0, 1))
        assertEquals("the keys never raise it going down", -64 * 256, v.step(-64 * 256, -1))
        assertEquals(-100 * 256, v.step(-100 * 256, -1))
        assertEquals(32, v.steps())
        assertEquals(32, v.index(0))
        assertEquals(0, v.at(32))
        assertEquals(-64 * 256, v.at(0))
        assertEquals(-20 * 256, v.at(v.index(-20 * 256)))
    }

    @Test
    fun neverAbove0dB() {
        val loud = DacVolume(-60 * 256, 12 * 256, 128)
        assertEquals(0, loud.snap(12.0))
        assertEquals(0, loud.step(0, 1))
        assertEquals(0.0, loud.topDb(), 0.0)
    }

    @Test
    fun aNarrowRangeWithOddSteps() {
        val narrow = DacVolume(-12 * 256, -256, 384)
        assertEquals(-12 * 256, narrow.snap(DacVolume.NEW_DB))
        assertTrue(narrow.snap(0.0) <= -256)
        assertEquals(narrow.snap(0.0), narrow.at(narrow.steps()))
    }
}

class RingTest {
    @Test
    fun wrapsKeepsOrderAndTakesOnlyWhatFits() {
        val ring = Ring(10)
        val a = byteArrayOf(1, 2, 3, 4, 5, 6, 7)
        val b = ByteArray(10)
        ring.put(a, 7)
        ring.skip(5)
        assertEquals(7, ring.put(a, 7))
        assertEquals(9, ring.size())
        assertEquals(9, ring.peek(b, 10))
        assertArrayEquals(byteArrayOf(6, 7, 1, 2, 3, 4, 5, 6, 7), b.copyOf(9))
        assertEquals(1, ring.put(a, 7))
        assertEquals(0, ring.free())
    }
}

/** 1000 frames a second of 4 bytes: prefill 400 frames, write() waits above 650, room for 2000. */
class StreamTest {
    private class Heard : Stream.Listener {
        @Volatile var gone = false
        @Volatile var routed = true
        override fun gone() { gone = true }
        override fun routed() = routed
    }

    private val fake = FakeOutput()
    private val heard = Heard()
    private val stream = Stream(fake, 1000, 4, heard)
    private val second = ByteArray(1200) { it.toByte() } // 300 frames

    @Test
    fun prefillPauseDrainFlush() {
        stream.play()
        stream.write(second, 1200)
        Thread.sleep(80)
        assertEquals("waits for the prefill", 0, fake.bytes().size)
        stream.pause()
        stream.write(second, 1200)
        Thread.sleep(50)
        assertEquals("nothing goes out while paused", 0, fake.bytes().size)
        assertEquals(600, stream.queued())
        stream.play()
        until("all out") { fake.bytes().size == 2400 }
        val got = fake.bytes()
        for (i in got.indices) assertEquals(second[i % 1200], got[i])
        until("running empty is counted") { stream.starved() == 1 }
        fake.got.reset()
        stream.write(second, 400)
        Thread.sleep(80)
        assertEquals("fills up again after running empty", 0, fake.bytes().size)
        stream.drain()
        until("drained") { fake.bytes().size == 400 }
        assertEquals("a drain is no underrun", 1, stream.starved())
        stream.pause()
        stream.write(second, 1200)
        stream.flush()
        assertEquals(0, stream.queued())
        assertEquals(1, fake.flushes)
        assertFalse(fake.playing)
        assertEquals(0, stream.framesWritten())
        stream.close()
        assertTrue(fake.released)
        assertFalse(stream.write(second, 1200))
    }

    @Test
    fun speedIsMeasuredAgainstTheClockAndSkipsAreCounted() {
        val time = java.util.concurrent.atomic.AtomicLong(1)
        stream.clock = java.util.function.LongSupplier { time.get() }
        stream.play()
        stream.write(ByteArray(2000), 2000) // 500 frames
        until("out") { fake.bytes().size == 2000 }
        assertEquals("not yet measured", 0.0, stream.speed(), 0.0)
        time.addAndGet(1_000_000_000)
        stream.write(ByteArray(2000), 2000)
        until("out") { fake.bytes().size == 4000 }
        time.addAndGet(4_000_000_000)
        val speed = stream.speed()
        assertTrue("some sound over four seconds, far under real time: $speed", speed >= 0 && speed < 1)
        stream.pause()
        assertEquals(0.0, stream.speed(), 0.0)
        stream.write(second, 1200)
        stream.drop()
        assertEquals(300, stream.framesSkipped())
        stream.close()
    }

    @Test
    fun writeTakesEverythingAndNeverBlocksWhilePaused() {
        repeat(8) { assertTrue(stream.write(second, 1200)) }
        assertEquals(2000, stream.queued())
        assertEquals(400, stream.framesDropped())
        stream.close()
    }

    @Test
    fun writeHoldsThePlayerBackWithoutLosingAnything() {
        stream.play()
        repeat(10) { assertTrue(stream.write(second, 1200)) }
        until("all out") { fake.bytes().size == 12_000 }
        assertEquals(0, stream.framesDropped())
        stream.close()
    }

    @Test
    fun nothingIsWrittenOnceTheRouteIsNotTheDac() {
        heard.routed = false // the DAC left: Android would play on the speaker
        stream.play()
        repeat(3) { stream.write(second, 1200) }
        until("gone") { heard.gone }
        assertEquals(0, fake.bytes().size)
        assertFalse(fake.playing)
        assertFalse(stream.write(second, 1200))
        stream.close()
    }
}

class FormatsAndRouteTest {
    private val dac = listOf(16, 24, 32).map { Formats.Format(44100, it) } + Formats.Format(96000, 16)

    @Test
    fun theMostBitsAtTheFilesRate() {
        assertEquals(32, Formats.choose(dac, 44100, 16)!!.bits)
        assertNull("no fewer bits than the file", Formats.choose(dac, 96000, 24))
        assertEquals("This is a 24-bit file, and X takes fewer bits at 96\u00a0kHz", Formats.why(dac, 96000, 24, "X"))
        assertNull(Formats.choose(dac, 88200, 16))
        assertEquals("X does not take 88.2\u00a0kHz", Formats.why(dac, 88200, 16, "X"))
        assertTrue(Formats.why(emptyList(), 44100, 16, "X").startsWith("This phone does not offer"))
    }

    private fun tried(choice: String, needed: Boolean, mixerFails: String?): String {
        val tried = mutableListOf<String>()
        Route.open(choice, needed, { tried += "mixer"; mixerFails }, { why -> tried += "driver($why)"; null })
        return tried.joinToString(",")
    }

    @Test
    fun automaticTriesTheMixerThenTheDriverAndAForcedRouteNeverTheOther() {
        assertEquals("mixer", tried("auto", false, null))
        assertEquals("mixer,driver(no)", tried("auto", false, "no"))
        assertEquals("driver(null)", tried("auto", true, null))
        assertEquals("mixer", tried("mixer", true, "no"))
        assertEquals("driver(null)", tried("usb", false, null))
    }
}

class FollowTest {
    @Test
    fun aLargeRiseOfTheDacDropsWhatWaitsAlsoInSmallSteps() {
        var h: Heard? = null
        var last: Double? = null
        fun move(db: Double?, at: Long, playing: Boolean = true): Boolean {
            val r = heard(h, last, db, playing, at)
            h = r.heard
            last = db
            return r.drop
        }
        assertFalse(move(-40.0, 0))
        assertFalse(move(-38.0, 100))
        assertFalse(move(-36.0, 200))
        assertTrue("6 dB over what waits", move(-34.0, 300))
        assertFalse("what waited has played since", move(-30.0, 5000))
        assertFalse(move(-26.0, 9000))
        assertTrue("paused: it still waits", move(-22.0, 20000, false))
        assertFalse("down never", move(-60.0, 30000))
        assertFalse(move(null, 30100))
        assertFalse(move(0.0, 30200))
    }
}

class PureTest {
    private fun status(bits: Int, sourceBits: Int, confirmed: Boolean) =
        UsbStatus("X", 44100, bits, sourceBits, confirmed, null, null, null, 0, 0, 0, 0)

    @Test
    fun bitPerfectOnlyFor16And24BitFilesTheRouteConfirms() {
        assertTrue(status(24, 16, true).bitPerfect)
        assertTrue(status(24, 24, true).bitPerfect)
        assertFalse(status(24, 16, false).bitPerfect)
        assertFalse(status(32, 32, true).exact)
        assertFalse(status(24, 0, true).exact)
        assertFalse(status(16, 24, true).exact)
    }
}
