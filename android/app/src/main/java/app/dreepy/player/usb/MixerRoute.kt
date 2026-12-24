package app.dreepy.player.usb

/** A USB output in Android's audio list, with the bit-perfect stereo formats its mixer offers (none below Android 14). */
data class MixerDevice(val id: Int, val name: String, val formats: List<Formats.Format>)

/** What Android says about an open bit-perfect track, for Diagnostics. */
data class MixerFigures(val accepted: String, val routed: String, val underruns: Int, val trackRate: Int, val trackEncoding: Int)

/** An open way through Android's bit-perfect mixer. */
interface MixerStream {
    val output: Output

    /** False once the track would go anywhere but the DAC. Called from the stream's thread. */
    fun routed(): Boolean

    /** Android's word on both: the mixer attributes still stand, and the track has been seen on the DAC. */
    fun confirmed(): Boolean

    fun figures(): MixerFigures

    /** After the output is released. */
    fun close()
}

/** Either the stream, or why there is none. */
class MixerOpen(val stream: MixerStream?, val reason: String?)

/** Android 14's bit-perfect mixer. */
interface MixerRoute {
    val sdk: Int

    fun devices(): List<MixerDevice>

    /** Only with `sdk` 34 or later, and a format the device offers. */
    fun open(device: MixerDevice, format: Formats.Format): MixerOpen
}
