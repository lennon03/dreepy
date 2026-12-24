package app.dreepy.player.usb;

/**
 * The player's float samples as integer PCM, little endian. An integer sample s of depth b comes as s / 2^(b-1) (AudioSink), so a sample
 * nothing touched goes out as the file's own integer, shifted to the output's width.
 */
public final class Pcm {

    private Pcm() {}

    public static int bytes(int bits) {
        return bits / 8;
    }

    /** `count` floats of `in` into `out` from 0. Returns the bytes written. */
    public static int convert(float[] in, int count, byte[] out, int bits) {
        final double full = (double) (1L << (bits - 1));
        final long max = (1L << (bits - 1)) - 1, min = -(1L << (bits - 1));
        final int width = bytes(bits);
        int at = 0;
        for (int i = 0; i < count; i++) {
            double v = in[i];
            long q = Double.isNaN(v) ? 0 : Math.round(v * full);
            if (q > max) q = max;
            if (q < min) q = min;
            for (int b = 0; b < width; b++) out[at++] = (byte) (q >> (8 * b));
        }
        return at;
    }
}
