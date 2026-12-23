// The app's tag reader on a computer, for web/android/tags.java.test.ts and the scan's page check: a JSON line per file given.
import app.dreepy.player.media.Source;
import app.dreepy.player.media.Tags;
import java.io.PrintStream;
import java.io.RandomAccessFile;

public class Harness {
    public static void main(String[] args) throws Exception {
        PrintStream out = new PrintStream(System.out, true, "UTF-8");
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
