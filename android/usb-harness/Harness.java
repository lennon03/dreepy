// The plain classes of the app's USB output, on this machine's JVM (web/android/usb.java.test.ts). Silent: nothing plays.
import app.dreepy.player.usb.DacVolume;
import app.dreepy.player.usb.Formats;
import app.dreepy.player.usb.Output;
import app.dreepy.player.usb.Pcm;
import app.dreepy.player.usb.Ring;
import app.dreepy.player.usb.Route;
import app.dreepy.player.usb.Stream;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class Harness {

    static int failures;

    static void check(boolean ok, String what) {
        System.out.println((ok ? "ok " : "FAIL ") + what);
        if (!ok) failures++;
    }

    static long value(byte[] b, int i, int width) {
        long v = 0;
        for (int k = 0; k < width; k++) v |= (long) (b[i * width + k] & 0xff) << (8 * k);
        return v << (64 - 8 * width) >> (64 - 8 * width);
    }

    /** Every file sample as the WebView makes it, converted: the same number, shifted to the output's width. */
    static boolean exact(int source, int bits, boolean viaInt32) {
        int n = 1 << source;
        float[] in = new float[n];
        for (int i = 0; i < n; i++) {
            int k = i - n / 2;
            if (source == 16) in[i] = k < 0 ? k * (1.0f / 32768) : k * (1.0f / 32767);
            // 24-bit comes from FFmpeg as 32-bit integers (shifted up 8), which the WebView scales the same lopsided way
            else if (viaInt32) in[i] = k < 0 ? (k << 8) * (1.0f / 2147483648f) : (k << 8) * (1.0f / 2147483647f);
            else in[i] = k / 8388608f;
        }
        byte[] out = new byte[n * Pcm.bytes(bits)];
        Pcm.convert(in, n, out, bits, source);
        for (int i = 0; i < n; i++) {
            if (value(out, i, Pcm.bytes(bits)) != (long) (i - n / 2) << (bits - source)) return false;
        }
        return true;
    }

    /** An output that keeps what it gets, at most `step` bytes a write. */
    static class Fake implements Output {
        final ByteArrayOutputStream got = new ByteArrayOutputStream();
        boolean playing, released, dead;
        int flushes;

        public synchronized void play() {
            playing = true;
        }

        public synchronized void pause() {
            playing = false;
        }

        public synchronized void flush() {
            flushes++;
        }

        public synchronized int write(byte[] data, int length) {
            if (dead) return -1;
            if (!playing) return 0;
            int n = Math.min(length, 64);
            got.write(data, 0, n);
            return n;
        }

        public void release() {
            released = true;
        }
    }

    static class Heard implements Stream.Listener {
        volatile int low = -1;
        volatile boolean gone, routed = true;

        public void low(int frames) {
            low = frames;
        }

        public void gone() {
            gone = true;
        }

        public boolean routed() {
            return routed;
        }
    }

    static String route(String choice, boolean needed, String mixerFails) {
        List<String> tried = new ArrayList<>();
        Route.open(choice, needed, () -> {
            tried.add("mixer");
            return mixerFails;
        }, (why) -> {
            tried.add("driver(" + why + ")");
            return null;
        });
        return String.join(",", tried);
    }

    static void sleep(int ms) throws Exception {
        Thread.sleep(ms);
    }

    public static void main(String[] args) throws Exception {
        // a DAC's volume in 1/256 dB: -127..0 dB in 1 dB steps, then one that also amplifies, one that stops early
        DacVolume v = new DacVolume(-127 * 256, 0, 256);
        check(v.snap(DacVolume.NEW_DB) == -20 * 256, "a new DAC starts at -20 dB");
        check(v.snap(5) == 0 && v.snap(-200) == -127 * 256 && v.snap(-20.4) == -20 * 256, "levels stay in range, on the DAC's steps");
        check(v.step(-20 * 256, 1) == -18 * 256 && v.step(-256, 1) == 0 && v.step(0, 1) == 0, "a key press is 2 dB and ends at 0 dB");
        check(v.step(-64 * 256, -1) == -64 * 256 && v.step(-100 * 256, -1) == -100 * 256, "the keys never raise it going down");
        check(v.steps() == 32 && v.index(0) == 32 && v.at(32) == 0 && v.at(0) == -64 * 256 && v.at(v.index(-20 * 256)) == -20 * 256, "the system slider's steps");
        DacVolume loud = new DacVolume(-60 * 256, 12 * 256, 128);
        check(loud.snap(12) == 0 && loud.step(0, 1) == 0 && loud.topDb() == 0, "never above 0 dB, also where the DAC could");
        DacVolume narrow = new DacVolume(-12 * 256, -256, 384);
        check(narrow.snap(DacVolume.NEW_DB) == -12 * 256 && narrow.snap(0) <= -256 && narrow.at(narrow.steps()) == narrow.snap(0), "a narrow range with odd steps");

        check(exact(16, 16, false), "every 16-bit sample into 16 bits");
        check(exact(16, 24, false), "every 16-bit sample into 24 bits");
        check(exact(16, 32, false), "every 16-bit sample into 32 bits");
        check(exact(24, 24, false), "every 24-bit sample into 24 bits");
        check(exact(24, 32, false), "every 24-bit sample into 32 bits");
        check(exact(24, 24, true), "every 24-bit sample via 32-bit integers into 24 bits");
        check(exact(24, 32, true), "every 24-bit sample via 32-bit integers into 32 bits");

        byte[] out = new byte[64];
        Pcm.convert(new float[] {2f, -2f, Float.NaN, 0.5f}, 4, out, 24, 0);
        check(value(out, 0, 3) == 8388607 && value(out, 1, 3) == -8388608 && value(out, 2, 3) == 0 && value(out, 3, 3) == 4194304, "clips, silences NaN, processed samples keep their value");
        // processed sound from a 16-bit file keeps more than 16 bits
        Pcm.convert(new float[] {(1000.5f) / 32767}, 1, out, 24, 16);
        check(value(out, 0, 3) == 1000 * 256 + 128, "a processed sample of a 16-bit file is not rounded to 16 bits");

        Ring ring = new Ring(10);
        byte[] a = {1, 2, 3, 4, 5, 6, 7}, b = new byte[10];
        ring.put(a, 7);
        ring.skip(5);
        check(ring.put(a, 7) == 7 && ring.size() == 9, "ring wraps");
        check(ring.peek(b, 10) == 9 && Arrays.equals(Arrays.copyOf(b, 9), new byte[] {6, 7, 1, 2, 3, 4, 5, 6, 7}), "ring keeps the order over the wrap");
        check(ring.put(a, 7) == 1 && ring.free() == 0, "ring takes only what fits");

        // 1000 frames a second of 4 bytes: prefill 400 frames, room for 2000
        Fake fake = new Fake();
        Heard heard = new Heard();
        Stream stream = new Stream(fake, 1000, 4, heard);
        byte[] second = new byte[1200];
        for (int i = 0; i < second.length; i++) second[i] = (byte) i;
        stream.play();
        stream.push(second, 1200); // 300 frames
        sleep(100);
        check(fake.got.size() == 0, "waits for the prefill");
        stream.pause();
        stream.push(second, 1200);
        sleep(50);
        check(fake.got.size() == 0 && stream.queued() == 600, "nothing goes out while paused");
        stream.wake(100);
        stream.play();
        sleep(500);
        check(fake.got.size() == 2400 && heard.low <= 100 && heard.low >= 0, "everything goes out, and low() is told");
        byte[] got = fake.got.toByteArray();
        boolean same = true;
        for (int i = 0; i < got.length; i++) same &= got[i] == second[i % 1200];
        check(same, "byte for byte");
        check(stream.starved() == 1, "running empty is counted once");

        fake.got.reset();
        stream.push(second, 400); // 100 frames: less than the prefill
        sleep(100);
        check(fake.got.size() == 0, "fills up again after running empty");
        stream.drain();
        sleep(100);
        check(fake.got.size() == 400 && stream.starved() == 1, "drain plays out the rest, which is not an underrun");

        stream.pause();
        stream.push(second, 1200);
        stream.flush();
        check(stream.queued() == 0 && fake.flushes == 1 && !fake.playing, "flush drops what waits and stays paused");

        fake.got.reset();
        heard.routed = false; // the DAC left: Android would play on the speaker
        stream.play();
        for (int i = 0; i < 3; i++) stream.push(second, 1200);
        sleep(100);
        check(heard.gone && fake.got.size() == 0 && !fake.playing, "nothing is written once the route is not the DAC");
        stream.close();
        check(fake.released, "released");

        List<Formats.Format> dac = new ArrayList<>();
        for (int bits : new int[] {16, 24, 32}) dac.add(new Formats.Format(44100, bits));
        dac.add(new Formats.Format(96000, 16));
        check(Formats.choose(dac, 44100, 16).bits == 32, "the most bits at the file's rate");
        check(Formats.choose(dac, 96000, 24) == null, "no fewer bits than the file");
        check(Formats.why(dac, 96000, 24, "X").equals("This is a 24-bit file, and X takes fewer bits at 96 kHz"), "says so");
        check(Formats.choose(dac, 88200, 16) == null && Formats.why(dac, 88200, 16, "X").equals("X does not take 88.2 kHz"), "no other rate");
        check(Formats.why(new ArrayList<>(), 44100, 16, "X").startsWith("This phone does not offer"), "no bit-perfect at all");

        // the route: what was tried, in order
        check(route("auto", false, null).equals("mixer") && route("auto", false, "no").equals("mixer,driver(no)"), "automatic: the mixer, else the driver");
        check(route("auto", true, null).equals("driver(null)"), "automatic keeps a DAC that needed the driver on it");
        check(route("mixer", true, "no").equals("mixer") && route("usb", false, null).equals("driver(null)"), "a forced route never tries the other");

        System.exit(failures == 0 ? 0 : 1);
    }
}
