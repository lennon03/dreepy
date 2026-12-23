package app.dreepy.player.usb;

/**
 * The page's float samples as integer PCM, little endian. Samples that were never touched come out as the file's own integers: the
 * WebView turns 16-bit PCM into floats lopsidedly (/32768 below zero, /32767 above; measured in Chromium), 24-bit ones evenly.
 * Plain Java: tested on this machine's JVM (android/usb-harness).
 */
public final class Pcm {

    private Pcm() {}

    public static int bytes(int bits) {
        return bits / 8;
    }

    /** `count` floats of `in` into `out` from 0. sourceBits: the file's, 0 when it has no integer samples. Returns the bytes written. */
    public static int convert(float[] in, int count, byte[] out, int bits, int sourceBits) {
        final double full = (double) (1L << (bits - 1));
        final long max = (1L << (bits - 1)) - 1, min = -(1L << (bits - 1));
        final int width = bytes(bits);
        final boolean lopsided = sourceBits == 16 && bits >= 16;
        int at = 0;
        for (int i = 0; i < count; i++) {
            double v = in[i];
            if (Double.isNaN(v)) v = 0;
            long q;
            if (lopsided && v > 0) {
                double s = v * 32767;
                long k = Math.round(s);
                // an untouched sample is a whole number but for float rounding: shift it as it is
                q = Math.abs(s - k) <= s * 0x1p-23 ? k << (bits - 16) : Math.round(s * (1L << (bits - 16)));
            } else {
                q = Math.round(v * full);
            }
            if (q > max) q = max;
            if (q < min) q = min;
            for (int b = 0; b < width; b++) out[at++] = (byte) (q >> (8 * b));
        }
        return at;
    }
}
