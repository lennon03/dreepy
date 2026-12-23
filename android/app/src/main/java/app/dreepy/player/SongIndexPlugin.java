package app.dreepy.player;

import android.Manifest;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore.Audio.Media;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** What Android's media index already holds about the songs of a picked folder (web/android/shims/songindex.ts). */
@CapacitorPlugin(
    name = "SongIndex",
    permissions = {
        @Permission(alias = "audio", strings = { Manifest.permission.READ_MEDIA_AUDIO }),
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE }),
    }
)
public class SongIndexPlugin extends Plugin {

    private static String alias() {
        return Build.VERSION.SDK_INT >= 33 ? "audio" : "storage";
    }

    @PluginMethod
    public void songs(PluginCall call) {
        String dir = directory(call.getString("tree"), call.getString("id"));
        if (dir == null) none(call, "no-path");
        else if (getPermissionState(alias()) == PermissionState.GRANTED) query(call, dir);
        else if (call.getBoolean("ask", false)) requestPermissionForAlias(alias(), call, "answered");
        else none(call, "not-asked");
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        if (getPermissionState(alias()) == PermissionState.GRANTED) query(call, directory(call.getString("tree"), call.getString("id")));
        else none(call, "denied");
    }

    /** `state`: why there is nothing, for the scan report. */
    private static void none(PluginCall call, String state) {
        call.resolve(new JSObject().put("songs", new JSArray()).put("state", state));
    }

    /** The path of a folder of the phone's storage or its SD card; null for any other provider. */
    private static String directory(String tree, String id) {
        if (tree == null || id == null || !"com.android.externalstorage.documents".equals(Uri.parse(tree).getAuthority())) return null;
        int colon = id.indexOf(':');
        if (colon < 0) return null;
        String volume = id.substring(0, colon), rest = id.substring(colon + 1);
        String root;
        if (volume.equals("primary")) root = Environment.getExternalStorageDirectory().getPath();
        else if (volume.matches("[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}")) root = "/storage/" + volume;
        else return null;
        return rest.isEmpty() ? root : root + "/" + rest;
    }

    private void query(PluginCall call, String dir) {
        boolean albumArtist = Build.VERSION.SDK_INT >= 30;
        String[] columns = albumArtist
            ? new String[] { Media.DATA, Media.SIZE, Media.DATE_MODIFIED, Media.TITLE, Media.ARTIST, Media.ALBUM, Media.TRACK, Media.YEAR, Media.DURATION, Media.ALBUM_ARTIST }
            : new String[] { Media.DATA, Media.SIZE, Media.DATE_MODIFIED, Media.TITLE, Media.ARTIST, Media.ALBUM, Media.TRACK, Media.YEAR, Media.DURATION };
        String like = dir.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "/%";
        JSArray songs = new JSArray();
        try (Cursor c = getContext().getContentResolver().query(Media.EXTERNAL_CONTENT_URI, columns, Media.DATA + " LIKE ? ESCAPE '\\'", new String[] { like }, null)) {
            while (c != null && c.moveToNext()) {
                String path = c.getString(0);
                // an SD card is FAT: the index may spell a folder in other case than the picker does
                if (path == null || !path.regionMatches(true, 0, dir + "/", 0, dir.length() + 1)) continue;
                JSObject song = new JSObject()
                    .put("path", path.substring(dir.length() + 1))
                    .put("size", c.getLong(1))
                    .put("mtime", c.getLong(2))
                    .put("title", c.getString(3))
                    .put("artist", c.getString(4))
                    .put("album", c.getString(5))
                    .put("track", c.getInt(6))
                    .put("year", c.getInt(7))
                    .put("duration", c.getLong(8));
                if (albumArtist) song.put("albumArtist", c.getString(9));
                songs.put(song);
            }
        } catch (RuntimeException e) {
            none(call, "failed"); // the scan reads the files instead
            return;
        }
        call.resolve(new JSObject().put("songs", songs).put("state", "granted"));
    }
}
