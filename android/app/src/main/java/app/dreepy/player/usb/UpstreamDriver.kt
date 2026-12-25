package app.dreepy.player.usb

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbManager
import android.os.Build
import android.util.Log
import androidx.core.content.ContextCompat
import com.bitperfect.usbbridge.nativebridge.DacProfile
import com.bitperfect.usbbridge.nativebridge.InspectResult
import com.bitperfect.usbbridge.nativebridge.NativeLogListener
import com.bitperfect.usbbridge.nativebridge.NativeUsbAudioBridge
import com.bitperfect.usbbridge.nativebridge.StreamTelemetry
import com.bitperfect.usbbridge.platform.SocCompatibilityProfile
import com.bitperfect.usbbridge.platform.SocVendor
import java.nio.ByteBuffer
import kotlin.math.roundToInt

private const val PERMISSION = "app.dreepy.player.USB_PERMISSION"

/** The engine's buffer, its default; [EngineOutput] keeps it between the marks that go with it. */
private const val BUFFER_MS = 250

/** A volume read that gets no answer: long enough for any DAC, short enough not to be felt. */
private const val READ_MS = 100

private val rateReadBack = Regex("""UAC2 ClockSource #\d+ locked: requested=(\d+) Hz, readback=(\d+) Hz""")

/**
 * [DacDriver] over BitPerfect-Android-DAC's native bridge, following its UsbDacManager's order: open the device, hand
 * its file descriptor over with the starting volume, prepare the stream, push frames. Ours on top: the volume rules,
 * and the DAC's own answer for every volume write and for the rate.
 */
class UpstreamDriver(private val context: Context, private val events: DacDriver.Events) : DacDriver, DacEngine {
    private val usb = context.getSystemService(Context.USB_SERVICE) as UsbManager?
    private val levels = DacLevels(context)
    private val soc by lazy { SocCompatibilityProfile.detect() }
    private var device: UsbDevice? = null
    private var connection: UsbDeviceConnection? = null
    private var profile: DacProfile? = null
    private var report = ""
    @Volatile private var volume: DacVolume? = null
    private val app = AppVolume(::set)
    private var holds = false
    /** The feature unit channel that answered the last read: 0 the master, 1 the left. */
    private var answers = 0
    @Volatile private var level = 0
    private var rateConfirmed = false
    @Volatile private var askedInstead: Int? = null

    /** The native log's last lines, for Diagnostics, and its word for the rate. */
    private val log = ArrayDeque<String>()
    private var readBack: Pair<Int, Int>? = null

    private val failure: String? by lazy {
        try {
            NativeUsbAudioBridge.setLogListener(object : NativeLogListener {
                override fun onNativeLog(level: Int, message: String) = heard(level, message)
            })
            null
        } catch (e: Throwable) { // an unexpected phone gets a reason, not a crash
            "Dreepy's USB driver cannot run on this phone (${e.message})"
        }
    }

