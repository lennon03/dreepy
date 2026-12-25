package app.dreepy.player.link;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * The phone's end of the lasting link with a paired computer (docs/next/LINK.md; the computer's end is desktop/sync/src/link.rs:
 * keep them in step). Plain Java with no Android imports, so it runs and is tested on a computer.
 *
 * <p>Only paired computers get anything done: every request is sealed (AES-256-GCM) with a key made at pairing, which never
 * crosses the network, and carries a counter that must rise, so it cannot be replayed. Pairing needs the window to be opened
 * on the phone, shows the same six digits on both sides and waits for a yes on the phone.
 */
public final class LinkServer {
    /** A paired computer. */
    public static final class Peer {
        public final String id, name, receive, send;
        public Peer(String id, String name, String receive, String send) {
            this.id = id;
            this.name = name;
            this.receive = receive;
            this.send = send;
        }
    }

    public interface Store {
        Peer peer(String id);
        void add(Peer peer);
        /** The last counter seen from this computer. */
        long last(String id);
        void setLast(String id, long counter);
    }

    public interface App {
        /** A request of a paired computer, JSON in and out. May block (the computer's long poll). */
        byte[] handle(String peer, byte[] body) throws Exception;
    }

    public interface Events {
        /** A computer asks to pair; `answer` it after the user compared the number. */
        void pairing(String name, int number);
    }

    static final int MAX_BODY = 8 * 1024 * 1024, MAX_HEAD = 8 * 1024, HELLOS = 5, BAD = 10;
    static final long BAD_MS = 60_000;
    private static final byte[] X509 = hexBytes("3059301306072a8648ce3d020106082a8648ce3d030107034200");

    private final Store store;
    private final App app;
    private final Events events;
    private final String phoneId, phoneName;
    private final SecureRandom random = new SecureRandom();
    private final Set<Socket> open = ConcurrentHashMap.newKeySet();
    private final Map<InetAddress, long[]> bad = new HashMap<>();
    private ServerSocket server;
    private DatagramSocket discovery;
    private ThreadPoolExecutor pool;

    // the pairing window
    private long windowEnds;
    private int hellos;
    private Session session;

    private static final class Session {
        String id;
        byte[] commit, nonce, pub;
        KeyPair keys;
        Peer waiting;
        String state = "new";
    }

    public LinkServer(Store store, App app, Events events, String phoneId, String phoneName) {
        this.store = store;
        this.app = app;
        this.events = events;
        this.phoneId = phoneId;
        this.phoneName = phoneName.replaceAll("[\\r\\n]", " ");
    }

    /** Listens on the first free port, and answers on `discoveryPort` (0: not at all) where it is. */
    public synchronized int start(InetAddress address, int discoveryPort, int... ports) throws IOException {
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
        pool = new ThreadPoolExecutor(0, 8, 10, TimeUnit.SECONDS, new SynchronousQueue<>());
        ServerSocket listening = server;
        new Thread(() -> accept(listening), "link-server").start();
        if (discoveryPort > 0) {
            try {
                DatagramSocket d = new DatagramSocket(null);
                d.setReuseAddress(true);
                d.bind(new InetSocketAddress(discoveryPort));
                discovery = d;
                new Thread(() -> answerWhere(d), "link-discovery").start();
            } catch (IOException ignored) {
                // the computer then needs the address
            }
        }
        return server.getLocalPort();
    }

    public synchronized void stop() {
        try {
            if (server != null) server.close();
        } catch (IOException ignored) {
            // closed all the same
        }
        server = null;
        if (discovery != null) discovery.close();
        discovery = null;
        for (Socket s : open) close(s);
        if (pool != null) pool.shutdown();
        closePairing();
    }

    public synchronized void openPairing(long ms) {
        windowEnds = System.nanoTime() + ms * 1_000_000;
        hellos = 0;
        session = null;
    }

    public synchronized void closePairing() {
        windowEnds = 0;
        session = null;
    }

