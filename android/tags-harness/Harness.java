// The app's tag reader on a computer, for web/android/tags.java.test.ts and the scan's page check: a JSON line per file given.
import app.dreepy.player.media.Levels;
import app.dreepy.player.media.Source;
import app.dreepy.player.media.Tags;
import java.io.PrintStream;
import java.io.RandomAccessFile;

public class Harness {
    public static void main(String[] args) throws Exception {
        PrintStream out = new PrintStream(System.out, true, "UTF-8");
        if (args.length > 1 && args[0].equals("--levels")) { // amplitude: 16-bit, 24-bit and float samples of it, as bytes
            double a = Double.parseDouble(args[1]);
            for (int width : new int[] { 2, 3, -4 }) {
                double[] sum = new double[2];
                byte[] pcm = new byte[Math.abs(width) * 64];
                java.nio.ByteBuffer b = java.nio.ByteBuffer.wrap(pcm).order(java.nio.ByteOrder.LITTLE_ENDIAN);
                for (int i = 0; i < 64; i++) {
                    double v = i % 2 == 0 ? a : -a;
                    if (width == 2) b.putShort((short) Math.round(v * 32767));
                    else if (width == 3) { int x = (int) Math.round(v * 8388607); b.put((byte) x).put((byte) (x >> 8)).put((byte) (x >> 16)); }
                    else b.putFloat((float) v);
                }
                Levels.add(pcm, pcm.length, width, sum);
                out.println(Levels.byteOf(sum[0] / sum[1]));
            }
            byte[] spread = Levels.spread(new double[] { 1, 0, 0.25 }, 3.0);
            StringBuilder s = new StringBuilder();
            for (byte x : spread) s.append(x & 255).append(' ');
            out.println(s.toString().trim());
            out.println(Levels.places(20) + " " + Levels.places(600));
            return;
        }
        boolean picture = args.length > 0 && args[0].equals("--picture");
        for (String path : args) {
            if (path.equals("--picture")) continue;
            String line = "null";
            try (RandomAccessFile f = new RandomAccessFile(path, "r")) {
                Tags t = Tags.read(new Source(f.getChannel()), path.substring(path.lastIndexOf('.') + 1).toLowerCase(), picture);
                if (t != null) line = picture ? String.valueOf(t.pictureData == null ? -1 : t.pictureData.length) : t.json();
            } catch (Exception e) {
                System.err.println(path + ": " + e);
            }
            out.println(line);
        }
    }
}