    init {
        val filter = IntentFilter(PERMISSION).apply {
            addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
        }
        ContextCompat.registerReceiver(context, object : BroadcastReceiver() {
            @Suppress("DEPRECATION")
            override fun onReceive(c: Context, intent: Intent) {
                val d = intent.getParcelableExtra<UsbDevice>(UsbManager.EXTRA_DEVICE)
                if (intent.action == PERMISSION) {
                    if (intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)) events.allowed()
                } else if (d != null && isDac(d)) {
                    if (intent.action == UsbManager.ACTION_USB_DEVICE_ATTACHED) events.attached()
                    else events.detached(device?.deviceId == d.deviceId)
                }
            }
        }, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    private fun heard(priority: Int, message: String) {
        synchronized(log) {
            rateReadBack.find(message)?.let { readBack = it.groupValues[1].toInt() to it.groupValues[2].toInt() }
            if (priority >= 2) { // warnings and errors
                log.addLast(message)
                if (log.size > 12) log.removeFirst()
            }
        }
    }

    override fun problem(): String? {
        if (usb == null) return "This phone has no USB host support"
        // reported to hang the phone when an app takes the DAC from its audio offload (BitPerfect-Android-DAC)
        if (soc.vendor == SocVendor.XRING) {
            return "Dreepy's USB driver is off on this phone: its chip has been seen to freeze when an app takes the DAC"
        }
        return failure
    }

    private fun devices(): List<UsbDevice> = usb?.deviceList?.values?.filter(::isDac).orEmpty()

    override fun dacs(): List<Dac> = devices().map { Dac(it.deviceId, name(it)) }

    private fun device(dac: Dac) = devices().firstOrNull { it.deviceId == dac.id }

    override fun permitted(dac: Dac): Boolean = device(dac)?.let { usb?.hasPermission(it) } == true

    override fun ask(dac: Dac) {
        val d = device(dac) ?: return
        val intent = Intent(PERMISSION).setPackage(context.packageName)
        val flags = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0 // Android adds the answer to it
        usb?.requestPermission(d, PendingIntent.getBroadcast(context, 0, intent, flags))
    }

    override val isOpen get() = device != null
    override val name get() = device?.let(::name).orEmpty()

    override fun holds(dac: Dac) = device?.deviceId == dac.id

    override fun open(dac: Dac): String? {
        if (holds(dac)) return null
        close()
        problem()?.let { return it }
        val d = device(dac) ?: return "${dac.name} is not connected"
        val c = usb?.openDevice(d) ?: return "Android could not open ${dac.name}"
        val key = "${d.vendorId}:${d.productId}:${name(d)}"
        val result = NativeUsbAudioBridge.openAndInspect(
            c.fileDescriptor, d.vendorId, d.productId, dac.name, levels.wanted(key), soc.useQualcommPalPreWarm,
        )
        if (result is InspectResult.Failure) {
            c.close()
            return "${dac.name}: ${result.error}"
        }
        val found = (result as InspectResult.Success).profile
        device = d
        connection = c
        profile = found
        report = result.report
        volume = null
        answers = 0
        app.gone()
        if (found.hasHardwareVolume) {
            val min = found.volumeMinDb ?: -127.0
            val max = found.volumeMaxDb ?: 0.0
            if (max > min) {
                val v = DacVolume((min * 256).roundToInt(), (max * 256).roundToInt(), 1)
                if (!set(levels.start(key, v))) {
                    close() // its level is not known: nothing is sent to it
                    return "${dac.name} did not take a volume setting, so nothing is sent to it"
                }
                volume = v
                if (holds) app.hold(level, v.snap(0.0))
            }
        }
        NativeUsbAudioBridge.setBufferDurationMs(BUFFER_MS)
        return null
    }

    /** Writes the volume and asks the DAC what it has now. Never leaves it above 0 dB. */
    private fun set(q: Int): Boolean {
        var wanted = q
        repeat(3) {
            if (NativeUsbAudioBridge.setHardwareVolumeDb(wanted / 256.0).isFailure) return false
            val now = readVolume() ?: return false
            if (now <= 0) {
                level = now
                return true
            }
            wanted -= 256 // the DAC's step rounded it up past 0 dB
        }
        return false
    }

    /** GET_CUR on the feature unit: the engine only knows what it sent. 1/256 dB, or null. */
    private fun readVolume(): Int? {
        val p = profile ?: return null
        val c = connection ?: return null
        val request = if (p.uacVersion.contains('2')) 0x01 else 0x81
        val index = (p.featureUnitId shl 8) or (p.controlInterface and 0xff)
        val data = ByteArray(2)
        // The master control, else the left channel's. A DAC with only per-channel controls fails or times out on the
        // master, so the one that answered is asked first from then on: every press of a volume key reads the level back.
        for (channel in if (answers == 1) intArrayOf(1, 0) else intArrayOf(0, 1)) {
            if (c.controlTransfer(0xa1, request, (0x02 shl 8) or channel, index, data, 2, READ_MS) == 2) {
                answers = channel
                return ((data[0].toInt() and 0xff) or (data[1].toInt() shl 8))
            }
        }
        return null
    }

    override fun formats(): List<Formats.Format> = profile?.playbackStreams.orEmpty()
        .filter { it.isPcm && it.channels == 2 && !it.format.contains("float", ignoreCase = true) }
        .flatMap { s -> s.sampleRates.map { it to s.bitResolution } }
        .distinct()
        .map { Formats.Format(it.first, it.second) }

    override fun configure(rate: Int, bits: Int): String? = prepare(rate, bits)

    override fun prepare(rate: Int, bits: Int): String? {
        rateConfirmed = false
        askedInstead = null
        synchronized(log) { readBack = null }
        val got = NativeUsbAudioBridge.prepareCaptureStream(rate, bits).getOrElse { return it.message ?: "the stream would not open" }
        if (got.channels != 2 || got.dacBitResolution != bits) {
            stop()
            return "it offers no stereo $bits-bit stream at $rate Hz"
        }
        // the engine goes on whatever the DAC answers: the rate is checked here
        val answered = if (profile?.uacVersion?.contains('2') == true) {
            synchronized(log) { readBack?.takeIf { it.first == rate }?.second }
        } else {
            readRate(got.altSetting)
        }
        if (answered != null && answered != rate) {
            stop()
            return "it stayed at $answered Hz instead of $rate Hz"
        }
        rateConfirmed = answered == rate
        return null
    }

    /** UAC1: GET_CUR of the sampling frequency on the streaming endpoint, or null. */
    private fun readRate(altSetting: Int): Int? {
        val endpoint = profile?.playbackStreams?.firstOrNull { it.altSetting == altSetting }?.dataEndpoint ?: return null
        val data = ByteArray(3)
        if (connection?.controlTransfer(0xa2, 0x81, 0x0100, endpoint, data, 3, 500) != 3) return null
        return (data[0].toInt() and 0xff) or ((data[1].toInt() and 0xff) shl 8) or ((data[2].toInt() and 0xff) shl 16)
    }

    override fun push(frames: ByteBuffer, count: Int, code: Int): Int =
        NativeUsbAudioBridge.pushCapturedPcmFrames(frames, count, code)

    override fun telemetry(): StreamTelemetry = NativeUsbAudioBridge.getTelemetry()

    override fun stop() {
        if (device != null) NativeUsbAudioBridge.stopStream()
    }

    override fun output(rate: Int, bits: Int): Output = GainOutput(EngineOutput(this, rate, bits) { askedInstead = it }, bits, app::gain)

    override fun volume() = volume

    override fun wrongRate() = askedInstead
    override fun level() = app.heard ?: level

    override fun holdFull(on: Boolean): Boolean {
        holds = on
        val v = volume ?: return true
        return if (on) app.hold(level, v.snap(0.0)) else app.release()
    }

    override fun turnsDown() = app.gain() < 1.0

    override fun choose(q: Int) {
        val d = device ?: return
        if (volume == null) return
        app.heard?.let {
            app.choose(q)
            levels.chose("${d.vendorId}:${d.productId}:${name(d)}", app.heard!!)
            return
        }
        val before = level
        if (!set(q)) {
            set(before)
            return
        }
        levels.chose("${d.vendorId}:${d.productId}:${name(d)}", level)
    }

    override fun stats(): DriverStats {
        val t = telemetry()
        val warnings = synchronized(log) { log.joinToString("\n") }
        return DriverStats(
            rateConfirmed, t.packetsSubmitted, t.transferErrors, t.underruns, if (t.usingFeedback) t.feedbackHz.toLong() else 0,
            listOf(soc.diagnosticSummary(), report, warnings).filter { it.isNotEmpty() }.joinToString("\n"),
        )
    }

    override fun close() {
        if (device == null) return
        app.release() // the DAC goes back to what was heard before it is let go
        app.gone()
        try {
            NativeUsbAudioBridge.close(restoreUnityVolume = false) // the DAC's volume stays: nothing raises it by itself
        } catch (e: RuntimeException) {
            Log.w("Dreepy", "closing the DAC", e)
        }
        connection?.close()
        device = null
        connection = null
        profile = null
        volume = null
        report = ""
    }

    private fun isDac(d: UsbDevice) = (0 until d.interfaceCount).map(d::getInterface).any { f ->
        f.interfaceClass == UsbConstants.USB_CLASS_AUDIO && f.interfaceSubclass == 2 && (0 until f.endpointCount).map(f::getEndpoint).any {
            it.direction == UsbConstants.USB_DIR_OUT && it.type == UsbConstants.USB_ENDPOINT_XFER_ISOC
        }
    }

    private fun name(d: UsbDevice): String = d.productName?.trim().orEmpty().ifEmpty { "USB DAC ${d.vendorId}:${d.productId}" }
}
