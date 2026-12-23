package app.dreepy.player;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Music folders over the Storage Access Framework (web/android/shims/saf.ts). */
@CapacitorPlugin(name = "Folders")
public class FoldersPlugin extends Plugin {

    private static final String[] COLUMNS = {
        Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED,
    };

    // Capacitor runs plugin calls one after another: listings go side by side here
    private final ExecutorService lists = Executors.newFixedThreadPool(4);

    @PluginMethod
    public void pick(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject()); // cancelled
            return;
        }
        Uri tree = data.getData();
        try {
            // kept across restarts
            resolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            String id = DocumentsContract.getTreeDocumentId(tree);
            String name = id;
            Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, id);
            try (Cursor c = resolver().query(root, new String[] { Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0);
            }
            call.resolve(new JSObject().put("tree", tree.toString()).put("id", id).put("name", name));
        } catch (RuntimeException e) {
            call.reject("Could not open this folder: " + e.getMessage());
        }
    }

    /** One query for all children: DocumentFile.listFiles asks again for every one of them. */
    @PluginMethod
    public void list(PluginCall call) {
        lists.execute(() -> query(call));
    }

    private void query(PluginCall call) {
        try {
            Uri tree = Uri.parse(call.getString("tree"));
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, call.getString("id"));
            JSArray entries = new JSArray();
            try (Cursor c = resolver().query(children, COLUMNS, null, null, null)) {
                if (c == null) {
                    call.reject("Could not read the folder");
                    return;
                }
                while (c.moveToNext()) {
                    String id = c.getString(0), mime = c.getString(2);
                    entries.put(
                        new JSObject()
                            .put("id", id)
                            .put("uri", DocumentsContract.buildDocumentUriUsingTree(tree, id).toString())
                            .put("name", c.getString(1))
                            .put("dir", Document.MIME_TYPE_DIR.equals(mime))
                            .put("mime", mime)
                            .put("size", c.getLong(3))
                            .put("mtime", c.getLong(4))
                    );
                }
            }
            call.resolve(new JSObject().put("entries", entries));
        } catch (RuntimeException e) {
            call.reject("Could not read the folder: " + e.getMessage());
        }
    }

    @PluginMethod
    public void check(PluginCall call) {
        Uri tree = Uri.parse(call.getString("tree"));
        boolean granted = false;
        for (UriPermission p : resolver().getPersistedUriPermissions()) granted |= p.isReadPermission() && p.getUri().equals(tree);
        call.resolve(new JSObject().put("granted", granted));
    }

    @PluginMethod
    public void release(PluginCall call) {
        try {
            // writing too, where a sync asked for it (SyncPlugin)
            resolver().releasePersistableUriPermission(Uri.parse(call.getString("tree")), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException ignored) {
            // not held any more
        }
        call.resolve();
    }

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }
}
