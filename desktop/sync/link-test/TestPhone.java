import app.dreepy.player.link.LinkServer;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** The phone's server with a memory for a store, saying yes to every pairing: for `link-test.sh`. */
public class TestPhone {
    public static void main(String[] args) throws Exception {
        Map<String, LinkServer.Peer> peers = new HashMap<>();
        Map<String, Long> last = new HashMap<>();
        LinkServer.Store store = new LinkServer.Store() {
            public LinkServer.Peer peer(String id) { return peers.get(id); }
            public void add(LinkServer.Peer p) { peers.put(p.id, p); }
            public long last(String id) { return last.getOrDefault(id, 0L); }
            public void setLast(String id, long counter) { last.put(id, counter); }
        };
        LinkServer[] server = new LinkServer[1];
        server[0] = new LinkServer(store, (peer, body) -> body, (name, number) -> {
            System.out.println("number " + String.format("%06d", number));
            new Thread(() -> server[0].answer(true)).start();
        }, "0123456789abcdef", "Test phone");
        int port = server[0].start(InetAddress.getLoopbackAddress(), 0, 0);
        server[0].openPairing(600_000);
        System.out.println("port " + port);
        System.out.flush();
        Thread.sleep(600_000);
    }
}
