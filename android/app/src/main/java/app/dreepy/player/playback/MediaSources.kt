package app.dreepy.player.playback

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import app.dreepy.core.AtmosDecoder
import java.io.IOException
import java.nio.ByteBuffer

private fun openTrack(context: Context, uri: String): Pair<MediaExtractor, MediaFormat> {
    val extractor = MediaExtractor()
    try {
        extractor.setDataSource(context, Uri.parse(uri), null)
        for (i in 0 until extractor.trackCount) {
            val format = extractor.getTrackFormat(i)
            if (format.getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true) {
                extractor.selectTrack(i)
                return extractor to format
            }
        }
        throw IOException("No sound in this file")
    } catch (e: Throwable) {
        extractor.release()
        throw e
    }
}

private fun durationOf(format: MediaFormat) =
    if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) / 1e6 else 0.0

private fun encodingOf(format: MediaFormat): Pcm.Encoding {
    val e = if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) format.getInteger(MediaFormat.KEY_PCM_ENCODING) else AudioFormat.ENCODING_PCM_16BIT
    return when (e) {
        AudioFormat.ENCODING_PCM_8BIT -> Pcm.Encoding.U8
        AudioFormat.ENCODING_PCM_FLOAT -> Pcm.Encoding.F32
        21 -> Pcm.Encoding.S24 // ENCODING_PCM_24BIT_PACKED
        22 -> Pcm.Encoding.S32 // ENCODING_PCM_32BIT
        else -> Pcm.Encoding.S16
    }
}

/**
 * A file decoded by Android: MediaExtractor and MediaCodec (WAV is read as it is). Float output is asked for, so 24-bit files stay
 * exact; `bits` is the file's integer depth, for the outputs.
 */
class MediaSource(context: Context, uri: String, bits: Int) : PcmSource {
    private val extractor: MediaExtractor
    private var codec: MediaCodec? = null
    private val info = MediaCodec.BufferInfo()
    private var encoding = Pcm.Encoding.S16
    private var inputDone = false
    private var outputDone = false
    private var skipToUs = 0L
    private var fedUs = 0L
    private var primed: ByteArray? = null
    private var buffer = ByteBuffer.allocate(1 shl 20)
    private var rate = 0
    private var channels = 0

    override lateinit var format: PcmFormat
        private set
    override val durationSec: Double

    init {
        val (ex, track) = openTrack(context, uri)
        extractor = ex
        try {
            durationSec = durationOf(track)
            rate = track.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            channels = track.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            val mime = track.getString(MediaFormat.KEY_MIME)!!
            if (mime == "audio/raw") encoding = encodingOf(track)
            else {
                val c = MediaCodec.createDecoderByType(mime)
                codec = c
                track.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_FLOAT)
                c.configure(track, null, null, 0)
                c.start()
            }
            // the decoder says what it really gives (HE-AAC doubles the rate): look before anything is told about it
            primed = next()
            format = PcmFormat(rate, channels, bits)
        } catch (e: Throwable) {
            close()
            throw e
        }
    }

    override fun read(): ByteArray? {
        primed?.let {
            primed = null
            return it
        }
        return next()
    }

    private fun next(): ByteArray? = codec?.let(::decode) ?: raw()

    private fun raw(): ByteArray? {
        while (true) {
            buffer.clear()
            val n = extractor.readSampleData(buffer, 0)
            if (n < 0) return null
            val pts = extractor.sampleTime
            val bytes = ByteArray(n)
            buffer.position(0)
            buffer.get(bytes, 0, n)
            extractor.advance()
            val out = trim(Pcm.toFloat(bytes, n, encoding), pts) ?: continue
            return out
        }
    }

    private fun decode(c: MediaCodec): ByteArray? {
        var idle = 0
        while (!outputDone) {
            if (!inputDone) {
                val i = c.dequeueInputBuffer(0)
                if (i >= 0) {
                    val n = extractor.readSampleData(c.getInputBuffer(i)!!, 0)
                    if (n < 0) {
                        c.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                        inputDone = true
                    } else {
                        fedUs = extractor.sampleTime
                        c.queueInputBuffer(i, 0, n, fedUs, 0)
                        extractor.advance()
                    }
                }
            }
            val o = c.dequeueOutputBuffer(info, 5000)
            if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                val f = c.outputFormat
                encoding = encodingOf(f)
                rate = f.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                channels = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                continue
            }
            if (o < 0) {
                if (++idle > 1000) throw IOException("The decoder gives no sound")
                continue
            }
            var out: ByteArray? = null
            if (info.size > 0) {
                val bytes = ByteArray(info.size)
                val b = c.getOutputBuffer(o)!!
                b.position(info.offset)
                b.get(bytes)
                val floats = Pcm.toFloat(bytes, bytes.size, encoding)
                if (channels > 0) DecodeCheck.add(this, fedUs, floats.size / (4L * channels), rate)
                out = trim(floats, info.presentationTimeUs)
            }
            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
            c.releaseOutputBuffer(o, false)
            if (out != null) return out
        }
        return null
    }

    /** Drops what comes before the place seeked to. Null when nothing is left. */
    private fun trim(pcm: ByteArray, ptsUs: Long): ByteArray? {
        if (skipToUs <= 0 || ptsUs >= skipToUs) {
            skipToUs = 0
            return pcm
        }
        val frame = 4 * channels
        val skip = Math.round((skipToUs - ptsUs) * rate / 1e6).toInt() * frame
        if (skip >= pcm.size) return null
        skipToUs = 0
        return pcm.copyOfRange(skip, pcm.size)
    }

    override fun seek(timeSec: Double) {
        primed = null
        DecodeCheck.restart(this)
        val us = (timeSec * 1e6).toLong()
        extractor.seekTo(us, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
        codec?.flush()
        inputDone = false
        outputDone = false
        skipToUs = us
    }

    override fun close() {
        codec?.release()
        codec = null
        extractor.release()
    }
}

