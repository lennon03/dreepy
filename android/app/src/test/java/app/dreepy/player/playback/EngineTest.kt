package app.dreepy.player.playback

import java.io.IOException
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The playback thread with a counting source and a sink that keeps what it gets. */
class EngineTest {
    /** 1000 Hz mono; sample n is n. */
    private class Ramp(private val frames: Int) : PcmSource {
        var at = 0
        override val format = PcmFormat(1000, 1, 0)
        override val durationSec = frames / 1000.0
        override fun read(): ByteArray? {
            if (at >= frames) return null
            val end = minOf(at + 64, frames)
            val out = Pcm.fromFloats(FloatArray(end - at) { (at + it).toFloat() })
            at = end
            return out
        }
        override fun seek(timeSec: Double) { at = Math.round(timeSec * 1000).toInt() }
        override fun close() {}
    }

    private class Sink(private val failAfter: Int = Int.MAX_VALUE) : AudioSink {
        override val format = PcmFormat(1000, 1, 0)
        override val description = "Test"
        override val pure = true
        val got = mutableListOf<Int>()
        private var frames = 0L
        override fun write(pcm: ByteArray, bytes: Int): Boolean {
            if (got.size >= failAfter) return false
            for (i in 0 until bytes / 4) got.add(Pcm.get(pcm, i).toInt())
            frames += bytes / 4
            return true
        }
        override fun start() {}
        override fun pause() {}
        override fun flush() { frames = 0 }
        override fun framesPlayed() = frames
        override fun drain() {}
        override fun close() {}
    }

    private val events = LinkedBlockingQueue<String>()
    private var lastPosition = 0.0
    private val engine = Engine(object : EngineListener {
        override fun opened(token: Int, durationSec: Double, output: String, pure: Boolean, held: Boolean) { events.add("opened") }
        override fun position(token: Int, timeSec: Double) { lastPosition = timeSec }
        override fun ended(token: Int) { events.add("ended") }
        override fun failed(token: Int, error: Throwable) { events.add("failed ${error.message}") }
        override fun sinkGone(token: Int, timeSec: Double) { events.add("gone $timeSec") }
    })

    @After fun quit() = engine.quit()

    private fun waitFor(prefix: String): String {
        while (true) {
            val e = events.poll(5, TimeUnit.SECONDS) ?: error("no $prefix")
            if (e.startsWith(prefix)) return e
        }
    }

    @Test
    fun playsEverySampleFromTheStartPositionAndEnds() {
        val sink = Sink()
        engine.load(1, 0.5, autoplay = true) { Opened(Ramp(1000), sink, null) }
        waitFor("ended")
        assertEquals((500 until 1000).toList(), sink.got)
        assertEquals(1.0, lastPosition, 0.0)
    }

    @Test
    fun anABLoopRepeatsExactly() {
        val sink = Sink(failAfter = 400)
        engine.setLoop(Loop(0.1, 0.2))
        engine.load(1, 0.0, autoplay = true) { Opened(Ramp(1000), sink, null) }
        waitFor("gone")
        val expected = (0 until 200) + (100 until 200) + (100 until 200)
        assertEquals(expected, sink.got.take(400))
    }

    @Test
    fun aGoneSinkSaysWhere() {
        engine.load(1, 0.0, autoplay = true) { Opened(Ramp(1000), Sink(failAfter = 100), null) }
        val at = waitFor("gone").removePrefix("gone ").toDouble()
        assertTrue("$at", at in 0.1..0.15)
    }

    @Test
    fun aHeldSinkWaits() {
        val sink = Sink()
        engine.load(1, 0.0, autoplay = true) { Opened(Ramp(1000), sink, null, held = true) }
        waitFor("opened")
        Thread.sleep(100)
        assertTrue(sink.got.isEmpty())
        engine.play()
        waitFor("ended")
        assertEquals(1000, sink.got.size)
    }

    @Test
    fun aSourceThatCannotOpenFails() {
        engine.load(1, 0.0, autoplay = true) { throw IOException("nope") }
        assertEquals("failed nope", waitFor("failed"))
    }
}
