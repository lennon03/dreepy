package app.dreepy.player.usb

import androidx.compose.runtime.Immutable

/** Which way to the DAC the user asked for. `id` is what is saved and what [Route] takes. */
enum class RouteChoice(val id: String, val label: String) {
    AUTO("auto", "Automatic"),
    MIXER("mixer", "Android's bit-perfect mixer"),
    DRIVER("usb", "Dreepy's USB driver"),
}

/** The DAC's volume in dB. */
data class DacDb(val db: Double, val min: Double, val max: Double)

/** The stream that is open. `mixer`: null on our driver, and the other way round for `driver`. */
@Immutable
data class UsbStatus(
    val device: String,
    val rate: Int,
    val bits: Int,
    /** The file's integer depth, 0 for lossy formats. */
    val sourceBits: Int,
    /** The route's word: Android confirmed its bit-perfect mixer, or the DAC said the rate back and transfers go out. */
    val confirmed: Boolean,
    val mixer: MixerFigures?,
    val driver: DriverStats?,
    val volume: DacDb?,
    val starved: Int,
    val dropped: Long,
    val written: Long,
    val queued: Int,
    /** "DAC at full": the sound is turned down in the app. */
    val turnedDown: Boolean = false,
    /** Frames jumped over because the DAC got louder. */
    val skipped: Long = 0,
    /** Sound that left against the clock: 1 is right, 0 not measured yet. */
    val speed: Double = 0.0,
) {
    /** The file's 16 or 24-bit samples arrive as they are. A float holds 24 bits, so a 32-bit file does not. */
    val exact: Boolean get() = (sourceBits == 16 || sourceBits == 24) && bits >= sourceBits

    val bitPerfect: Boolean get() = exact && confirmed && !turnedDown
}

const val DEFAULT_STEPS = 15
val STEP_CHOICES = listOf(15, 30, 60)

/** What the settings page shows. */
@Immutable
data class UsbUi(
    val on: Boolean = false,
    /** Null: whichever is connected. */
    val device: String? = null,
    val follow: Boolean = false,
    val route: RouteChoice = RouteChoice.AUTO,
    val pure: Boolean = false,
    /** "DAC at full, volume in Dreepy" (our driver only). */
    val full: Boolean = false,
    /** The DAC's own preamp, on top of the file: never above 0 dB. */
    val preampDb: Double = 0.0,
    /** The DAC's own volume limit, in percent of the volume's way from -64 to 0 dB. */
    val limit: Int = 100,
    /** Presses of a volume key, or marks of the slider, from the bottom of the DAC's volume to its top. */
    val steps: Int = DEFAULT_STEPS,
    /** The song of the player goes to the DAC. */
    val active: Boolean = false,
    /** Why it does not, while the setting is on. */
    val note: String? = null,
    /** Our driver could play it, once Android's USB permission is given. */
    val needsPermission: Boolean = false,
    val status: UsbStatus? = null,
    val sdk: Int = 0,
    /** Why neither route can run here. */
    val problem: String? = null,
    /** Why our own driver cannot. */
    val driverProblem: String? = null,
    /** `formats` are the mixer's. */
    val devices: List<MixerDevice> = emptyList(),
)