/**
 * An Atmos (E-AC-3 JOC) song: its access units go to the core's decoder (OpenJOC), which gives stereo. As in the web version,
 * a seek starts three units early, and the renderer's latency is taken off, so positions and length are those of the file.
 */
class AtmosSource(context: Context, uri: String, private val decoder: AtmosDecoder) : PcmSource {
    private val extractor: MediaExtractor
    private val buffer = ByteBuffer.allocate(1 shl 18)
    private var discard = 0L
    private var given = 0L
    private var total: Long
    private var inputDone = false
    private var start = 0L
    private var needLatency = true
    override val format = PcmFormat(RATE, 2, 0)
    override val durationSec: Double

    init {
        val (ex, track) = openTrack(context, uri)
        extractor = ex
        durationSec = durationOf(track)
        total = Math.round(durationSec * RATE / FRAMES) * FRAMES
        decoder.reset()
    }

    override fun read(): ByteArray? {
        if (total > 0 && given >= total) return null
        var pcm: ByteArray
        if (!inputDone) {
            buffer.clear()
            val n = extractor.readSampleData(buffer, 0)
            if (n < 0) {
                inputDone = true
                return read()
            }
            val unit = ByteArray(n)
            buffer.position(0)
            buffer.get(unit)
            extractor.advance()
            pcm = decoder.decode(unit)
        } else {
            if (total <= 0 || given >= total) return null
            pcm = decoder.drain()
            val left = (total - given - pcm.size / FRAME).coerceAtLeast(0)
            total = 0 // once
            if (left > 0) pcm = pcm.copyOf(pcm.size + (left * FRAME).toInt())
            if (pcm.isEmpty()) return null
        }
        if (needLatency && pcm.isNotEmpty()) {
            discard = decoder.latencyFrames().toLong() + start
            needLatency = false
        }
        var frames = (pcm.size / FRAME).toLong()
        if (discard > 0) {
            val drop = minOf(discard, frames)
            pcm = pcm.copyOfRange((drop * FRAME).toInt(), pcm.size)
            discard -= drop
            frames -= drop
        }
        if (total > 0 && given + frames > total) {
            frames = total - given
            pcm = pcm.copyOf((frames * FRAME).toInt())
        }
        given += frames
        return pcm
    }

    override fun seek(timeSec: Double) {
        val target = Math.round(timeSec * RATE)
        val unit = maxOf(0, target / FRAMES - 3)
        extractor.seekTo(unit * FRAMES * 1_000_000 / RATE, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
        val at = Math.round(extractor.sampleTime * RATE / 1e6 / FRAMES) * FRAMES
        decoder.reset()
        inputDone = false
        total = Math.round(durationSec * RATE / FRAMES) * FRAMES
        given = target
        // what to drop: the warm-up before the target, then the latency (known after the first output)
        start = (target - at).coerceAtLeast(0)
        needLatency = true
        discard = 0
    }

    override fun close() {
        extractor.release()
        decoder.close()
    }

    private companion object {
        const val RATE = 48000
        /** Samples in one access unit. */
        const val FRAMES = 1536L
        const val FRAME = 8
    }
}

/** An E-AC-3 song's access units, one after the other from any place in the song: what the 3D view is fed. */
class AccessUnits private constructor(private val extractor: MediaExtractor) : AutoCloseable {
    private val buffer = ByteBuffer.allocate(1 shl 18)

    /** Goes to the unit that holds `timeSec`; gives its first sample. */
    fun seek(timeSec: Double): Long {
        val unit = (timeSec.coerceAtLeast(0.0) * 48000 / UNIT).toLong()
        extractor.seekTo(unit * UNIT * 1_000_000 / 48000, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
        return Math.round(extractor.sampleTime.coerceAtLeast(0) * 48000 / 1e6 / UNIT) * UNIT
    }

    /** Null after the last one. */
    fun next(): ByteArray? {
        buffer.clear()
        val n = extractor.readSampleData(buffer, 0)
        if (n < 0) return null
        val bytes = ByteArray(n)
        buffer.position(0)
        buffer.get(bytes)
        extractor.advance()
        return bytes
    }

    override fun close() = extractor.release()

    companion object {
        /** Samples in one access unit. */
        private const val UNIT = 1536L

        /** Null when the file holds no E-AC-3: the view then reads it as plain sound. */
        fun open(context: Context, uri: String): AccessUnits? {
            val (extractor, format) = openTrack(context, uri)
            if (format.getString(MediaFormat.KEY_MIME)?.startsWith("audio/eac3") == true) return AccessUnits(extractor)
            extractor.release()
            return null
        }
    }
}
