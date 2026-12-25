package app.dreepy.player.usb

import com.bitperfect.usbbridge.nativebridge.StreamTelemetry
import java.nio.ByteBuffer

/** The part of upstream's bridge that streams, so tests can fake it. */
interface DacEngine {
    /** Claims the alternate setting and the clock and arms the stream. Null, or why not. */
    fun prepare(rate: Int, bits: Int): String?

    /** Frames of stereo PCM in `code`'s format; returns the bytes the engine's ring took. */
    fun push(frames: ByteBuffer, count: Int, code: Int): Int

    fun telemetry(): StreamTelemetry

    /** Stops the transfers and drops what the engine still holds. */
    fun stop()
}

/** The engine holds this much at most (its ring's target is 250 ms; it starts at 150 ms and bends the sound above 230). */
private const val HIGH_MS = 185

/**
 * Upstream's stream as an [Output]. The engine was made to be fed by a recording, so it has no pause and it repairs a
 * buffer that runs low or high by adding or leaving out a frame: it is kept between those bounds here, a pause stops it
 * and keeps what had not been heard, and it was armed by whoever made this.
 */
class EngineOutput(
    private val engine: DacEngine,
    private val rate: Int,
    private val bits: Int,
    /** The DAC goes on asking for another rate than the song's: it would play too fast or too slow. */
    private val wrongRate: (Int) -> Unit = {},
) : Output {
    /** Frames sent since the DAC began asking for another rate. */
    private var offFrames = 0L
    private val frame = 2 * Pcm.bytes(bits)
    private val code = Pcm.bytes(bits) - 1 // 16, 24 packed, 32: upstream's capture formats 1, 2, 3
    private val high = rate * HIGH_MS / 1000
    private val buffer: ByteBuffer = ByteBuffer.allocateDirect(high * frame)

    /** The last of what was pushed, to give back after a pause. */
    private val history = Ring(rate / 2 * frame)
    private var pending = ByteArray(0)
    private var pendingAt = 0
    private var pushed = 0L
    private var silence = 0L
    private var stopped = false
    private var dead = false

    private fun held(t: StreamTelemetry) = (t.bufferedMs * rate / 1000).toLong()

    private fun send(data: ByteArray, from: Int, frames: Int): Boolean {
        buffer.clear()
        buffer.put(data, from, frames * frame)
        return engine.push(buffer, frames, code) > 0
    }

    private fun keep(data: ByteArray, from: Int, length: Int) {
        if (history.free() < length) history.skip(length - history.free())
        history.put(data.copyOfRange(from, from + length), length)
    }

    /** Pushes what a pause kept. True once there is none. */
    private fun replay(room: Long): Boolean {
        val left = (pending.size - pendingAt) / frame
        if (left == 0) return true
        val n = minOf(left.toLong(), room).toInt()
        if (n > 0 && send(pending, pendingAt, n)) {
            keep(pending, pendingAt, n * frame)
            pendingAt += n * frame
        }
        return false
    }

    override fun play() {
        if (!stopped || dead) return
        dead = engine.prepare(rate, bits) != null
        stopped = false
    }

    override fun pause() {
        if (stopped) return
        val t = engine.telemetry()
        val unheard = minOf(maxOf(0L, held(t) - silence), (history.size() / frame).toLong()).toInt()
        val kept = ByteArray(history.size())
        history.peek(kept, kept.size)
        pending = kept.copyOfRange(kept.size - unheard * frame, kept.size) + pending.copyOfRange(pendingAt, pending.size)
        pendingAt = 0
        history.clear()
        silence = 0
        engine.stop()
        stopped = true
    }

    override fun flush() {
        if (!stopped) engine.stop()
        stopped = true
        pending = ByteArray(0)
        pendingAt = 0
        history.clear()
        pushed = 0
        silence = 0
    }

    override fun write(data: ByteArray, length: Int): Int {
        if (dead) return -1
        if (stopped) return 0
        val t = engine.telemetry()
        if (!t.captureMode && !t.streaming) return -1 // the engine gave up (the transfers would not start)
        // a DAC's own clock is off by a few hundredths of a percent; two hundredths of the rate is another rate
        val off = t.streaming && t.usingFeedback && t.feedbackHz > 0 && kotlin.math.abs(t.feedbackHz - rate) > rate / 50
        if (!off) offFrames = 0
        else if (offFrames >= rate) { // for a whole second of sound, so not a stray answer
            wrongRate(t.feedbackHz)
            return -1
        }
        val room = high - held(t)
        if (room <= 0 || !replay(room)) return 0
        val n = minOf((length / frame).toLong(), room).toInt()
        if (n <= 0 || !send(data, 0, n)) return 0
        keep(data, 0, n * frame)
        pushed += n
        if (off) offFrames += n
        silence = 0
        return n * frame
    }

    /** The end of a song: a stream shorter than the engine's start mark is filled up with silence, or it never starts. */
    override fun drain() {
        if (stopped || dead) return
        val t = engine.telemetry()
        val room = high - held(t)
        if (room <= 0 || !replay(room) || !t.capturePrefilling) return
        val n = minOf(rate / 50L, room).toInt()
        if (send(ByteArray(n * frame), 0, n)) silence += n
    }

    override fun release() {
        engine.stop()
    }

    override fun played(): Long {
        val waiting = (pending.size - pendingAt) / frame
        if (stopped) return maxOf(0, pushed - waiting)
        return maxOf(0, pushed - maxOf(0, held(engine.telemetry()) + waiting - silence))
    }
}
