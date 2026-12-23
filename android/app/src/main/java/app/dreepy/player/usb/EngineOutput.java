package app.dreepy.player.usb;

/** Dreepy's own USB driver as an Output. release() ends the streaming; the DAC stays claimed (UsbDriver). */
public final class EngineOutput implements Output {

    @Override
    public void play() {
        Engine.nativePause(false);
    }

    @Override
    public void pause() {
        Engine.nativePause(true);
    }

    @Override
    public void flush() {
        Engine.nativeFlush();
    }

    @Override
    public int write(byte[] data, int length) {
        return Engine.nativeWrite(data, length);
    }

    @Override
    public void release() {
        Engine.nativeStop();
    }
}
