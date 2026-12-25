package app.dreepy.player.usb;

/**
 * Between the player and an Output: the ring, and the thread that feeds the output as fast as it takes, so the DAC's clock sets the pace.
 * write() holds the player back while enough waits.
 */
public final class Stream {

    public interface Listener {
        /** The output refused to take more: it is gone. */
        void gone();

        /** Asked before each write: false when the sound would go anywhere but the DAC. */
        boolean routed();
    }

    private final Output out;
    private final Listener listener;
    private final int frameBytes, prefill, high;
    private final Ring ring;
    private final byte[] chunk;
    private final Thread thread;
    private boolean playing, started, draining, closed, starving, lost;
    private long written, dropped, skipped;
    /** For [speed]: when this run of playing began, and where the count stood once it had settled. */
    private final int rate;
    private long since, markAt, markFrames;
    java.util.function.LongSupplier clock = System::nanoTime;
    private int starved;

    /** `rate` frames a second of `frameBytes` each. Holds two seconds; starts once 0.4 s are there; write() waits above 0.65 s. */
    public Stream(Output out, int rate, int frameBytes, Listener listener) {
        this.out = out;
        this.listener = listener;
        this.frameBytes = frameBytes;
        this.rate = rate;
        prefill = rate * 2 / 5 * frameBytes;
        high = rate * 13 / 20 * frameBytes;
        ring = new Ring(rate * 2 * frameBytes);
        chunk = new byte[rate / 50 * frameBytes]; // 20 ms
        thread = new Thread(this::run, "Dreepy:usb");
        thread.setPriority(Thread.MAX_PRIORITY);
        thread.start();
    }

    /**
     * Takes all of it, waiting while enough is queued. While paused it never waits (the thread that would unpause may be this one):
     * what the ring cannot hold then is dropped and counted. False: the output is gone or closed.
     */
    public synchronized boolean write(byte[] data, int length) {
        length -= length % frameBytes;
        while (!closed && !lost && playing && ring.size() > high) {
            try {
                wait(20);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        if (closed || lost) return false;
        dropped += (length - ring.put(data, length)) / frameBytes;
        notifyAll();
        return true;
    }

    public synchronized boolean playing() {
        return playing;
    }

    public synchronized boolean alive() {
        return !closed && !lost;
    }

    public synchronized int queued() {
        return ring.size() / frameBytes;
    }

    /** Frames that left since the last flush: the output's word where it has one. */
    public synchronized long framesPlayed() {
        long own = closed ? -1 : out.played();
        return own < 0 ? framesWritten() : own;
    }

    /** Throws away what waits, mid-song (the DAC got louder). The dropped frames count as gone by, so the position stays right. */
    public synchronized void drop() {
        if (closed) return;
        written += ring.size();
        skipped += ring.size() / frameBytes;
        since = 0;
        out.pause();
        out.flush();
        ring.clear();
        started = false;
        if (playing) out.play();
        notifyAll();
    }

    public synchronized void play() {
        if (closed || playing) return;
        playing = true;
        since = 0;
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
        written = 0;
        since = 0;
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

    /** Frames thrown away mid-song by [drop]: heard as a jump forward. */
    public synchronized long framesSkipped() {
        return skipped;
    }

    /**
     * How fast the sound has been leaving against the clock, 1 being right; 0 until a few seconds of one run are there.
     * The first second of a run is left out: that is the output filling its buffer.
     */
    public synchronized double speed() {
        if (closed || !playing || draining || since == 0 || markAt == 0) return 0;
        double seconds = (clock.getAsLong() - markAt) / 1e9;
        return seconds < 3 ? 0 : (framesPlayed() - markFrames) / (double) rate / seconds;
    }

    private void measure() {
        long now = clock.getAsLong();
        if (since == 0) {
            since = now;
            markAt = 0;
        } else if (markAt == 0 && now - since >= 1_000_000_000L) {
            markAt = now;
            markFrames = framesPlayed();
        }
    }

    private void run() {
        while (true) {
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
                            measure();
                        }
                    }
                } else if (playing && started && !draining && !starving) {
                    starving = true;
                    since = 0;
                    starved++;
                    started = false; // fills up again before it goes on
                }
                if (playing && draining && ring.size() == 0) out.drain();
                if (took > 0) notifyAll(); // room for write()
                if (gone) {
                    lost = true;
                    playing = false;
                    out.pause();
                    out.flush();
                    ring.clear();
                    notifyAll();
                } else if (took == 0) {
                    try {
                        wait(playing && ring.size() > 0 ? 5 : playing && draining ? 20 : 100);
                    } catch (InterruptedException e) {
                        return;
                    }
                }
            }
            // outside the lock: this calls back into the manager
            if (gone) {
                listener.gone();
                return;
            }
        }
    }
}
