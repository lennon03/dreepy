package app.dreepy.player.usb;

/**
 * Between the page and an Output: the ring, and the thread that feeds the output as fast as it takes, so the DAC's clock sets the pace.
 * The page is told when a full ring has run down again (it holds its audio context meanwhile). Plain Java (android/usb-harness).
 */
public final class Stream {

    public interface Listener {
        /** The ring has run down to the frames asked for with wake(). */
        void low(int frames);

        /** The output refused to take more: it is gone. */
        void gone();

        /** Asked before each write: false when the sound would go anywhere but the DAC. */
        boolean routed();
    }

    private final Output out;
    private final Listener listener;
    private final int frameBytes, prefill;
    private final Ring ring;
    private final byte[] chunk;
    private final Thread thread;
    private boolean playing, started, draining, closed, starving;
    private int wakeAt = -1;
    private long written, dropped;
    private int starved;

    /** `rate` frames a second of `frameBytes` each. Holds two seconds; starts once 0.4 s are there. */
    public Stream(Output out, int rate, int frameBytes, Listener listener) {
        this.out = out;
        this.listener = listener;
        this.frameBytes = frameBytes;
        prefill = rate * 2 / 5 * frameBytes;
        ring = new Ring(rate * 2 * frameBytes);
        chunk = new byte[rate / 50 * frameBytes]; // 20 ms
        thread = new Thread(this::run, "Dreepy:usb");
        thread.setPriority(Thread.MAX_PRIORITY);
        thread.start();
    }

    /** Returns the frames now waiting. */
    public synchronized int push(byte[] data, int length) {
        int took = ring.put(data, length - length % frameBytes);
        dropped += (length - took) / frameBytes;
        notifyAll();
        return ring.size() / frameBytes;
    }

    public synchronized int queued() {
        return ring.size() / frameBytes;
    }

    /** Tell low() once no more than `frames` wait. */
    public synchronized void wake(int frames) {
        wakeAt = frames;
        notifyAll();
    }

    public synchronized void play() {
        if (closed || playing) return;
        playing = true;
        draining = false;
        out.play();
        notifyAll();
    }

    public synchronized void pause() {
        if (closed || !playing) return;
        playing = false;
        out.pause();
    }

    /** A seek or another song: what waits is dropped. */
    public synchronized void flush() {
        if (closed) return;
        out.pause();
        out.flush();
        ring.clear();
        started = draining = false;
        if (playing) out.play();
        notifyAll();
    }

    /** The song ended: what waits is played out, also less than the prefill. */
    public synchronized void drain() {
        draining = true;
        notifyAll();
    }

    public void close() {
        synchronized (this) {
            if (closed) return;
            closed = true;
            playing = false;
            out.pause();
            out.flush();
            ring.clear();
            notifyAll();
        }
        if (Thread.currentThread() != thread) {
            try {
                thread.join(1000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        out.release();
    }

    /** Times the ring ran empty while it should have been playing. */
    public synchronized int starved() {
        return starved;
    }

    public synchronized long framesWritten() {
        return written / frameBytes;
    }

    public synchronized long framesDropped() {
        return dropped;
    }

    private void run() {
        while (true) {
            int low = -1;
            boolean gone = false;
            synchronized (this) {
                if (closed) return;
                int took = 0;
                if (!started && (ring.size() >= prefill || (draining && ring.size() > 0))) started = true;
                if (playing && started && ring.size() > 0) {
                    starving = false;
                    if (!listener.routed()) gone = true;
                    else {
                        int n = ring.peek(chunk, chunk.length);
                        took = out.write(chunk, n);
                        if (took < 0) gone = true;
                        else {
                            ring.skip(took);
                            written += took;
                        }
                    }
                } else if (playing && started && !draining && !starving) {
                    starving = true;
                    starved++;
                    started = false; // fills up again before it goes on
                }
                if (wakeAt >= 0 && ring.size() / frameBytes <= wakeAt) {
                    low = ring.size() / frameBytes;
                    wakeAt = -1;
                }
                if (gone) {
                    playing = false;
                    out.pause();
                    out.flush();
                    ring.clear();
                } else if (took == 0 && low < 0) {
                    try {
                        wait(playing && ring.size() > 0 ? 5 : 100);
                    } catch (InterruptedException e) {
                        return;
                    }
                }
            }
            // outside the lock: these call back into the plugin
            if (low >= 0) listener.low(low);
            if (gone) {
                listener.gone();
                return;
            }
        }
    }
}
