package app.dreepy.player;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import app.dreepy.player.sync.SyncServer;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/** The library sync's server (sync/SyncServer.java) over the chosen music folder, while the Sync screen is open. */
@CapacitorPlugin(name = "Sync")
public class SyncPlugin extends Plugin {

    private SyncServer server;
    private final Map<Integer, CompletableFuture<byte[]>> waiting = new ConcurrentHashMap<>();
    private final AtomicInteger ids = new AtomicInteger();

    @PluginMethod
    public void start(PluginCall call) {
        stopServer();
        InetAddress address = wifi();
        if (address == null) {
            call.reject("This phone is not connected to Wi-Fi.");
            return;
        }
        Uri tree = Uri.parse(call.getString("tree"));
        boolean writable = writable(tree);
        server = new SyncServer(new Saf(tree, call.getString("id"), writable), this::ask, new SyncServer.Events() {
            public void code(String code) {
                emit(new JSObject().put("type", "code").put("code", code));
            }
            public void received(String path) {
                emit(new JSObject().put("type", "file").put("path", path));
            }
        });
        try {
            int port = server.start(address, 47800, 47801, 47802, 0);
            keepOn(true);
            call.resolve(new JSObject().put("address", address.getHostAddress()).put("port", port).put("writable", writable));
        } catch (IOException e) {
            stopServer();
            call.reject("Could not start: " + e.getMessage());
        }
    }