    /** The user's answer to `Events.pairing`. */
    public synchronized void answer(boolean yes) {
        if (session == null || session.waiting == null || !"waiting".equals(session.state)) return;
        if (yes) {
            store.add(session.waiting);
            session.state = "accepted";
        } else {
            session.state = "refused";
        }
        windowEnds = System.nanoTime() + 10_000_000_000L; // long enough for the computer to hear the answer
        hellos = HELLOS;
    }

    private void answerWhere(DatagramSocket socket) {
        byte[] buf = new byte[64];
        while (!socket.isClosed()) {
            try {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                socket.receive(p);
                if (p.getLength() != 20 || !new String(buf, 0, 4, StandardCharsets.US_ASCII).equals("DRLK")) continue;
                if (store.peer(new String(buf, 4, 16, StandardCharsets.US_ASCII)) == null || !local(p.getAddress())) continue;
                ServerSocket s = server;
                if (s == null) continue;
                byte[] out = Arrays.copyOf(buf, 22);
                out[20] = (byte) (s.getLocalPort() >> 8);
                out[21] = (byte) s.getLocalPort();
                socket.send(new DatagramPacket(out, out.length, p.getSocketAddress()));
            } catch (IOException e) {
                if (socket.isClosed()) return;
            }
        }
    }

    static boolean local(InetAddress a) {
        byte[] b = a.getAddress();
        boolean shared = b.length == 4 && b[0] == 100 && (b[1] & 0xc0) == 64;
        return a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || shared;
    }

    private synchronized boolean shut(InetAddress from) {
        long[] b = bad.get(from);
        return b != null && b[0] >= BAD && System.nanoTime() - b[1] < BAD_MS * 1_000_000;
    }

    private synchronized void strike(InetAddress from) {
        long[] b = bad.get(from);
        if (b == null || System.nanoTime() - b[1] >= BAD_MS * 1_000_000) {
            if (bad.size() > 256) bad.clear();
            bad.put(from, b = new long[] {0, System.nanoTime()});
        }
        b[0]++;
    }

