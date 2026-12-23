package app.dreepy.player.usb;

/** The native USB driver (src/main/cpp): one DAC at a time, claimed from Android through its file descriptor. */
public final class Engine {

    private Engine() {}

    private static boolean loaded;

    /** Null when the driver is there, else why not: an unexpected phone gets a reason, not a crash. */
    public static synchronized String load() {
        if (loaded) return null;
        try {
            System.loadLibrary("usb-1.0");
            System.loadLibrary("dreepyusb");
            loaded = true;
            return null;
        } catch (UnsatisfiedLinkError | SecurityException e) {
            return "Dreepy's USB driver cannot run on this phone (" + e.getMessage() + ")";
        }
    }

    public static native String nativeOpen(int fd, int vid, int pid, String name, boolean qualcomm);

    public static native void nativeClose();

    /** (rate, bits) pairs. */
    public static native int[] nativeFormats();

    /** {min, max, res} in 1/256 dB, or null: no volume control. */
    public static native int[] nativeVolumeRange();

    /** True once the DAC has said the value back. */
    public static native boolean nativeSetVolume(int q88);

    public static native String nativeConfigure(int rate, int bits);

    public static native int nativeWrite(byte[] data, int length);

    public static native void nativePause(boolean paused);

    public static native void nativeFlush();

    public static native void nativeStop();

    /** {streaming, rate confirmed, transfers sent, errors, ran empty, bits, feedback Hz or 0} */
    public static native long[] nativeStats();

    public static native String nativeReport();
}
