package app.dreepy.player.usb;

import java.util.List;

/** Which of the DAC's bit-perfect formats a song gets, or why none. Plain Java (tested on the JVM). */
public final class Formats {

    private Formats() {}

    /** A format the DAC takes bit-perfect, in stereo. bits: 16, 24 or 32 (integers). */
    public static final class Format {
        public final int rate, bits;

        public Format(int rate, int bits) {
            this.rate = rate;
            this.bits = bits;
        }
    }

    /** The most bits the DAC has at the song's rate (the processed sound has more than the file), never fewer than the file's. Null: none. */
    public static Format choose(List<Format> offered, int rate, int sourceBits) {
        Format best = null;
        for (Format f : offered) {
            if (f.rate != rate || f.bits < Math.min(sourceBits, 32)) continue;
            if (best == null || f.bits > best.bits) best = f;
        }
        return best;
    }

    /** Why choose() gave null. */
    public static String why(List<Format> offered, int rate, int sourceBits, String device) {
        if (offered.isEmpty()) return "This phone does not offer bit-perfect output for " + device;
        for (Format f : offered) {
            if (f.rate == rate) return "This is a " + sourceBits + "-bit file, and " + device + " takes fewer bits at " + khz(rate);
        }
        return device + " does not take " + khz(rate);
    }

    public static String khz(int rate) {
        return (rate % 1000 == 0 ? String.valueOf(rate / 1000) : String.format("%.1f", rate / 1000.0)) + "\u00a0kHz";
    }
}
