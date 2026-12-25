package app.dreepy.player.usb;

/**
 * A DAC's hardware volume control, in the 1/256 dB it speaks: what may be set (never above 0 dB), the steps of the volume keys and of
 * the system's slider. Plain Java (tested on the JVM).
 */
public final class DacVolume {

    /** Where a DAC never seen before starts: nothing else turns this output down. */
    public static final double NEW_DB = -20;

    private static final int STEP = 2 * 256, FLOOR = -64 * 256;

    private final int min, res, top, bottom, stride, max;

    /** The same control with `count` presses from its bottom to its top, as nearly as the DAC's own steps allow. */
    public DacVolume in(int count) {
        return new DacVolume(min, max, res, Math.max(1, Math.round((float) (top - bottom) / Math.max(1, count) / res)) * res);
    }

    public DacVolume(int min, int max, int res) {
        this(min, max, res, Math.max(1, Math.round((float) STEP / Math.max(1, res))) * Math.max(1, res));
    }

    private DacVolume(int min, int max, int res, int stride) {
        this.max = max;
        this.min = min;
        this.res = Math.max(1, res);
        top = down(Math.max(min, Math.min(0, max)));
        this.stride = stride;
        // the slider and the keys end at -64 dB (where the DAC goes lower, that is silence enough)
        bottom = Math.max(min, Math.min(top, down(FLOOR)));
    }

    private int down(int q) {
        return q <= min ? min : min + (q - min) / res * res;
    }

    /** The nearest value the DAC has, for a level in dB. */
    public int snap(double db) {
        double q = Math.max(min, Math.min(top, db * 256));
        int on = min + (int) Math.round((q - min) / res) * res;
        return Math.max(min, Math.min(top, on));
    }

    /** One press of a volume key. */
    public int step(int q, int direction) {
        return Math.max(Math.min(bottom, q), Math.min(top, q + direction * stride));
    }

    public int steps() {
        return (top - bottom + stride - 1) / stride;
    }

    public int index(int q) {
        return Math.max(0, Math.min(steps(), steps() - (top - q + stride / 2) / stride));
    }

    public int at(int index) {
        return Math.max(bottom, top - (steps() - Math.max(0, Math.min(steps(), index))) * stride);
    }

    public double topDb() {
        return top / 256.0;
    }

    public double bottomDb() {
        return bottom / 256.0;
    }
}
