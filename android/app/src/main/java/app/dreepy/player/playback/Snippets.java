package app.dreepy.player.playback;

import android.content.Context;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import android.os.SystemClock;
import app.dreepy.player.media.Levels;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;

/** A song's levels from short pieces decoded across it, several places at once: the whole file of a hi-res song takes far longer. */
public final class Snippets {
    public static final int WORKERS = 3;
    private static final long PIECE_US = 60_000, LIMIT_MS = 10_000;

    private Snippets() {}

    /** Null: this phone cannot do it (the web reader tries). */
    public static byte[] read(Context context, Uri uri, double durationSec, ExecutorService pool) {
        if (durationSec <= 0) return null;
        int places = Levels.places(durationSec);
        double[] energy = new double[places];
        long deadline = SystemClock.elapsedRealtime() + LIMIT_MS;
        List<Future<Boolean>> parts = new ArrayList<>();
        for (int w = 0; w < WORKERS; w++) {
            int from = w * places / WORKERS, to = (w + 1) * places / WORKERS;
            parts.add(pool.submit(() -> part(context, uri, durationSec, energy, from, to, deadline)));
        }
        boolean ok = true;
        for (Future<Boolean> p : parts) {
            try {
                ok &= p.get();
            } catch (Exception e) {
                ok = false;
            }
        }
        return ok ? Levels.spread(energy, durationSec) : null;
    }

    private static boolean part(Context context, Uri uri, double durationSec, double[] energy, int from, int to, long deadline) throws IOException {
        if (from == to) return true;
        MediaExtractor in = new MediaExtractor();
        MediaCodec codec = null;
        try {
            in.setDataSource(context, uri, null);
            MediaFormat format = null;
            for (int i = 0; i < in.getTrackCount() && format == null; i++) {
                MediaFormat f = in.getTrackFormat(i);
                if (f.getString(MediaFormat.KEY_MIME).startsWith("audio/")) {
                    in.selectTrack(i);
                    format = f;
                }
            }
            if (format == null) return false;
            String mime = format.getString(MediaFormat.KEY_MIME);
            boolean raw = mime.equals("audio/raw"); // WAV: nothing to decode
            if (!raw) {
                codec = MediaCodec.createDecoderByType(mime);
                codec.configure(format, null, null, 0);
                codec.start();
            }
            int width = width(format);
            byte[] pcm = new byte[1 << 16];
            ByteBuffer sample = raw ? ByteBuffer.allocate(1 << 20) : null;
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean started = false; // flushed too early, a codec forgets its setup
            for (int place = from; place < to; place++) {
                in.seekTo((long) ((place + 0.5) * durationSec / energy.length * 1e6), MediaExtractor.SEEK_TO_CLOSEST_SYNC);
                double[] sum = new double[2];
                long got = 0, first = -1;
                if (raw) {
                    while (got < PIECE_US) {
                        int n = in.readSampleData(sample, 0);
                        if (n <= 0) break;
                        long at = in.getSampleTime();
                        if (first < 0) first = at;
                        got = at - first;
                        if (pcm.length < n) pcm = new byte[n];
                        sample.position(0);
                        sample.get(pcm, 0, n);
                        sample.clear();
                        Levels.add(pcm, n, width, sum);
                        if (!in.advance()) break;
                    }
                } else {
                    if (started) codec.flush();
                    boolean fed = false, done = false;
                    int buffers = 0;
                    while (!done && (got < PIECE_US || buffers < 2)) {
                        if (SystemClock.elapsedRealtime() > deadline) return false;
                        if (!fed) {
                            int i = codec.dequeueInputBuffer(2000);
                            if (i >= 0) {
                                int n = in.readSampleData(codec.getInputBuffer(i), 0);
                                if (n < 0) {
                                    codec.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                    fed = true;
                                } else {
                                    codec.queueInputBuffer(i, 0, n, in.getSampleTime(), 0);
                                    in.advance();
                                }
                            }
                        }
                        int o = codec.dequeueOutputBuffer(info, 2000);
                        if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) width = width(codec.getOutputFormat());
                        if (o < 0) continue;
                        started = true;
                        if (info.size > 0) {
                            if (first < 0) first = info.presentationTimeUs;
                            got = info.presentationTimeUs - first;
                            // the first piece after a jump can be half made (an MP3 frame leans on the one before)
                            if (buffers++ > 0 || (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                                if (pcm.length < info.size) pcm = new byte[info.size];
                                ByteBuffer out = codec.getOutputBuffer(o);
                                out.position(info.offset);
                                out.get(pcm, 0, info.size);
                                Levels.add(pcm, info.size, width, sum);
                            }
                        }
                        done = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                        codec.releaseOutputBuffer(o, false);
                    }
                }
                energy[place] = sum[1] > 0 ? sum[0] / sum[1] : 0;
                if (SystemClock.elapsedRealtime() > deadline) return false;
            }
            return true;
        } catch (RuntimeException e) {
            return false;
        } finally {
            if (codec != null) codec.release();
            in.release();
        }
    }

    private static int width(MediaFormat f) {
        int encoding = f.containsKey(MediaFormat.KEY_PCM_ENCODING) ? f.getInteger(MediaFormat.KEY_PCM_ENCODING) : AudioFormat.ENCODING_PCM_16BIT;
        if (encoding == AudioFormat.ENCODING_PCM_FLOAT) return -4;
        if (encoding == AudioFormat.ENCODING_PCM_8BIT) throw new IllegalStateException(); // the web reader's
        if (encoding == 21) return 3; // ENCODING_PCM_24BIT_PACKED
        return encoding == 22 ? 4 : 2; // ENCODING_PCM_32BIT
    }
}
