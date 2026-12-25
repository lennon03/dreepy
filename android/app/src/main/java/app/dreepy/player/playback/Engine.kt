package app.dreepy.player.playback

import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/** The processing between a source and a sink (the core's `Processor`); null for a pure sink. */
interface Chain : AutoCloseable {
    fun process(pcm: ByteArray): ByteArray
    fun reset()
    override fun close() {}
}

/** An opened song. `upmix`: a mono source goes to the chain and the sink as two channels. `held`: the sink waits for a press of play. */
class Opened(val source: PcmSource, val sink: AudioSink, val chain: Chain?, val upmix: Boolean = false, val held: Boolean = false)

interface EngineListener {
    fun opened(token: Int, durationSec: Double, output: String, pure: Boolean, held: Boolean) {}
    fun position(token: Int, timeSec: Double) {}
    fun playing(token: Int) {}
    fun ended(token: Int) {}
    fun failed(token: Int, error: Throwable) {}
    /** The sink went away while writing; the song is closed. */
    fun sinkGone(token: Int, timeSec: Double) {}
    /** The prepared next song is what is heard now; it goes on under [token]. */
    fun advanced(token: Int, durationSec: Double) {}
}

/**
 * The song that follows the current one without a gap, on its sink and chain. [switch] sets the chain to its level and is
 * called before its first sample is processed; [revert] sets the chain back when it is taken back before it was heard.
 */
class Next(val token: Int, val source: PcmSource, val upmix: Boolean, val switch: () -> Unit = {}, val revert: () -> Unit = {})

/**
 * The playback thread: decodes, processes and writes to the sink, and takes commands between pieces. Positions are what has left
 * the sink, mapped back to the song across seeks and the A-B loop. Events come on this thread.
 */
class Engine(private val listener: EngineListener) {
    private class Segment(val frame: Long, val sec: Double)

    private val commands = LinkedBlockingQueue<() -> Unit>()
    @Volatile private var alive = true
    private var song: Opened? = null
    private var token = 0
    private var playing = false
    private var loop: Loop? = null
    private val segments = ArrayDeque<Segment>()
    private var written = 0L
    private var readSec = 0.0
    private var pending: ByteArray? = null
    private var pendingAt = 0
    private var finished = false
    private var lastReport = 0L
    /** Made ready, not yet being read. */
    private var next: Next? = null
    /** The next song is being written while the one before it is still heard. */
    private var handover: Handover? = null

    private class Handover(val old: Opened, val to: Next, val boundary: Long)

    private val thread = Thread(::run, "dreepy-playback").apply {
        priority = Thread.MAX_PRIORITY
        start()
    }

    private fun post(command: () -> Unit) {
        commands.put(command)
    }

    fun load(token: Int, startSec: Double, autoplay: Boolean, open: () -> Opened) = post {
        closeSong()
        this.token = token
        try {
            val o = open()
            song = o
            finished = false
            pending = null
            resetSegments(0.0)
            if (startSec > 0) seekNow(startSec)
            listener.opened(token, o.source.durationSec, o.sink.description, o.chain == null, o.held)
            if (autoplay && !o.held) playNow()
        } catch (e: Throwable) {
            closeSong()
            listener.failed(token, e)
        }
    }

    fun play() = post { playNow() }
    fun pause() = post {
        playing = false
        song?.sink?.pause()
        report()
    }

    /** Takes [ready] to follow the song loaded as [forToken]; closes it when that song is not there or the formats differ. */
    fun prepare(forToken: Int, ready: Next) = post {
        val o = song
        val format = ready.source.format
        if (o == null || forToken != token || handover != null || finished ||
            format.sampleRate != o.source.format.sampleRate || (if (ready.upmix) 2 else format.channels) != outChannels()
        ) {
            runCatching { ready.source.close() }
        } else {
            dropNext()
            next = ready
        }
    }

    fun cancelNext() = post {
        dropNext()
        unwind()
        report()
    }

    /** A next song that is being written but not yet heard is taken back, and the song heard is read again from where it is. */
    private fun unwind() {
        commitWhenHeard()
        if (handover == null) return
        val heard = timeNow()
        takeBack()
        guard { seekNow(heard) }
    }

    fun seek(timeSec: Double) = post {
        // a seek is meant for the song that is heard
        guard {
            commitWhenHeard()
            takeBack()
            seekNow(timeSec)
        }
        report()
    }

    fun setLoop(value: Loop?) = post {
        loop = value
        if (value != null) unwind()
        val o = song ?: return@post
        if (value == null) return@post
        val heard = timeNow()
        if (heard >= value.endSec) guard { seekNow(value.startSec) }
        // already buffered past the end: drop it and read again from what was heard
        else if (readSec >= value.endSec && o.source.durationSec > 0) guard { seekNow(heard) }
    }

    fun close() = post { closeSong() }

    fun quit() {
        post { closeSong(); alive = false }
    }

    private fun playNow() {
        val o = song ?: return
        if (finished) return
        playing = true
        guard {
            o.sink.start()
            listener.playing(token)
        }
    }

    private inline fun guard(block: () -> Unit) {
        try {
            block()
        } catch (e: Throwable) {
            closeSong()
            listener.failed(token, e)
        }
    }

