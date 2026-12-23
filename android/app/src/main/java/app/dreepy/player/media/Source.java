package app.dreepy.player.media;

import java.io.EOFException;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;

/** A file read at any place, so tags cost a few small reads and not the whole song. */
public final class Source {
    private final FileChannel file;
    public final long size;

    public Source(FileChannel file) throws IOException {
        this.file = file;
        this.size = file.size(); // throws for a pipe: that provider is left to the web reader
    }

    /** Exactly `n` bytes at `at`. */
    public byte[] read(long at, int n) throws IOException {
        if (at < 0 || n < 0 || at + n > size) throw new EOFException();
        ByteBuffer b = ByteBuffer.allocate(n);
        while (b.hasRemaining()) if (file.read(b, at + b.position()) < 0) throw new EOFException();
        return b.array();
    }

    /** As many as there are, up to `n`. */
    public byte[] upTo(long at, int n) throws IOException {
        return read(at, (int) Math.max(0, Math.min(n, size - at)));
    }
}
