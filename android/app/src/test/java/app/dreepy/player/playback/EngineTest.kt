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
    private class Ramp(private val frames: Int, rate: Int = 1000, private val first: Int = 0) : PcmSource {
        var at = 0
        override val format = PcmFormat(rate, 1, 0)
        override val durationSec = frames / 1000.0
        override fun read(): ByteArray? {
            if (at >= frames) return null
            val end = minOf(at + 64, frames)
            val out = Pcm.fromFloats(FloatArray(end - at) { (first + at + it).toFloat() })
            at = end
            return out
        }
        override fun seek(timeSec: Double) { at = Math.round(timeSec * 1000).toInt() }
        override fun close() {}
    }

    /** `lag`: frames written that have not left the sink yet (a drain plays them out). */
    private class Sink(private val failAfter: Int = Int.MAX_VALUE, private val lag: Int = 0) : AudioSink {
        override val format = PcmFormat(1000, 1, 0)
        override val description = "Test"
        override val pure = true
        val got = mutableListOf<Int>()
        private var frames = 0L
        /** Writing stops here until `goOn`, so a test can get a word in at a known place. */
        var holdAt = Int.MAX_VALUE
        val goOn = java.util.concurrent.CountDownLatch(1)
        override fun write(pcm: ByteArray, bytes: Int): Boolean {
            if (got.size >= failAfter) return false
            if (got.size >= holdAt) goOn.await(5, TimeUnit.SECONDS)
            for (i in 0 until bytes / 4) got.add(Pcm.get(pcm, i).toInt())
            frames += bytes / 4
            return true
        }
        override fun start() {}
        override fun pause() {}
        override fun flush() { frames = 0; drained = false }
        private var drained = false
        override fun framesPlayed() = if (drained) frames else maxOf(0, frames - lag)
        override fun drain() { drained = true }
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
        override fun advanced(token: Int, durationSec: Double) { events.add("advanced $token $durationSec") }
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

    private fun loadWithNext(sink: Sink, next: Ramp, switched: MutableList<Int> = mutableListOf(), reverted: MutableList<Int> = mutableListOf()) {
        engine.load(1, 0.0, autoplay = false) { Opened(Ramp(500), sink, null) }
        engine.prepare(1, Next(2, next, false, switch = { switched.add(sink.got.size) }, revert = { reverted.add(sink.got.size) }))
    }

    @Test
    fun theNextSongFollowsOnTheSameSinkAndItsLevelIsTakenBeforeItsFirstSample() {
        val sink = Sink()
        val switched = mutableListOf<Int>()
        loadWithNext(sink, Ramp(300, first = 1000), switched)
        engine.play()
        assertEquals("advanced 2 0.3", waitFor("advanced"))
        waitFor("ended")
        assertEquals((0 until 500) + (1000 until 1300), sink.got)
        assertEquals(listOf(500), switched)
        assertEquals(0.3, lastPosition, 0.0)
    }

    @Test
    fun theSongIsAnnouncedOnlyWhenItIsHeard() {
        val sink = Sink(lag = 100)
        loadWithNext(sink, Ramp(1000, first = 1000))
        engine.play()
        waitFor("advanced")
        // 100 frames are still on their way: the boundary was at 500
        assertTrue("${sink.got.size}", sink.got.size >= 600)
    }

    @Test
    fun aNextSongOfAnotherRateIsNotTaken() {
        val sink = Sink()
        loadWithNext(sink, Ramp(300, rate = 2000, first = 1000))
        engine.play()
        waitFor("ended")
        assertEquals(500, sink.got.size)
    }

    @Test
    fun aCancelledNextSongThatWasNotHeardIsTakenBack() {
        val sink = Sink(lag = 2000)
        val reverted = mutableListOf<Int>()
        // long enough that the cancel arrives while it is written and not heard
        loadWithNext(sink, Ramp(1900, first = 1000), reverted = reverted)
        engine.setLoop(null)
        sink.holdAt = 700
        engine.play()
        while (sink.got.size < 700) Thread.onSpinWait()
        engine.cancelNext()
        sink.goOn.countDown()
        waitFor("ended")
        assertEquals(1, reverted.size)
        // nothing was heard of anything yet, so the first song is read again from its start, and nothing follows it
        assertEquals((0 until 500).toList(), sink.got.takeLast(500))
        assertTrue(events.none { it.startsWith("advanced") })
    }
}
