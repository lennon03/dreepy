package app.dreepy.player.sync;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * The phone's end of the library sync: a small HTTP server that only moves bytes. What gets copied is decided by the
 * website (web/core/sync). Plain Java, no Android imports, so it runs and is tested on a computer (android/sync-harness).
 */
public final class SyncServer {

    /** The music folder. */
    public interface Tree {
        interface Node {
            String name();
            boolean dir();
            long size();
        }
        Node root() throws IOException;
        List<? extends Node> list(Node dir) throws IOException;
        Node mkdir(Node dir, String name) throws IOException;
        Node create(Node dir, String name) throws IOException;
        InputStream read(Node file) throws IOException;
        OutputStream write(Node file) throws IOException;
        /** The file under its new name in the same folder. */
        Node rename(Node dir, Node file, String name) throws IOException;
        void delete(Node file) throws IOException;
        boolean writable();
    }

    /** What the phone's page answers: the manifest, fingerprints, playlist changes. JSON in, JSON out. */
    public interface App {
        byte[] handle(String name, byte[] body) throws Exception;
    }

    public interface Events {
        /** A new code to show: at the start, and after too many wrong ones. */
        void code(String code);
        /** A file arrived. */
        void received(String path);
    }

    static final int MAX_HEAD = 16 * 1024, MAX_JSON = 8 * 1024 * 1024;
    static final long MAX_FILE = 4L * 1024 * 1024 * 1024;
    static final int TRIES = 5;
    static final long LOCK_MS = 30_000;
    private static final Set<String> APP = Set.of("manifest", "prints", "apply");
    /** As web/core/sync/paths.ts and shared/tags.ts. */
    private static final Set<String> KINDS = Set.of("flac", "mp3", "m4a", "aac", "ogg", "opus", "wav", "webm", "ec3", "eac3", "lrc", "txt", "jpg", "jpeg", "png", "webp");
    private static final Pattern BAD = Pattern.compile("[\\x00-\\x1f\\x7f\"*:<>?\\\\|]");
    private static final Pattern RESERVED = Pattern.compile("^(con|prn|aux|nul|com\\d|lpt\\d)(\\.|$)", Pattern.CASE_INSENSITIVE);

    private final Tree tree;
    private final App app;
    private final Events events;
    private final SecureRandom random = new SecureRandom();
    private final Set<Socket> open = ConcurrentHashMap.newKeySet();
    // for all instances: the link writes into a folder through one of its own
    private static final Object writing = new Object();
    private ServerSocket server;
    private ThreadPoolExecutor pool;
    private String code;
    private int wrong;
    private long lockedUntil;

    public SyncServer(Tree tree, App app, Events events) {
        this.tree = tree;
        this.app = app;
        this.events = events;
    }

    /** Listens on the first of the ports that is free. */
    public synchronized int start(InetAddress address, int... ports) throws IOException {
        IOException last = null;
        for (int port : ports) {
            ServerSocket s = new ServerSocket();
            try {
                s.setReuseAddress(true);
                s.bind(new InetSocketAddress(address, port));
                server = s;
                break;
            } catch (IOException e) {
                s.close();
                last = e;
            }
        }
        if (server == null) throw last;
        pool = new ThreadPoolExecutor(0, 6, 10, TimeUnit.SECONDS, new SynchronousQueue<>());
        newCode();
        ServerSocket listening = server;
        new Thread(() -> accept(listening), "sync-server").start();
        return server.getLocalPort();
    }

    public synchronized void stop() {
        try {
            if (server != null) server.close();
        } catch (IOException ignored) {
            // closed all the same
        }
        server = null;
        for (Socket s : open) close(s); // a transfer under way fails, and its temporary file goes
        if (pool != null) pool.shutdown();
    }

    private void newCode() {
        code = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
        wrong = 0;
        events.code(code);
    }

