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
import androidx.core.content.ContextCompat

private const val PERMISSION = "app.dreepy.player.USB_PERMISSION"

/**
 * [DacDriver] over the native engine in src/main/cpp ([Engine]): the old app's UsbDriver.java. To be replaced by a
 * manager over BitPerfect-Android-DAC's unchanged code (docs/next/NATIVE.md).
 */
class EngineDriver(private val context: Context, private val events: DacDriver.Events) : DacDriver {
    private val usb = context.getSystemService(Context.USB_SERVICE) as UsbManager?
    private val levels = DacLevels(context)
    private var device: UsbDevice? = null
    private var connection: UsbDeviceConnection? = null
    private var volume: DacVolume? = null
    private var level = 0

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

    override fun problem(): String? {
        if (usb == null) return "This phone has no USB host support"
        // reported to hang the phone when an app takes the DAC from its audio offload (BitPerfect-Android-DAC)
        if (Build.VERSION.SDK_INT >= 31 && (Build.SOC_MANUFACTURER.equals("Xiaomi", true) || // the chip's maker, not the phone's
                (Build.SOC_MANUFACTURER + Build.SOC_MODEL + Build.HARDWARE).lowercase().contains("xring"))
        ) {
            return "Dreepy's USB driver is off on this phone: its chip has been seen to freeze when an app takes the DAC"
        }
        return Engine.load()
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
        val d = device(dac) ?: return "${dac.name} is not connected"
        val c = usb?.openDevice(d) ?: return "Android could not open ${dac.name}"
        val error = Engine.nativeOpen(c.fileDescriptor, d.vendorId, d.productId, dac.name, qualcomm())
        if (error != null) {
            c.close()
            return "${dac.name}: $error"
        }
        device = d
        connection = c
        val range = Engine.nativeVolumeRange()
        volume = if (range == null || range[1] <= range[0]) null else DacVolume(range[0], range[1], range[2])
        volume?.let {
            if (!set(levels.start(key(), it))) {
                close() // its level is not known: nothing is sent to it
                return "${dac.name} did not take a volume setting, so nothing is sent to it"
            }
        }
        return null
    }

    private fun key() = device!!.let { "${it.vendorId}:${it.productId}:${name(it)}" }

    private fun set(q: Int): Boolean {
        if (!Engine.nativeSetVolume(q)) return false
        level = q
        return true
    }

    override fun formats(): List<Formats.Format> {
        val flat = (if (device == null) null else Engine.nativeFormats()) ?: return emptyList()
        return (0 until flat.size / 2).map { Formats.Format(flat[2 * it], flat[2 * it + 1]) }
    }

    override fun configure(rate: Int, bits: Int): String? = Engine.nativeConfigure(rate, bits)

    override fun output(): Output = EngineOutput()

    override fun volume() = volume
    override fun level() = level

    override fun choose(q: Int) {
        if (device == null || volume == null || !set(q)) return
        levels.chose(key(), level)
    }

    override fun stats(): DriverStats {
        val e = Engine.nativeStats()
        return DriverStats(e[1] != 0L, e[2], e[3], e[4], e[6], Engine.nativeReport())
    }

    override fun close() {
        if (device == null) return
        Engine.nativeClose()
        connection?.close()
        device = null
        connection = null
        volume = null
    }

    private fun isDac(d: UsbDevice) = (0 until d.interfaceCount).map(d::getInterface).any { f ->
        f.interfaceClass == UsbConstants.USB_CLASS_AUDIO && f.interfaceSubclass == 2 && (0 until f.endpointCount).map(f::getEndpoint).any {
            it.direction == UsbConstants.USB_DIR_OUT && it.type == UsbConstants.USB_ENDPOINT_XFER_ISOC
        }
    }

    private fun name(d: UsbDevice): String = d.productName?.trim().orEmpty().ifEmpty { "USB DAC ${d.vendorId}:${d.productId}" }

    private fun qualcomm(): Boolean {
        val maker = if (Build.VERSION.SDK_INT >= 31) Build.SOC_MANUFACTURER else ""
        return maker.equals("QTI", true) || maker.equals("Qualcomm", true) || Build.HARDWARE.equals("qcom", true)
    }
}