    /** The page's answer to a "request" event. */
    @PluginMethod
    public void reply(PluginCall call) {
        CompletableFuture<byte[]> f = waiting.remove(call.getInt("id"));
        if (f != null) {
            String error = call.getString("error");
            if (error != null) f.completeExceptionally(new IOException(error));
            else f.complete(call.getString("body", "{}").getBytes(StandardCharsets.UTF_8));
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopServer();
        call.resolve();
    }

    /** Picking a folder only gave reading: writing is asked for when a sync first wants it. */
    @PluginMethod
    public void allowWrite(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        Uri tree = Uri.parse(call.getString("tree"));
        intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)));
        startActivityForResult(call, intent, "allowed");
    }

    @ActivityCallback
    private void allowed(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null && data.getData() != null) {
            if (!data.getData().toString().equals(call.getString("tree"))) {
                call.reject("That is another folder. Choose the same one.");
                return;
            }
            resolver().takePersistableUriPermission(data.getData(), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        }
        call.resolve(new JSObject().put("writable", writable(Uri.parse(call.getString("tree")))));
    }

    @PluginMethod
    public void writable(PluginCall call) {
        call.resolve(new JSObject().put("writable", writable(Uri.parse(call.getString("tree")))));
    }

    // Out of sight, the server is off. The page starts it again when it is back.
    @Override
    protected void handleOnStop() {
        stopServer();
    }

    @Override
    protected void handleOnDestroy() {
        stopServer();
    }

    private void stopServer() {
        if (server == null) return;
        server.stop();
        server = null;
        for (CompletableFuture<byte[]> f : waiting.values()) f.completeExceptionally(new IOException("the Sync screen was closed"));
        waiting.clear();
        keepOn(false);
    }

    private void keepOn(boolean on) {
        Activity a = getActivity();
        if (a == null) return;
        a.runOnUiThread(() -> {
            if (on) a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    private void emit(JSObject event) {
        notifyListeners("sync", event);
    }

    private byte[] ask(String name, byte[] body) throws Exception {
        int id = ids.incrementAndGet();
        CompletableFuture<byte[]> f = new CompletableFuture<>();
        waiting.put(id, f);
        emit(new JSObject().put("type", "request").put("id", id).put("name", name).put("body", new String(body, StandardCharsets.UTF_8)));
        try {
            return f.get(5, TimeUnit.MINUTES); // reading a large library takes a while
        } finally {
            waiting.remove(id);
        }
    }

    /** The phone's address on Wi-Fi (or its own hotspot): never the mobile network's. */
    private static InetAddress wifi() {
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                String name = n.getName();
                if (!n.isUp() || n.isLoopback() || !(name.startsWith("wlan") || name.startsWith("swlan") || name.startsWith("ap") || name.startsWith("eth"))) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (a instanceof Inet4Address && (a.isSiteLocalAddress() || a.isLinkLocalAddress())) return a;
                }
            }
        } catch (IOException ignored) {
            // no network to list
        }
        return null;
    }

    private boolean writable(Uri tree) {
        for (UriPermission p : resolver().getPersistedUriPermissions()) if (p.isWritePermission() && p.getUri().equals(tree)) return true;
        return false;
    }

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }

    // ---------- the folder ----------
    private static final class Doc implements SyncServer.Tree.Node {
        final String id, name;
        final boolean dir;
        final long size;
        Doc(String id, String name, boolean dir, long size) {
            this.id = id;
            this.name = name;
            this.dir = dir;
            this.size = size;
        }
        public String name() {
            return name;
        }
        public boolean dir() {
            return dir;
        }
        public long size() {
            return size;
        }
    }

    private final class Saf implements SyncServer.Tree {
        private final Uri tree;
        private final String rootId;
        private final boolean writable;

        Saf(Uri tree, String rootId, boolean writable) {
            this.tree = tree;
            this.rootId = rootId;
            this.writable = writable;
        }

        private Uri uri(Node n) {
            return DocumentsContract.buildDocumentUriUsingTree(tree, ((Doc) n).id);
        }

        public Node root() {
            return new Doc(rootId, "", true, 0);
        }

        public List<Node> list(Node dir) throws IOException {
            String[] columns = { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE };
            List<Node> out = new ArrayList<>();
            try (Cursor c = resolver().query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, ((Doc) dir).id), columns, null, null, null)) {
                if (c == null) throw new IOException("could not read the folder");
                while (c.moveToNext()) out.add(new Doc(c.getString(0), c.getString(1), Document.MIME_TYPE_DIR.equals(c.getString(2)), c.getLong(3)));
            }
            return out;
        }

        private Node make(Node dir, String mime, String name) throws IOException {
            Uri made = DocumentsContract.createDocument(resolver(), uri(dir), mime, name);
            if (made == null) throw new IOException("could not make " + name);
            return named(made, name, mime.equals(Document.MIME_TYPE_DIR));
        }

        /** The storage may give another name than asked (a "(1)"): that is not the file that was meant. */
        private Doc named(Uri made, String name, boolean dir) throws IOException {
            try (Cursor c = resolver().query(made, new String[] { Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
                if (c == null || !c.moveToFirst() || !name.equals(c.getString(0))) throw new IOException("the storage would not use the name " + name);
            }
            return new Doc(DocumentsContract.getDocumentId(made), name, dir, 0);
        }

        public Node mkdir(Node dir, String name) throws IOException {
            return make(dir, Document.MIME_TYPE_DIR, name);
        }

        public Node create(Node dir, String name) throws IOException {
            return make(dir, "application/octet-stream", name); // this type adds no extension of its own
        }

        public InputStream read(Node file) throws IOException {
            InputStream in = resolver().openInputStream(uri(file));
            if (in == null) throw new FileNotFoundException(file.name());
            return in;
        }

        public OutputStream write(Node file) throws IOException {
            OutputStream out = resolver().openOutputStream(uri(file), "w");
            if (out == null) throw new FileNotFoundException(file.name());
            return out;
        }

        public Node rename(Node dir, Node file, String name) throws IOException {
            Uri to = DocumentsContract.renameDocument(resolver(), uri(file), name);
            return named(to == null ? uri(file) : to, name, false);
        }

        public void delete(Node file) throws IOException {
            if (!DocumentsContract.deleteDocument(resolver(), uri(file))) throw new IOException("could not remove " + file.name());
        }

        public boolean writable() {
            return writable;
        }
    }
}
