package app.dreepy.player.playback

/** What a song decodes to. `bits`: the file's integer depth (16, 24, 32), 0 for lossy formats. */
data class PcmFormat(val sampleRate: Int, val channels: Int, val bits: Int)

/**
 * Where the processed sound goes. One per song format; used from the playback thread only. PCM is interleaved float32
 * little endian in [-1, 1), in `format`'s channels and rate. An integer sample s of depth b is s / 2^(b-1), so a sink can
 * give a file's own integers back when nothing changed them.
 */
interface AudioSink {
    val format: PcmFormat
    /** For `PlayerState.output`. */
    val description: String
    /** Take the song's samples untouched: the player applies no processing and no volume. */
    val pure: Boolean

    /** Blocks until all of it is taken. False: the sink is gone (DAC unplugged); the player pauses and opens again. */
    fun write(pcm: ByteArray, bytes: Int): Boolean
    fun start()
    fun pause()
    /** Drops what is buffered (seek); the frame count restarts. */
    fun flush()
    /** Frames that have left the sink since it was opened or flushed. */
    fun framesPlayed(): Long
    /** Waits until everything written has played. */
    fun drain()
    fun close()

    /** False for a sink that only ever sends to its own device (our USB driver). Library mode checks the others. */
    val canReachSpeaker: Boolean get() = true
    /** The `AudioDeviceInfo` type the sound goes to now; null while Android has not said. From any thread. */
    fun routedType(): Int? = null
    /** Silences the sink without stopping it. From any thread. */
    fun mute(on: Boolean) {}
}

/** `paused`: the song loads but waits for a press of play (the output just changed: never loud by itself). */
data class OpenedSink(val sink: AudioSink, val paused: Boolean)

interface OutputProvider {
    /** Null: not for this format or not now; the player uses the phone's normal output. */
    fun open(format: PcmFormat): OpenedSink?
}

/** A DAC's own volume, for the volume keys and the media session while its driver runs. */
interface RemoteVolume {
    val max: Int
    fun current(): Int
    fun set(index: Int)
    fun step(direction: Int)
}
