package app.dreepy.player.usb;

/** A byte ring. Not thread safe: Stream guards it. */
public final class Ring {

    private final byte[] data;
    private int read, size;

    public Ring(int capacity) {
        data = new byte[capacity];
    }

    public int size() {
        return size;
    }

    public int free() {
        return data.length - size;
    }

    /** Takes what fits; returns how much that was. */
    public int put(byte[] from, int length) {
        int n = Math.min(length, free());
        int write = (read + size) % data.length;
        int first = Math.min(n, data.length - write);
        System.arraycopy(from, 0, data, write, first);
        System.arraycopy(from, first, data, 0, n - first);
        size += n;
        return n;
    }

    /** Copies up to `length` bytes without taking them; skip() takes them. */
    public int peek(byte[] to, int length) {
        int n = Math.min(length, size);
        int first = Math.min(n, data.length - read);
        System.arraycopy(data, read, to, 0, first);
        System.arraycopy(data, 0, to, first, n - first);
        return n;
    }

    public void skip(int n) {
        n = Math.min(n, size);
        read = (read + n) % data.length;
        size -= n;
    }

    public void clear() {
        read = size = 0;
    }
}
