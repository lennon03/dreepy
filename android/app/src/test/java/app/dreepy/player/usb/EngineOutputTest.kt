package app.dreepy.player.usb

import com.bitperfect.usbbridge.nativebridge.StreamTelemetry
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** 1000 frames a second of 4 bytes: at most 185 frames held; the engine starts at 150. */
class EngineOutputTest {
    private class FakeEngine : DacEngine {
        val pushed = ByteArrayOutputStream()
        var held = 0
        var armed = true
        var prepares = 0
        var stops = 0
        var feedback = 0

        override fun prepare(rate: Int, bits: Int): String? {
            prepares++
            armed = true
            return null
        }

        override fun push(frames: ByteBuffer, count: Int, code: Int): Int {
            assertEquals(1, code)
            val data = ByteArray(count * 4)
            frames.duplicate().apply { flip() }.get(data)
            pushed.write(data)
            held += count
            return data.size
        }

        override fun telemetry() = StreamTelemetry(
            captureMode = armed, capturePrefilling = held < 150, bufferedMs = held.toDouble(),
            streaming = feedback > 0, usingFeedback = feedback > 0, feedbackHz = feedback,
        )

        override fun stop() {
            stops++
            armed = false
            held = 0
        }
    }

    private val engine = FakeEngine()
    private val output = EngineOutput(engine, 1000, 16)
    private val song = ByteArray(2000) { (it % 251).toByte() } // 500 frames

    @Test
    fun keepsTheEngineBetweenItsMarks() {
        assertEquals(185 * 4, output.write(song, song.size))
        assertEquals("full", 0, output.write(song, 4))
        engine.held = 100
        assertEquals(85 * 4, output.write(song, song.size))
        assertEquals(270 - 185L, output.played())
    }

    @Test
    fun aPauseStopsAtOnceAndGivesBackWhatWasNotHeard() {
        output.write(song, 400)
        engine.held = 40 // 60 frames have played
        output.pause()
        assertEquals(1, engine.stops)
        assertEquals(60, output.played())
        assertEquals(0, output.write(song, 4))
        engine.pushed.reset()
        output.play()
        assertEquals(1, engine.prepares)
        output.write(ByteArray(4), 4) // the replay goes first
        assertArrayEquals(song.copyOfRange(240, 400), engine.pushed.toByteArray())
        assertEquals(4, output.write(ByteArray(4), 4))
    }

    @Test
    fun aShortSongIsFilledUpWithSilenceSoItStarts() {
        output.write(song, 200) // 50 frames: below the start mark
        repeat(20) { output.drain() }
        assertTrue(engine.held >= 150)
        assertEquals("none of the silence counts as played", 0, output.played())
    }

    @Test
    fun aStreamThatGaveUpIsGoneAndAFlushForgets() {
        output.write(song, 400)
        engine.armed = false
        assertEquals(-1, output.write(song, 4))
        output.flush()
        assertEquals(0, output.played())
    }

    @Test
    fun aDacThatStaysAtAnotherRateIsStopped() {
        var told = 0
        val wary = EngineOutput(engine, 1000, 16) { told = it }
        engine.feedback = 1088 // a 48 kHz clock under a 44.1 kHz song, to scale
        var sent = 0
        repeat(20) {
            engine.held = 0
            val n = wary.write(song, song.size)
            if (n > 0) sent += n / 4
        }
        assertEquals(-1, wary.write(song, song.size))
        assertEquals(1088, told)
        assertTrue("about a second was tried first: $sent frames", sent in 1000..1500)
    }

    @Test
    fun aDacClockThatIsOnlySlightlyOffPlaysOn() {
        engine.feedback = 1001
        repeat(20) {
            engine.held = 0
            assertTrue(output.write(song, song.size) > 0)
        }
    }

}
