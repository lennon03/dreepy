package app.dreepy.player;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import app.dreepy.player.usb.DacVolume;
import app.dreepy.player.usb.Engine;
import app.dreepy.player.usb.Formats;
import java.util.ArrayList;
import java.util.List;

/**
 * Android's side of Dreepy's own USB driver (usb/Engine): the DACs on the bus, the permission, the claimed DAC and its hardware volume,
 * remembered per DAC. Main thread only.
 */
final class UsbDriver {

    interface Events {
        void attached();

        void detached(boolean ours);

        void allowed();
    }

    private static final String PERMISSION = "app.dreepy.player.USB_PERMISSION";

    private final Context context;
    private final UsbManager usb;
    private final Events events;
    private final SharedPreferences levels;

    private UsbDevice device;
    private UsbDeviceConnection connection;
    /** A DAC that needed this driver keeps it until it is unplugged: Android's mixer would play it at another level. */
    private String needed;
    private DacVolume volume;
    private int level; // q8.8 dB, as the DAC said it back

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        @SuppressWarnings("deprecation")
        public void onReceive(Context c, Intent intent) {
            UsbDevice d = intent.getParcelableExtra(UsbManager.EXTRA_DEVICE);
            if (PERMISSION.equals(intent.getAction())) {
                if (intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)) events.allowed();
            } else if (d != null && isDac(d)) {
                if (UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(intent.getAction())) events.attached();
                else {
                    if (same(needed, name(d))) needed = null;
                    events.detached(device != null && device.getDeviceId() == d.getDeviceId());
                }
            }
        }
    };

    UsbDriver(Context context, Events events) {
        this.context = context;
        this.events = events;
        usb = (UsbManager) context.getSystemService(Context.USB_SERVICE);
        levels = context.getSharedPreferences("dac-volume", Context.MODE_PRIVATE);
        IntentFilter filter = new IntentFilter(PERMISSION);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_DETACHED);
        ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    void destroy() {
        close();
        context.unregisterReceiver(receiver);
    }

    /** Null where the driver can run at all. */
    String problem() {
        if (usb == null) return "This phone has no USB host support";
        // reported to hang the phone when an app takes the DAC from its audio offload (BitPerfect-Android-DAC)
        if (Build.VERSION.SDK_INT >= 31 && (Build.SOC_MANUFACTURER.equalsIgnoreCase("Xiaomi") // the chip's maker, not the phone's
            || (Build.SOC_MANUFACTURER + Build.SOC_MODEL + Build.HARDWARE).toLowerCase().contains("xring"))) {
            return "Dreepy's USB driver is off on this phone: its chip has been seen to freeze when an app takes the DAC";
        }
        return Engine.load();
    }

    private static boolean qualcomm() {
        String maker = Build.VERSION.SDK_INT >= 31 ? Build.SOC_MANUFACTURER : "";
        return maker.equalsIgnoreCase("QTI") || maker.equalsIgnoreCase("Qualcomm") || Build.HARDWARE.equalsIgnoreCase("qcom");
    }

    private static boolean isDac(UsbDevice d) {
        for (int i = 0; i < d.getInterfaceCount(); i++) {
            UsbInterface f = d.getInterface(i);
            if (f.getInterfaceClass() != UsbConstants.USB_CLASS_AUDIO || f.getInterfaceSubclass() != 2) continue;
            for (int e = 0; e < f.getEndpointCount(); e++) {
                if (f.getEndpoint(e).getDirection() == UsbConstants.USB_DIR_OUT
                    && f.getEndpoint(e).getType() == UsbConstants.USB_ENDPOINT_XFER_ISOC) return true;
            }
        }
        return false;
    }

    static String name(UsbDevice d) {
        String product = d.getProductName();
        return product == null || product.trim().isEmpty() ? "USB DAC " + d.getVendorId() + ":" + d.getProductId() : product.trim();
    }

    /** Android names a DAC "USB-Audio - X" in its audio list and "X" on the bus. */
    static boolean same(String a, String b) {
        return a != null && b != null && !a.isEmpty() && !b.isEmpty() && (a.contains(b) || b.contains(a));
    }

    List<UsbDevice> dacs() {
        List<UsbDevice> found = new ArrayList<>();
        if (usb != null) {
            for (UsbDevice d : usb.getDeviceList().values()) if (isDac(d)) found.add(d);
        }
        return found;
    }

    /** The chosen DAC, or any when none is chosen. A chosen one is never replaced. */
    UsbDevice find(String wanted) {
        for (UsbDevice d : dacs()) if (wanted == null || same(wanted, name(d))) return d;
        return null;
    }

    boolean permitted(UsbDevice d) {
        return usb.hasPermission(d);
    }

    /** Shows Android's question. Only from something the user just did. */
    void ask(UsbDevice d) {
        Intent intent = new Intent(PERMISSION).setPackage(context.getPackageName());
        int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0; // Android adds the answer to it
        usb.requestPermission(d, PendingIntent.getBroadcast(context, 0, intent, flags));
    }

    /** It plays through the driver: the next songs do too. */
    void keep() {
        needed = name();
    }

    boolean needed(String wanted) {
        return needed != null && (wanted == null || same(wanted, needed));
    }

    void forget() {
        needed = null;
    }

    boolean isOpen() {
        return device != null;
    }

    boolean holds(UsbDevice d) {
        return device != null && device.getDeviceId() == d.getDeviceId();
    }

    String name() {
        return device == null ? "" : name(device);
    }

    /** Claims the DAC and sets its volume, unless it is the one held. Null, or why not. */
    String open(UsbDevice d) {
        if (holds(d)) return null;
        close();
        UsbDeviceConnection c = usb.openDevice(d);
        if (c == null) return "Android could not open " + name(d);
        String error = Engine.nativeOpen(c.getFileDescriptor(), d.getVendorId(), d.getProductId(), name(d), qualcomm());
        if (error != null) {
            c.close();
            return name(d) + ": " + error;
        }
        device = d;
        connection = c;
        int[] range = Engine.nativeVolumeRange();
        volume = range == null || range[1] <= range[0] ? null : new DacVolume(range[0], range[1], range[2]);
        if (volume != null && !set(volume.snap(levels.getFloat(key(), (float) DacVolume.NEW_DB)))) {
            close(); // its level is not known: nothing is sent to it
            return name(d) + " did not take a volume setting, so nothing is sent to it";
        }
        return null;
    }

    private String key() {
        return device.getVendorId() + ":" + device.getProductId() + ":" + name(device);
    }

    private boolean set(int q) {
        if (!Engine.nativeSetVolume(q)) return false;
        level = q;
        return true;
    }

    List<Formats.Format> formats() {
        List<Formats.Format> list = new ArrayList<>();
        if (device == null) return list;
        int[] flat = Engine.nativeFormats();
        for (int i = 0; flat != null && i + 1 < flat.length; i += 2) list.add(new Formats.Format(flat[i], flat[i + 1]));
        return list;
    }

    DacVolume volume() {
        return volume;
    }

    double levelDb() {
        return level / 256.0;
    }

    int level() {
        return level;
    }

    /** A level the user chose, kept for this DAC. */
    void choose(int q) {
        if (device == null || volume == null || !set(q)) return;
        levels.edit().putFloat(key(), (float) levelDb()).apply();
    }

    /** Hands the DAC back to Android. Its volume stays as it is: nothing raises it by itself. */
    void close() {
        if (device == null) return;
        Engine.nativeClose();
        connection.close();
        device = null;
        connection = null;
        volume = null;
    }
}
