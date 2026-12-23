// The phone's sync server on a computer, over a plain folder, for the tests (web/core/sync/server.test.ts, scripts/e2e-sync.ts).
// Not part of the app. What the phone's page would answer is asked over stdin and stdout, one line each:
//   out: CODE <code>, PORT <port>, FILE <path>, REQ <id> <name> <base64>      in: RES <id> <base64>, STOP
import app.dreepy.player.sync.SyncServer;
import java.io.*;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.*;
import java.util.concurrent.*;

public class Harness {
    record Node(File file) implements SyncServer.Tree.Node {
        public String name() { return file.getName(); }
        public boolean dir() { return file.isDirectory(); }
        public long size() { return file.length(); }
    }

    static final class Folder implements SyncServer.Tree {
        final File root;
        final boolean writable;
        Folder(File root, boolean writable) { this.root = root; this.writable = writable; }
        static File file(Node n) { return ((Harness.Node) n).file(); }
        public Node root() { return new Harness.Node(root); }
        public List<Node> list(Node dir) {
            List<Node> out = new ArrayList<>();
            File[] all = file(dir).listFiles();
            if (all != null) for (File f : all) out.add(new Harness.Node(f));
            return out;
        }
        public Node mkdir(Node dir, String name) throws IOException {
            File f = new File(file(dir), name);
            if (!f.mkdir()) throw new IOException("could not make " + name);
            return new Harness.Node(f);
        }
        public Node create(Node dir, String name) throws IOException {
            File f = new File(file(dir), name);
            if (!f.createNewFile()) throw new IOException("could not make " + name);
            return new Harness.Node(f);
        }
        public InputStream read(Node n) throws IOException { return new FileInputStream(file(n)); }
        public OutputStream write(Node n) throws IOException { return new FileOutputStream(file(n)); }
        public Node rename(Node dir, Node n, String name) throws IOException {
            File to = new File(file(dir), name);
            if (to.exists()) throw new IOException(name + " exists");
            Files.move(file(n).toPath(), to.toPath(), StandardCopyOption.ATOMIC_MOVE);
            return new Harness.Node(to);
        }
        public void delete(Node n) throws IOException { Files.delete(file(n).toPath()); }
        public boolean writable() { return writable; }
    }

    static synchronized void say(String line) {
        System.out.println(line);
        System.out.flush();
    }

    public static void main(String[] args) throws Exception {
        Map<Integer, CompletableFuture<byte[]>> waiting = new ConcurrentHashMap<>();
        int[] ids = { 0 };
        SyncServer server = new SyncServer(
            new Folder(new File(args[0]), args.length < 2 || !args[1].equals("--readonly")),
            (name, body) -> {
                int id;
                CompletableFuture<byte[]> f = new CompletableFuture<>();
                synchronized (waiting) { waiting.put(id = ++ids[0], f); }
                say("REQ " + id + " " + name + " " + Base64.getEncoder().encodeToString(body));
                return f.get(60, TimeUnit.SECONDS);
            },
            new SyncServer.Events() {
                public void code(String code) { say("CODE " + code); }
                public void received(String path) { say("FILE " + path); }
            });
        say("PORT " + server.start(InetAddress.getByName("127.0.0.1"), 0));
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        for (String line = in.readLine(); line != null && !line.equals("STOP"); line = in.readLine()) {
            String[] p = line.split(" ", 3);
            waiting.remove(Integer.parseInt(p[1])).complete(Base64.getDecoder().decode(p.length > 2 ? p[2] : ""));
        }
        server.stop();
        System.exit(0);
    }
}
