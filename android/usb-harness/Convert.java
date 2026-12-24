// The app's converter on floats from stdin (little endian): java Convert <bits> <sourceBits>. For scripts/e2e-android.ts.
import app.dreepy.player.usb.Pcm;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

public class Convert {
    public static void main(String[] args) throws Exception {
        int bits = Integer.parseInt(args[0]), source = Integer.parseInt(args[1]);
        byte[] in = System.in.readAllBytes();
        float[] floats = new float[in.length / 4];
        ByteBuffer.wrap(in).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(floats);
        byte[] out = new byte[floats.length * Pcm.bytes(bits)];
        Pcm.convert(floats, floats.length, out, bits, source);
        System.out.write(out);
        System.out.flush();
    }
}
