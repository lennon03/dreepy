package app.dreepy.player.playback

import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.math.roundToLong

/**
 * A source that is slow to read (binaural Atmos), read ahead on threads of its own. The song is cut into pieces of
 * [pieceSec]; `workers` sources, one a thread, take them in turn, so several cores decode at once. Each source seeks to
 * its piece (the decoder warms up there, as after any seek) and gives [FADE] frames more than the piece, which are faded
 * into the next one so that no step is heard where they meet. With one worker it reads straight on.
 */
class AheadSource(
    private val workers: Int,
    private val open: () -> PcmSource,
    private val pieceSec: Int = 2,
    /** How many reads each worker may be ahead of the player (a read is some 30 ms of an Atmos song). */
    private val ahead: Int = 200,
    /** Run by each worker's thread as it starts. */
    private val onThread: () -> Unit = {},
) : PcmSource {
    private val sources = ArrayList<PcmSource>()
    override val format: PcmFormat
    override val durationSec: Double
    private val frame: Int
    private val pieceBytes: Int
    private val fadeBytes: Int

    /** What a worker hands over: sound of its piece as it is decoded, then once the end of the piece. */
    private class Part(val pcm: ByteArray?, val tail: ByteArray? = null, val last: Boolean = false, val error: Throwable? = null)

    private var queues = emptyList<ArrayBlockingQueue<Part>>()
    private var threads = emptyList<Thread>()
    @Volatile private var run = 0
    private var piece = 0
    /** What the piece before gave beyond its end, and how much of it is faded in already. */
    private var tail: ByteArray? = null
    private var faded = 0
    private var done = false
    private var from = 0.0

    init {
        require(workers >= 1)
        try {
            repeat(workers) { sources.add(open()) }
        } catch (e: Throwable) {
            sources.forEach { runCatching { it.close() } }
            throw e
        }
        format = sources[0].format
        durationSec = sources[0].durationSec
        frame = 4 * format.channels
        pieceBytes = pieceSec * format.sampleRate * frame
        fadeBytes = if (workers > 1) FADE * frame else 0
    }

    private fun start() {
        val mine = run
        piece = 0
        tail = null
        val queuesNow = List(workers) { ArrayBlockingQueue<Part>(ahead) }
        queues = queuesNow
        val begin = (from * format.sampleRate).roundToLong()
        threads = List(workers) { w ->
            Thread({ work(mine, w, begin, queuesNow[w]) }, "dreepy-ahead-$w").apply { isDaemon = true; start() }
        }
    }

    private fun work(mine: Int, worker: Int, begin: Long, out: ArrayBlockingQueue<Part>) {
        val source = sources[worker]
        fun give(p: Part) {
            while (run == mine && !out.offer(p, 20, TimeUnit.MILLISECONDS)) Unit
        }
        try {
            onThread()
            var index = worker
            var rest = ByteArray(0)
            var positioned = false
            while (run == mine) {
                // one worker reads straight on; more of them each jump to their next piece
                if (workers > 1 || !positioned) {
                    source.seek((begin + index.toLong() * pieceSec * format.sampleRate).toDouble() / format.sampleRate)
                    positioned = true
                    rest = ByteArray(0)
                }
                var had = 0
                var beyond = ByteArray(0)
                var ended = false
                while (run == mine && (had < pieceBytes || beyond.size < fadeBytes)) {
                    val more = if (rest.isNotEmpty()) rest.also { rest = ByteArray(0) } else source.read()
                    if (more == null) {
                        ended = true
                        break
                    }
                    val inPiece = minOf(more.size, pieceBytes - had)
                    if (inPiece > 0) give(Part(if (inPiece == more.size) more else more.copyOf(inPiece)))
                    had += inPiece
                    if (inPiece < more.size) {
                        val over = more.copyOfRange(inPiece, more.size)
                        val n = minOf(over.size, fadeBytes - beyond.size)
                        beyond += over.copyOf(n)
                        if (workers == 1) rest = over
                    }
                }
                // a song that ends within the extra frames: the next worker finds nothing and ends it
                val last = ended && beyond.isEmpty()
                give(Part(null, beyond, last))
                if (ended) return
                index += workers
            }
        } catch (e: InterruptedException) {
            // closed or sought elsewhere
        } catch (e: Throwable) {
            give(Part(null, error = e))
        }
    }

    override fun read(): ByteArray? {
        if (done) return null
        if (threads.isEmpty()) start()
        val part = queues[piece % workers].take()
        part.error?.let { done = true; throw it }
        val pcm = part.pcm
        if (pcm == null) {
            piece++
            tail = part.tail?.takeIf { it.isNotEmpty() }
            faded = 0
            done = part.last
            return if (done) null else ByteArray(0)
        }
        tail?.let { fade(it, pcm) }
        return pcm
    }

    /** `old` (the frames the piece before gave beyond its end) into the start of the next one, over its length. */
    private fun fade(old: ByteArray, new: ByteArray) {
        val a = floats(old)
        val b = floats(new)
        val channels = format.channels
        val length = a.limit() / channels
        val n = minOf(length - faded, b.limit() / channels)
        for (i in 0 until n) {
            val t = (faded + i + 1f) / (length + 1)
            for (c in 0 until channels) {
                val from = a[(faded + i) * channels + c]
                b.put(i * channels + c, from + (b[i * channels + c] - from) * t)
            }
        }
        faded += n
        if (faded >= length) tail = null
    }

    private fun floats(bytes: ByteArray) = java.nio.ByteBuffer.wrap(bytes).order(java.nio.ByteOrder.LITTLE_ENDIAN).asFloatBuffer()

    private fun stop() {
        run++
        threads.forEach { it.interrupt() }
        threads.forEach { it.join() }
        threads = emptyList()
        queues = emptyList()
    }

    override fun seek(timeSec: Double) {
        stop()
        from = timeSec
        done = false
    }

    override fun close() {
        stop()
        sources.forEach { it.close() }
    }

    companion object {
        /** 5 ms at 48 kHz. */
        const val FADE = 256
    }
}
