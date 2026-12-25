package app.dreepy.player.usb

/** A USB DAC on the bus, as our driver sees it. `id` changes each time it is plugged in. */
data class Dac(val id: Int, val name: String)

/** What the driver can say about a running stream. `rateConfirmed`: the DAC said the rate back. */
data class DriverStats(
    val rateConfirmed: Boolean,
    val transfers: Long,
    val errors: Long,
    val underruns: Long,
    /** The rate the DAC asks for, Hz; 0 without feedback. */
    val feedbackHz: Long,
    val report: String,
)

/** Android names a DAC "USB-Audio - X" in its audio list and "X" on the bus. */
fun sameDac(a: String?, b: String?): Boolean = !a.isNullOrEmpty() && !b.isNullOrEmpty() && (a.contains(b) || b.contains(a))

/** Our own USB driver: the DACs on the bus, Android's permission, the claimed DAC and its hardware volume. Thread safe by the caller. */
interface DacDriver {
    interface Events {
        fun attached()

        /** `ours`: the DAC that left is the one held. */
        fun detached(ours: Boolean)

        fun allowed()
    }

    /** Null where the driver can run at all. */
    fun problem(): String?

    fun dacs(): List<Dac>

    /** The chosen DAC, or any when none is chosen. A chosen one is never replaced. */
    fun find(wanted: String?): Dac? = dacs().firstOrNull { wanted == null || sameDac(wanted, it.name) }

    fun permitted(dac: Dac): Boolean

    /** Shows Android's question. Only from something the user just did. */
    fun ask(dac: Dac)

    val isOpen: Boolean

    /** The name of the DAC held, or "". */
    val name: String

    fun holds(dac: Dac): Boolean

    /** Claims the DAC and sets its volume, unless it is the one held. Null, or why not. */
    fun open(dac: Dac): String?

    /** The stereo formats the DAC held takes. */
    fun formats(): List<Formats.Format>

    /** Null, or why not. */
    fun configure(rate: Int, bits: Int): String?

    /** The sink for the configured stream; releasing it stops the stream, not the claim. */
    fun output(rate: Int, bits: Int): Output

    /** Null: the DAC held has no volume control, or none is held. */
    fun volume(): DacVolume?
    /** The rate the DAC played at when it would not take the song's; null while it does. */
    fun wrongRate(): Int? = null

    /** 1/256 dB, as the DAC said it back. */
    fun level(): Int

    /** A level the user chose; kept for this DAC. */
    fun choose(q: Int)

    /**
     * Hold the DAC's own volume at full and turn down in the app (AppVolume); [level] and [choose] are then the app's volume.
     * Call with nothing streaming. False: the DAC did not take it.
     */
    fun holdFull(on: Boolean): Boolean = true

    /** The samples are turned down in the app, so what leaves is not the file's. */
    fun turnsDown(): Boolean = false

    fun stats(): DriverStats

    /** Hands the DAC back to Android. Its volume stays as it is. */
    fun close()
}
