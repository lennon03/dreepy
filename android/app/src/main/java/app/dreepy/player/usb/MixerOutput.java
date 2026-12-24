package app.dreepy.player.usb;

import android.media.AudioTrack;

/** Android 14's own bit-perfect mixer: an AudioTrack in the mixer attributes' format (AndroidMixer sets those). */
public final class MixerOutput implements Output {

    private final AudioTrack track;

    public MixerOutput(AudioTrack track) {
        this.track = track;
    }

    @Override
    public void play() {
        track.play();
    }

    @Override
    public void pause() {
        track.pause();
    }

    @Override
    public void flush() {
        track.flush();
    }

    @Override
    public int write(byte[] data, int length) {
        return track.write(data, 0, length, AudioTrack.WRITE_NON_BLOCKING);
    }

    @Override
    public long played() {
        return track.getPlaybackHeadPosition() & 0xffffffffL;
    }

    @Override
    public void release() {
        track.release();
    }
}