    private void accept(ServerSocket listening) {
        while (!listening.isClosed()) {
            try {
                Socket s = listening.accept();
                if (!local(s.getInetAddress()) || shut(s.getInetAddress())) {
                    s.close();
                    continue;
                }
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

    private void serve(Socket s) {
        try {
            s.setSoTimeout(15_000);
            InputStream in = new BufferedInputStream(s.getInputStream());
            OutputStream out = s.getOutputStream();
            String[] first = line(in).split(" ");
            Map<String, String> headers = new HashMap<>();
            int head = 0;
            for (String l = line(in); !l.isEmpty(); l = line(in)) {
                head += l.length();
                if (head > MAX_HEAD) throw new IOException("head too long");
                int colon = l.indexOf(':');
                if (colon > 0) headers.put(l.substring(0, colon).trim().toLowerCase(java.util.Locale.ROOT), l.substring(colon + 1).trim());
            }
            if (first.length < 2 || !first[0].equals("POST")) {
                reply(out, 404, new byte[0]);
                return;
            }
            long length = Long.parseLong(headers.getOrDefault("content-length", "0"));
            boolean link = first[1].equals("/link");
            if (length < 0 || length > (link ? MAX_BODY : 2048)) {
                reply(out, 413, new byte[0]);
                return;
            }
            if (link) link(s, in, out, headers.get("x-dreepy-peer"), (int) length);
            else pairing(s, out, first[1], fields(read(in, (int) length)));
        } catch (IOException | RuntimeException | GeneralSecurityException ignored) {
            // the other side went away or sent nonsense
        } finally {
            close(s);
        }
    }

    private void link(Socket s, InputStream in, OutputStream out, String id, int length)
            throws IOException, GeneralSecurityException {
        Peer peer = id == null ? null : store.peer(id);
        if (peer == null) {
            strike(s.getInetAddress());
            reply(out, 401, new byte[0]);
            return;
        }
        byte[] sealed = read(in, length);
        byte[] plain;
        try {
            plain = open(peer.receive, "dreepy-link c2s " + peer.id, sealed);
        } catch (GeneralSecurityException e) {
            strike(s.getInetAddress());
            reply(out, 401, new byte[0]);
            return;
        }
        if (plain.length < 8) {
            reply(out, 400, new byte[0]);
            return;
        }
        long counter = ByteBuffer.wrap(plain, 0, 8).getLong();
        synchronized (store) {
            long last = store.last(peer.id);
            if (counter <= last) {
                reply(out, 409, ("last=" + last + "\n").getBytes(StandardCharsets.UTF_8));
                return;
            }
            store.setLast(peer.id, counter);
        }
        byte[] answer;
        try {
            answer = app.handle(peer.id, Arrays.copyOfRange(plain, 8, plain.length));
        } catch (Exception e) {
            reply(out, 500, new byte[0]);
            return;
        }
        // unpaired while it was handled: nothing more goes to it
        if (store.peer(peer.id) == null) {
            reply(out, 401, new byte[0]);
            return;
        }
        reply(out, 200, seal(peer.send, "dreepy-link s2c " + peer.id + " " + counter, answer));
    }

    private void pairing(Socket s, OutputStream out, String path, Map<String, String> q)
            throws IOException, GeneralSecurityException {
        StringBuilder answer = new StringBuilder();
        int status = 200;
        String name = null;
        int number = 0;
        synchronized (this) {
            if (System.nanoTime() > windowEnds) {
                status = 403;
            } else if (path.equals("/pair/hello")) {
                if (++hellos > HELLOS) {
                    status = 429;
                } else {
                    Session n = new Session();
                    n.commit = Base64.getDecoder().decode(q.getOrDefault("commit", ""));
                    KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
                    g.initialize(new ECGenParameterSpec("secp256r1"), random);
                    n.keys = g.generateKeyPair();
                    byte[] encoded = n.keys.getPublic().getEncoded();
                    n.pub = Arrays.copyOfRange(encoded, encoded.length - 65, encoded.length);
                    n.nonce = new byte[32];
                    random.nextBytes(n.nonce);
                    byte[] sid = new byte[16];
                    random.nextBytes(sid);
                    n.id = hex(sid);
                    // a computer the user is looking at is not pushed aside by another
                    if (session != null && "waiting".equals(session.state)) {
                        status = 429;
                    } else {
                        session = n;
                        answer.append("session=").append(n.id).append("\npub=").append(Base64.getEncoder().encodeToString(n.pub))
                                .append("\nnonce=").append(Base64.getEncoder().encodeToString(n.nonce))
                                .append("\nid=").append(phoneId).append("\nname=").append(phoneName).append('\n');
                    }
                }
            } else if (session == null || !session.id.equals(q.get("session"))) {
                status = 403;
            } else if (path.equals("/pair/reveal") && "new".equals(session.state)) {
                byte[] pub = Base64.getDecoder().decode(q.getOrDefault("pub", ""));
                byte[] nonce = Base64.getDecoder().decode(q.getOrDefault("nonce", ""));
                name = q.getOrDefault("name", "Computer");
                MessageDigest sha = MessageDigest.getInstance("SHA-256");
                sha.update(pub);
                sha.update(nonce);
                sha.update(name.getBytes(StandardCharsets.UTF_8));
                if (pub.length != 65 || nonce.length != 32 || !MessageDigest.isEqual(sha.digest(), session.commit)) {
                    session = null;
                    status = 403;
                    name = null;
                } else {
                    Derived d = derive(shared(session.keys, pub), pub, nonce, session.pub, session.nonce, name);
                    session.waiting = new Peer(d.peer, name, d.receive, d.send);
                    session.state = "waiting";
                    number = d.number;
                }
            } else if (path.equals("/pair/status")) {
                answer.append("state=").append(session.state).append('\n');
            } else {
                status = 403;
            }
        }
        if (status == 403) strike(s.getInetAddress());
        if (name != null) events.pairing(name, number);
        reply(out, status, answer.toString().getBytes(StandardCharsets.UTF_8));
    }

    // ---------- the cryptography, as desktop/sync/src/link.rs ----------

    public static final class Derived {
        public final String peer, receive, send;
        public final int number;
        Derived(String peer, String receive, String send, int number) {
            this.peer = peer;
            this.receive = receive;
            this.send = send;
            this.number = number;
        }
    }

    static byte[] shared(KeyPair mine, byte[] theirPoint) throws GeneralSecurityException {
        byte[] encoded = Arrays.copyOf(X509, X509.length + 65);
        System.arraycopy(theirPoint, 0, encoded, X509.length, 65);
        PublicKey their = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(encoded));
        KeyAgreement agree = KeyAgreement.getInstance("ECDH");
        agree.init(mine.getPrivate());
        agree.doPhase(their, true);
        return agree.generateSecret();
    }

    public static Derived derive(byte[] shared, byte[] computerPub, byte[] computerNonce, byte[] phonePub, byte[] phoneNonce,
            String name) throws GeneralSecurityException {
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        sha.update("dreepy-link-v1".getBytes(StandardCharsets.UTF_8));
        for (byte[] part : new byte[][] {computerPub, computerNonce, phonePub, phoneNonce, name.getBytes(StandardCharsets.UTF_8)}) {
            sha.update(part);
        }
        byte[] transcript = sha.digest();
        byte[] root = hmac(transcript, shared);
        int number = new BigInteger(1, Arrays.copyOf(hmac(root, ascii("sas")), 4)).mod(BigInteger.valueOf(1_000_000)).intValue();
        String peer = hex(Arrays.copyOf(MessageDigest.getInstance("SHA-256").digest(transcript), 8));
        return new Derived(peer, hex(hmac(root, ascii("c2s"))), hex(hmac(root, ascii("s2c"))), number);
    }

    private static byte[] hmac(byte[] key, byte[] data) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(data);
    }

    private Cipher cipher(int mode, String keyHex, String aad, byte[] nonce) throws GeneralSecurityException {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(mode, new SecretKeySpec(hexBytes(keyHex), "AES"), new GCMParameterSpec(128, nonce));
        c.updateAAD(aad.getBytes(StandardCharsets.UTF_8));
        return c;
    }

    byte[] seal(String keyHex, String aad, byte[] plain) throws GeneralSecurityException {
        byte[] nonce = new byte[12];
        random.nextBytes(nonce);
        byte[] sealed = cipher(Cipher.ENCRYPT_MODE, keyHex, aad, nonce).doFinal(plain);
        byte[] out = Arrays.copyOf(nonce, 12 + sealed.length);
        System.arraycopy(sealed, 0, out, 12, sealed.length);
        return out;
    }

    byte[] open(String keyHex, String aad, byte[] sealed) throws GeneralSecurityException {
        if (sealed.length < 28) throw new GeneralSecurityException("too short");
        return cipher(Cipher.DECRYPT_MODE, keyHex, aad, Arrays.copyOf(sealed, 12)).doFinal(sealed, 12, sealed.length - 12);
    }

    // ---------- HTTP ----------

    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        for (int c = in.read(); c != '\n'; c = in.read()) {
            if (c < 0 || b.size() > MAX_HEAD) throw new IOException("no line");
            b.write(c);
        }
        return new String(b.toByteArray(), StandardCharsets.ISO_8859_1).trim();
    }

    private static byte[] read(InputStream in, int length) throws IOException {
        byte[] out = new byte[length];
        for (int at = 0; at < length; ) {
            int n = in.read(out, at, length - at);
            if (n < 0) throw new IOException("cut off");
            at += n;
        }
        return out;
    }

    private static Map<String, String> fields(byte[] body) {
        Map<String, String> out = new LinkedHashMap<>();
        for (String l : new String(body, StandardCharsets.UTF_8).split("\n")) {
            int eq = l.indexOf('=');
            if (eq > 0) out.put(l.substring(0, eq), l.substring(eq + 1));
        }
        return out;
    }

    private static void reply(OutputStream out, int status, byte[] body) throws IOException {
        out.write(("HTTP/1.1 " + status + " X\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n")
                .getBytes(StandardCharsets.US_ASCII));
        out.write(body);
        out.flush();
    }

    private static byte[] ascii(String s) {
        return s.getBytes(StandardCharsets.US_ASCII);
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x & 0xff));
        return s.toString();
    }

    static byte[] hexBytes(String s) {
        byte[] out = new byte[s.length() / 2];
        for (int i = 0; i < out.length; i++) out[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16);
        return out;
    }
}