    /** 200, 401 (wrong) or 429 (too many wrong ones: wait, and there is a new code). */
    private synchronized int check(String given) {
        if (System.nanoTime() < lockedUntil) return 429;
        if (given == null) return 401;
        if (MessageDigest.isEqual(given.getBytes(StandardCharsets.UTF_8), code.getBytes(StandardCharsets.UTF_8))) {
            wrong = 0;
            return 200;
        }
        if (++wrong < TRIES) return 401;
        lockedUntil = System.nanoTime() + LOCK_MS * 1_000_000;
        newCode();
        return 429;
    }

    private void accept(ServerSocket listening) {
        while (!listening.isClosed()) {
            try {
                Socket s = listening.accept();
                open.add(s);
                try {
                    pool.execute(() -> serve(s));
                } catch (RuntimeException full) {
                    close(s);
                }
            } catch (IOException e) {
                return;
            }
        }
    }

    private void close(Socket s) {
        open.remove(s);
        try {
            s.close();
        } catch (IOException ignored) {
            // gone already
        }
    }

    private static final class Failure extends Exception {
        final int status;
        Failure(int status, String message) {
            super(message);
            this.status = status;
        }
    }

    private void serve(Socket s) {
        try {
            s.setSoTimeout(30_000);
            InputStream in = new BufferedInputStream(s.getInputStream());
            OutputStream out = s.getOutputStream();
            try {
                request(in, out);
            } catch (Failure f) {
                json(out, f.status, "{\"error\":\"" + f.getMessage().replaceAll("[\"\\\\\\x00-\\x1f]", "'") + "\"}");
                // read what is still coming, or closing resets the connection before the answer is seen
                s.shutdownOutput();
                s.setSoTimeout(2_000);
                byte[] buf = new byte[8192];
                for (long left = 4 << 20; left > 0; ) {
                    int n = in.read(buf);
                    if (n < 0) break;
                    left -= n;
                }
            }
        } catch (IOException | RuntimeException ignored) {
            // the other side went away, or the server stopped
        } finally {
            close(s);
        }
    }

    private void request(InputStream in, OutputStream out) throws IOException, Failure {
        int[] left = { MAX_HEAD };
        String[] first = line(in, left).split(" ");
        if (first.length != 3) throw new Failure(400, "bad request");
        String method = first[0], target = first[1];
        Map<String, String> headers = new HashMap<>();
        for (String l = line(in, left); !l.isEmpty(); l = line(in, left)) {
            int at = l.indexOf(':');
            if (at > 0) headers.put(l.substring(0, at).trim().toLowerCase(Locale.ROOT), l.substring(at + 1).trim());
        }
        if (method.equals("OPTIONS")) { // the browser's question before the real request; it cannot carry the code
            head(out, 204, "text/plain", 0);
            out.flush();
            return;
        }
        int ok = check(headers.get("x-dreepy-code"));
        if (ok == 429) throw new Failure(429, "too many wrong codes: wait half a minute and use the new one");
        if (ok != 200) throw new Failure(401, "wrong code");

        int q = target.indexOf('?');
        String path = q < 0 ? target : target.substring(0, q);
        Map<String, String> query = new HashMap<>();
        if (q >= 0) {
            for (String pair : target.substring(q + 1).split("&")) {
                int at = pair.indexOf('=');
                if (at > 0) query.put(pair.substring(0, at), URLDecoder.decode(pair.substring(at + 1), "UTF-8"));
            }
        }

        if (method.equals("GET") && path.equals("/v1/hello")) {
            json(out, 200, "{\"app\":\"dreepy\",\"v\":1,\"writable\":" + tree.writable() + "}");
        } else if (method.equals("POST") && path.startsWith("/v1/app/") && APP.contains(path.substring(8))) {
            long length = length(headers, MAX_JSON);
            byte[] body = upTo(in, (int) length);
            if (body.length != length) throw new Failure(400, "the request was cut off");
            byte[] answer;
            try {
                answer = app.handle(path.substring(8), body);
            } catch (Exception e) {
                throw new Failure(503, "the phone could not do this: " + e.getMessage());
            }
            head(out, 200, "application/json", answer.length);
            out.write(answer);
            out.flush();
        } else if (path.equals("/v1/file") && (method.equals("GET") || method.equals("PUT"))) {
            String name = query.get("path");
            if (!safe(name)) throw new Failure(400, "this file name is not allowed");
            if (method.equals("GET")) send(name, out);
            else {
                try {
                    receive(name, "1".equals(query.get("replace")), in, length(headers, MAX_FILE));
                } catch (IOException | RuntimeException e) { // the storage said no: the other side is told, not cut off
                    throw new Failure(500, "the phone could not save it: " + e.getMessage());
                }
                events.received(name);
                json(out, 200, "{}");
            }
        } else {
            throw new Failure(404, "not found");
        }
    }