    private fun run() {
        while (alive) {
            val command = if (playing) commands.poll() else commands.poll(200, TimeUnit.MILLISECONDS)
            if (command != null) {
                command()
                continue
            }
            if (playing) guard { step() }
        }
    }

    private fun rate() = song!!.source.format.sampleRate.toDouble()
    private fun inChannels() = song!!.source.format.channels
    private fun outChannels() = if (song!!.upmix) 2 else inChannels()

    /** Writes one slice of at most 20 ms. */
    private fun step() {
        val o = song ?: run { playing = false; return }
        var chunk = pending
        if (chunk == null) {
            val l = loop
            if (l != null && readSec >= l.endSec - 0.5 / rate()) {
                o.source.seek(l.startSec)
                readSec = l.startSec
                segments.addLast(Segment(written, l.startSec))
            }
            val raw = try {
                o.source.read()
            } catch (e: Throwable) {
                // the next song broke before it was heard: the one heard plays out first
                if (handover != null) {
                    o.sink.drain()
                    commit()
                }
                throw e
            }
            if (raw == null) {
                val follow = next
                if (follow != null && loop == null && handover == null) return handOver(o, follow)
                if (handover != null) {
                    // the next song is shorter than what the sink holds
                    o.sink.drain()
                    commit()
                }
                o.sink.drain()
                playing = false
                finished = true
                report()
                listener.ended(token)
                return
            }
            var frames = raw.size / (4 * inChannels())
            var piece: ByteArray = raw
            val end = loop?.endSec
            if (end != null && readSec < end && readSec + frames / rate() > end) {
                frames = Math.round((end - readSec) * rate()).toInt().coerceIn(0, frames)
                piece = raw.copyOf(frames * 4 * inChannels())
            }
            readSec += frames / rate()
            if (frames == 0) return
            if (o.upmix) piece = Pcm.monoToStereo(piece)
            chunk = o.chain?.process(piece) ?: piece
            pendingAt = 0
            pending = chunk
        }
        val slice = maxOf(1, (rate() / 50).toInt()) * 4 * outChannels()
        val n = minOf(slice, chunk.size - pendingAt)
        val part = if (pendingAt == 0 && n == chunk.size) chunk else chunk.copyOfRange(pendingAt, pendingAt + n)
        if (!o.sink.write(part, n)) {
            val at = timeNow()
            val t = token
            closeSong()
            listener.sinkGone(t, at)
            return
        }
        written += n / (4 * outChannels())
        pendingAt += n
        if (pendingAt >= chunk.size) pending = null
        commitWhenHeard()
        val now = System.nanoTime()
        if (now - lastReport >= 90_000_000) {
            lastReport = now
            report()
        }
    }

    private fun handOver(o: Opened, to: Next) {
        next = null
        to.switch()
        handover = Handover(o, to, written)
        song = Opened(to.source, o.sink, o.chain, to.upmix)
        readSec = 0.0
        segments.addLast(Segment(written, 0.0))
    }

    private fun commitWhenHeard() {
        val h = handover ?: return
        val o = song ?: return
        if (o.sink.framesPlayed() >= h.boundary) commit()
    }

    private fun commit() {
        val h = handover ?: return
        handover = null
        runCatching { h.old.source.close() }
        token = h.to.token
        while (segments.size > 1 && segments.first().frame < h.boundary) segments.removeFirst()
        listener.advanced(token, song?.source?.durationSec ?: 0.0)
    }

    /** The next song was not heard yet: the one heard is the current one again. The caller seeks, which drops what is buffered. */
    private fun takeBack() {
        val h = handover ?: return
        handover = null
        runCatching { song?.source?.close() }
        song = h.old
        h.to.revert()
        finished = false
    }

    private fun dropNext() {
        next?.let { runCatching { it.source.close() } }
        next = null
    }

    private fun resetSegments(sec: Double) {
        segments.clear()
        segments.addLast(Segment(0, sec))
        written = 0
        readSec = sec
    }

    private fun seekNow(timeSec: Double) {
        val o = song ?: return
        val t = timeSec.coerceAtLeast(0.0).let { if (o.source.durationSec > 0) minOf(it, o.source.durationSec) else it }
        o.sink.pause()
        o.sink.flush()
        o.source.seek(t)
        o.chain?.reset()
        pending = null
        finished = false
        resetSegments(t)
        if (playing) o.sink.start()
    }

    private fun timeNow(): Double {
        val o = song ?: return 0.0
        val played = o.sink.framesPlayed()
        while (segments.size > 1 && segments[1].frame <= played) segments.removeFirst()
        val s = segments.first()
        val t = s.sec + (played - s.frame).coerceAtLeast(0) / rate()
        val h = handover
        val duration = if (h != null && played < h.boundary) h.old.source.durationSec else o.source.durationSec
        return if (duration > 0) minOf(t, duration) else t
    }

    private fun report() {
        if (song == null) return
        commitWhenHeard()
        listener.position(token, timeNow())
    }

    private fun closeSong() {
        playing = false
        pending = null
        dropNext()
        handover?.let { runCatching { it.old.source.close() } }
        handover = null
        val o = song ?: return
        song = null
        runCatching { o.sink.close() }
        runCatching { o.source.close() }
        runCatching { o.chain?.close() }
    }
}
