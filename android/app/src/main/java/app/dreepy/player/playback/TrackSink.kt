package app.dreepy.player.playback

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.SystemClock
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** The phone's normal output: a float AudioTrack at the song's rate. Its own volume stays at 1: all gain is in the processor. */
class TrackSink(override val format: PcmFormat) : AudioSink {
    override val pure = false
    override val description = "Phone output"
    private val frame = 4 * format.channels
    private var direct = ByteBuffer.allocateDirect(1 shl 16).order(ByteOrder.LITTLE_ENDIAN)
    private var written = 0L
    private var lastHead = 0L
    private var wraps = 0L

    private val track: AudioTrack = run {
        val layout = AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_FLOAT).setSampleRate(format.sampleRate)
        val mask = when (format.channels) {
            1 -> AudioFormat.CHANNEL_OUT_MONO
            2 -> AudioFormat.CHANNEL_OUT_STEREO
            4 -> AudioFormat.CHANNEL_OUT_QUAD
            6 -> AudioFormat.CHANNEL_OUT_5POINT1
            8 -> AudioFormat.CHANNEL_OUT_7POINT1_SURROUND
            else -> 0
        }
        if (mask != 0) layout.setChannelMask(mask) else layout.setChannelIndexMask((1 shl format.channels) - 1)
        val least = if (mask != 0) AudioTrack.getMinBufferSize(format.sampleRate, mask, AudioFormat.ENCODING_PCM_FLOAT) else 0
        AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setAudioFormat(layout.build())
            .setBufferSizeInBytes(maxOf(least, format.sampleRate * frame / 6))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
    }

    init {
        if (track.state != AudioTrack.STATE_INITIALIZED) {
            track.release()
            throw IOException("This phone cannot play ${format.sampleRate} Hz, ${format.channels} channels")
        }
    }

    override fun write(pcm: ByteArray, bytes: Int): Boolean {
        if (direct.capacity() < bytes) direct = ByteBuffer.allocateDirect(bytes).order(ByteOrder.LITTLE_ENDIAN)
        direct.clear()
        direct.put(pcm, 0, bytes)
        direct.flip()
        while (direct.hasRemaining()) {
            val n = track.write(direct, direct.remaining(), AudioTrack.WRITE_BLOCKING)
            if (n < 0) return false
        }
        written += bytes / frame
        return true
    }

    override fun start() = track.play()
    override fun pause() {
        if (track.playState == AudioTrack.PLAYSTATE_PLAYING) track.pause()
    }

    override fun flush() {
        track.pause()
        track.flush()
        written = 0
        lastHead = 0
        wraps = 0
    }

    override fun framesPlayed(): Long {
        val head = track.playbackHeadPosition.toLong() and 0xffffffffL
        if (head < lastHead && lastHead - head > 0x7fffffffL) wraps += 0x100000000L
        lastHead = head
        return wraps + head
    }

    override fun drain() {
        // stop plays out what is buffered, also when it never reached the start threshold
        track.stop()
        val until = SystemClock.elapsedRealtime() + 3000
        while (framesPlayed() < written && SystemClock.elapsedRealtime() < until) Thread.sleep(10)
    }

    override fun routedType(): Int? = track.routedDevice?.type

    override fun mute(on: Boolean) {
        track.setVolume(if (on) 0f else 1f)
    }

    override fun close() = track.release()
}
