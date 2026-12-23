package app.dreepy.player.media;

/** The seek bars' levels, as web/core/web/wave.ts keeps them: one byte of RMS level per half second. */
public final class Levels {
    public static final double HALF = 0.5;
    /** More places than the bars can show are not read. */
    public static final int MOST = 140;

    private Levels() {}

    public static int places(double durationSec) {
        return (int) Math.max(1, Math.min(MOST, Math.ceil(durationSec / HALF)));
    }

    /** dB from -60, in quarters. */
    public static int byteOf(double energy) {
        return (int) Math.max(0, Math.min(255, Math.round((10 * Math.log10(energy + 1e-12) + 60) * 4)));
    }

    /** The energy measured at evenly spaced places, spread over every half second. */
    public static byte[] spread(double[] energy, double durationSec) {
        byte[] out = new byte[(int) Math.max(1, Math.ceil(durationSec / HALF))];
        for (int i = 0; i < out.length; i++) out[i] = (byte) byteOf(energy[(int) ((long) i * energy.length / out.length)]);
        return out;
    }

    /** Sum of squares and count of little-endian PCM: 2 (16-bit), 3, 4 (32-bit integer) bytes a sample, or -4 (float). */
    public static void add(byte[] pcm, int length, int width, double[] sumCount) {
        int step = Math.abs(width);
        for (int i = 0; i + step <= length; i += step) {
            double v;
            if (width == 2) v = (short) ((pcm[i] & 255) | (pcm[i + 1] << 8)) / 32768.0;
            else if (width == 3) v = (((pcm[i] & 255) << 8 | (pcm[i + 1] & 255) << 16 | pcm[i + 2] << 24) >> 8) / 8388608.0;
            else {
                int bits = (pcm[i] & 255) | (pcm[i + 1] & 255) << 8 | (pcm[i + 2] & 255) << 16 | pcm[i + 3] << 24;
                v = width == 4 ? bits / 2147483648.0 : Float.intBitsToFloat(bits);
            }
            sumCount[0] += v * v;
            sumCount[1]++;
        }
    }
}