    private static long length(Map<String, String> headers, long max) throws Failure {
        long n;
        try {
            n = Long.parseLong(headers.get("content-length"));
        } catch (NumberFormatException e) {
            throw new Failure(411, "a length is needed");
        }
        if (n < 0 || n > max) throw new Failure(413, "too large");
        return n;
    }

    private static String line(InputStream in, int[] left) throws IOException, Failure {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        for (int c = in.read(); c != '\n'; c = in.read()) {
            if (c < 0) throw new IOException("closed");
            if (--left[0] < 0) throw new Failure(431, "headers too large");
            if (c != '\r') b.write(c);
        }
        return new String(b.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void head(OutputStream out, int status, String type, long length) throws IOException {
        String h = "HTTP/1.1 " + status + " \r\n"
            + "Content-Type: " + type + "\r\n"
            + "Content-Length: " + length + "\r\n"
            + "Cache-Control: no-store\r\n"
            + "Connection: close\r\n"
            // any page may ask; only one that has the code is answered
            + "Access-Control-Allow-Origin: *\r\n"
            + "Access-Control-Allow-Methods: GET, PUT, POST, OPTIONS\r\n"
            + "Access-Control-Allow-Headers: x-dreepy-code, content-type\r\n"
            + "Access-Control-Allow-Private-Network: true\r\n"
            + "Access-Control-Max-Age: 600\r\n\r\n";
        out.write(h.getBytes(StandardCharsets.US_ASCII));
    }

    private static void json(OutputStream out, int status, String body) throws IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        head(out, status, "application/json", b.length);
        out.write(b);
        out.flush();
    }

    // ---------- files ----------
    /** A path inside the folder, of a kind the library has (web/core/sync/paths.ts safePath). */
    static boolean safe(String path) {
        if (path == null || path.isEmpty() || path.length() > 1000) return false;
        String[] parts = path.split("/", -1);
        if (parts.length > 16) return false;
        for (String p : parts) {
            if (p.isEmpty() || p.startsWith(".") || p.endsWith(".") || p.endsWith(" ")) return false;
            if (BAD.matcher(p).find() || RESERVED.matcher(p).find() || p.getBytes(StandardCharsets.UTF_8).length > 240) return false;
        }
        String last = parts[parts.length - 1];
        return KINDS.contains(last.substring(last.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
    }

    private static String key(String name) {
        return Normalizer.normalize(name, Normalizer.Form.NFC).toLowerCase(Locale.ROOT);
    }

    private Tree.Node child(Tree.Node dir, String name) throws IOException {
        Tree.Node close = null;
        for (Tree.Node n : tree.list(dir)) {
            if (n.name().equals(name)) return n;
            if (key(n.name()).equals(key(name))) close = n; // names that differ in case are one file on a phone
        }
        return close;
    }

    private void send(String path, OutputStream out) throws IOException, Failure {
        Tree.Node at = tree.root();
        for (String part : path.split("/")) {
            at = at.dir() ? child(at, part) : null;
            if (at == null) throw new Failure(404, "no such file");
        }
        if (at.dir()) throw new Failure(404, "no such file");
        long size = at.size();
        try (InputStream file = tree.read(at)) {
            head(out, 200, "application/octet-stream", size);
            byte[] buf = new byte[64 * 1024];
            for (long left = size; left > 0; ) {
                int n = file.read(buf, 0, (int) Math.min(buf.length, left));
                if (n < 0) break; // shorter than listed: the other side sees it is cut off
                out.write(buf, 0, n);
                left -= n;
            }
            out.flush();
        }
    }

    /** A new file from a paired computer over the link: whole or not at all, and never over another. */
    public void take(String path, InputStream in, long length) throws IOException {
        if (!safe(path)) throw new IOException("not a name for a song");
        try {
            receive(path, false, in, length);
        } catch (Failure e) {
            throw new IOException(e.getMessage());
        }
    }

    /**
     * Written under a temporary name, checked, then renamed: a broken transfer leaves no file that looks whole and
     * touches nothing that is there. A replaced file is kept until the new one has its name.
     */
    private void receive(String path, boolean replace, InputStream in, long length) throws IOException, Failure {
        if (!tree.writable()) throw new Failure(403, "the phone has not allowed changes to its folder");
        synchronized (writing) {
            String[] parts = path.split("/");
            Tree.Node dir = tree.root();
            for (int i = 0; i < parts.length - 1; i++) {
                Tree.Node next = child(dir, parts[i]);
                if (next == null) next = tree.mkdir(dir, parts[i]);
                if (!next.dir()) throw new Failure(409, "a file is where a folder should be");
                dir = next;
            }
            String name = parts[parts.length - 1];
            for (Tree.Node n : tree.list(dir)) { // left by a transfer the app did not live to clean up
                if (!n.dir() && n.name().startsWith(".dreepy-") && n.name().endsWith(".part")) tree.delete(n);
            }
            Tree.Node old = child(dir, name);
            if (old != null && (old.dir() || !replace)) throw new Failure(409, "a file with this name is there already");

            Tree.Node temp = tree.create(dir, ".dreepy-" + Long.toHexString(random.nextLong()) + ".part");
            boolean done = false;
            try {
                try (OutputStream file = tree.write(temp)) {
                    byte[] buf = new byte[64 * 1024];
                    for (long left = length; left > 0; ) {
                        int n = in.read(buf, 0, (int) Math.min(buf.length, left));
                        if (n < 0) throw new Failure(400, "the transfer was cut off");
                        file.write(buf, 0, n);
                        left -= n;
                    }
                }
                Tree.Node written = child(dir, temp.name());
                if (written == null || written.size() != length) throw new Failure(500, "the file did not arrive whole (is the phone full?)");
                if (old == null) tree.rename(dir, written, name);
                else swap(dir, old, written);
                done = true;
            } finally {
                if (!done) {
                    Tree.Node rest = child(dir, temp.name());
                    if (rest != null) tree.delete(rest);
                }
            }
        }
    }

    private void swap(Tree.Node dir, Tree.Node old, Tree.Node written) throws IOException {
        String name = old.name();
        int dot = name.lastIndexOf('.');
        // a name the library shows: should the app die right here, the old file is in plain sight
        String aside = name.substring(0, dot) + " (before sync)" + name.substring(dot);
        for (int i = 2; child(dir, aside) != null; i++) aside = name.substring(0, dot) + " (before sync " + i + ")" + name.substring(dot);
        Tree.Node kept = tree.rename(dir, old, aside);
        try {
            tree.rename(dir, written, name);
        } catch (IOException | RuntimeException e) {
            tree.rename(dir, kept, name);
            throw e;
        }
        tree.delete(kept);
    }

    /** `InputStream.readNBytes` is not there below Android 13. Fewer bytes when the stream ends first. */
    private static byte[] upTo(InputStream in, int length) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(Math.min(length, 65536));
        byte[] buffer = new byte[65536];
        while (out.size() < length) {
            int n = in.read(buffer, 0, Math.min(buffer.length, length - out.size()));
            if (n < 0) break;
            out.write(buffer, 0, n);
        }
        return out.toByteArray();
    }
}
