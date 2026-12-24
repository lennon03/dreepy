package app.dreepy.player.usb;

/**
 * A way to the DAC: PCM in, at the DAC's own pace. Android's bit-perfect mixer is one (MixerOutput); a USB driver of our own would be
 * the second.
 */
public interface Output {
    void play();

    /** Stops at once and keeps what was taken. */
    void pause();

    /** Drops what was taken and not heard. Only while paused. */
    void flush();

    /** Takes what it has room for without waiting; returns the bytes taken, or a negative number when it is gone. */
    int write(byte[] data, int length);

    void release();

    /** Called again and again once everything was written and the song is over. */
    default void drain() {
    }

    /** Frames that have left since the last flush, or -1 when only what was taken is known. */
    default long played() {
        return -1;
    }
}
