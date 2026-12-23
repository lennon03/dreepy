package app.dreepy.player;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import app.dreepy.player.media.Source;
import app.dreepy.player.media.Tags;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

/**
 * A cover as an ordinary picture address of the app, so the page loads it for what is on screen and nothing else:
 * /_dreepy_cover?u=song&f=the folder's cover file&v=size and date&s=pixels. Made once, then kept in the app's cache.
 */
final class Covers {
    static final AtomicLong made = new AtomicLong(), none = new AtomicLong(), millis = new AtomicLong();
    private static final Object[] LOCKS = new Object[8]; // a few at once; a big picture takes memory
    static {
        for (int i = 0; i < LOCKS.length; i++) LOCKS[i] = new Object();
    }

    private Covers() {}

    static WebResourceResponse serve(Context context, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (!"/_dreepy_cover".equals(url.getPath()) || !"localhost".equals(url.getHost()) || request.isForMainFrame()) return null;
        String song = url.getQueryParameter("u"), folder = url.getQueryParameter("f"), version = url.getQueryParameter("v");
        int size = 96;
        try {
            size = Math.max(32, Math.min(1024, Integer.parseInt(url.getQueryParameter("s"))));
        } catch (NumberFormatException ignored) {
            // the small one
        }
        int px = size;
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store"); // kept here (the cache folder); a failure is tried again
        headers.put("Access-Control-Allow-Origin", "*");
        // made when first read: that is off the thread requests are taken on
        InputStream body = new InputStream() {
            private InputStream in;

            private InputStream in() {
                if (in == null) in = open(context, song, folder, version, px);
                return in;
            }

            @Override
            public int read() throws IOException {
                return in().read();
            }

            @Override
            public int read(byte[] b, int off, int len) throws IOException {
                return in().read(b, off, len);
            }

            @Override
            public void close() throws IOException {
                if (in != null) in.close();
            }
        };
        return new WebResourceResponse("image/jpeg", null, 200, "OK", headers, body);
    }

    /** The picture's bytes; none (an empty stream, which the page takes as no cover) when the song has none. */
    private static InputStream open(Context context, String song, String folder, String version, int size) {
        try {
            File dir = new File(context.getCacheDir(), "covers");
            dir.mkdirs();
            File file = new File(dir, hash(song + "\n" + folder + "\n" + version) + "-" + size + ".jpg");
            synchronized (LOCKS[(file.getName().hashCode() & 0x7fffffff) % LOCKS.length]) {
                if (!file.exists()) make(context, song, folder, size, file);
            }
            return new FileInputStream(file);
        } catch (Exception | OutOfMemoryError e) {
            return new ByteArrayInputStream(new byte[0]);
        }
    }

    private static void make(Context context, String song, String folder, int size, File file) throws IOException {
        long start = SystemClock.elapsedRealtime();
        Bitmap bitmap = null;
        // a file that cannot be opened now is not one without a picture: nothing is written
        context.getContentResolver().openFileDescriptor(Uri.parse(song), "r").close();
        byte[] embedded = embedded(context, Uri.parse(song));
        if (embedded != null) bitmap = decode(embedded, size);
        if (bitmap == null && folder != null) {
            try (InputStream in = context.getContentResolver().openInputStream(Uri.parse(folder))) {
                ByteArrayOutputStream all = new ByteArrayOutputStream();
                byte[] b = new byte[65536];
                for (int n; (n = in.read(b)) > 0 && all.size() < 32 << 20; ) all.write(b, 0, n);
                bitmap = decode(all.toByteArray(), size);
            }
        }
        // written aside and renamed: a half written picture is never served. Empty: known to have none.
        File part = new File(file.getPath() + ".part");
        try (FileOutputStream out = new FileOutputStream(part)) {
            if (bitmap != null) bitmap.compress(Bitmap.CompressFormat.JPEG, 85, out);
        }
        part.renameTo(file);
        (bitmap == null ? none : made).incrementAndGet();
        millis.addAndGet(SystemClock.elapsedRealtime() - start);
    }

    private static byte[] embedded(Context context, Uri uri) {
        String path = uri.getLastPathSegment();
        String ext = path == null ? "" : path.substring(path.lastIndexOf('.') + 1).toLowerCase();
        try (
            ParcelFileDescriptor fd = context.getContentResolver().openFileDescriptor(uri, "r");
            FileInputStream in = new FileInputStream(fd.getFileDescriptor())
        ) {
            Tags t = Tags.read(new Source(in.getChannel()), ext, true);
            if (t != null) return t.pictureData;
        } catch (Exception e) {
            // Android's reader below
        }
        try (MediaMetadataRetriever r = new MediaMetadataRetriever()) {
            r.setDataSource(context, uri);
            return r.getEmbeddedPicture();
        } catch (Exception e) {
            return null;
        }
    }

    private static Bitmap decode(byte[] data, int size) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, o);
        if (o.outWidth <= 0) return null;
        o.inSampleSize = 1;
        while (o.outWidth / (o.inSampleSize * 2) >= size) o.inSampleSize *= 2;
        o.inJustDecodeBounds = false;
        Bitmap b = BitmapFactory.decodeByteArray(data, 0, data.length, o);
        if (b == null || b.getWidth() <= size) return b;
        return Bitmap.createScaledBitmap(b, size, Math.max(1, b.getHeight() * size / b.getWidth()), true);
    }

    private static String hash(String s) throws Exception {
        StringBuilder out = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-1").digest(s.getBytes("UTF-8"))) out.append(String.format("%02x", b));
        return out.toString();
    }
}
