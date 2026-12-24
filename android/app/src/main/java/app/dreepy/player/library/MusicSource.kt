package app.dreepy.player.library

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.MediaStore.Audio.Media
import java.io.FileNotFoundException
import java.io.IOException
import java.text.Normalizer

/** A file or folder in a picked tree. */
data class Entry(val id: String, val uri: String, val name: String, val dir: Boolean, val size: Long, val modified: Long)

data class PickedFolder(val id: String, val name: String)

/** The files of picked folders (the Storage Access Framework; tests give their own). */
interface MusicSource {
    /** Keeps the read permission across restarts and says what was picked. Throws when the folder cannot be opened. */
    fun take(tree: Uri): PickedFolder
    fun release(tree: Uri)
    fun allowed(tree: Uri): Boolean
    /** One query for all children. */
    fun list(tree: Uri, id: String): List<Entry>
    fun uriOf(tree: Uri, id: String): Uri
    fun open(uri: Uri): ParcelFileDescriptor
    /** Keeps the read permission of one picked file; false when Android has no room for another. Throws when it cannot be kept. */
    fun takeFile(uri: Uri): Boolean
    fun releaseFile(uri: Uri)
    /** What one picked file is now; null when it is gone. Throws when that cannot be known. */
    fun stat(uri: Uri): Entry?
}

/** Persisted permissions left free for folders. */
private const val GRANTS_SPARE = 16

class SafSource(private val context: Context) : MusicSource {
    private val resolver get() = context.contentResolver

    override fun take(tree: Uri): PickedFolder {
        resolver.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val id = DocumentsContract.getTreeDocumentId(tree)
        var name = id
        resolver.query(uriOf(tree, id), arrayOf(Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst() && c.getString(0) != null) name = c.getString(0)
        }
        return PickedFolder(id, name)
    }

    override fun release(tree: Uri) {
        try {
            // writing too, where a sync asked for it
            resolver.releasePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        } catch (e: SecurityException) {
            // not held any more
        }
    }

    override fun allowed(tree: Uri) = resolver.persistedUriPermissions.any { it.isReadPermission && it.uri == tree }

    override fun uriOf(tree: Uri, id: String): Uri = DocumentsContract.buildDocumentUriUsingTree(tree, id)

    override fun list(tree: Uri, id: String): List<Entry> {
        val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
        val cursor = resolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, id), columns, null, null, null)
            ?: throw IOException("Could not read the folder")
        return cursor.use { c ->
            buildList {
                while (c.moveToNext()) {
                    val child = c.getString(0)
                    add(Entry(child, uriOf(tree, child).toString(), c.getString(1) ?: "", Document.MIME_TYPE_DIR == c.getString(2), c.getLong(3), c.getLong(4)))
                }
            }
        }
    }

    override fun open(uri: Uri): ParcelFileDescriptor = resolver.openFileDescriptor(uri, "r") ?: throw IOException("could not open the file")

    override fun takeFile(uri: Uri): Boolean {
        val held = resolver.persistedUriPermissions
        // past its limit Android drops the oldest grants without a word, the folders' among them: stop short of it
        if (held.none { it.uri == uri } && held.size >= grantLimit - GRANTS_SPARE) return false
        resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return true
    }

    override fun releaseFile(uri: Uri) {
        try {
            resolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (e: SecurityException) {
            // not held any more
        }
    }

    override fun stat(uri: Uri): Entry? {
        val columns = arrayOf(Document.COLUMN_DISPLAY_NAME, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
        return try {
            val cursor = resolver.query(uri, columns, null, null, null) ?: throw IOException("Could not read the file")
            cursor.use { c ->
                if (!c.moveToFirst()) null
                else Entry("", uri.toString(), c.getString(0) ?: "", false, c.getLong(1), c.getLong(2))
            }
        } catch (e: FileNotFoundException) {
            null
        }
    }

    private val grantLimit get() = if (Build.VERSION.SDK_INT >= 30) 512 else 128
}

/** What Android's media index knows of a song; `path` is relative to the folder. */
data class IndexRow(
    val path: String, val size: Long,
    val title: String? = null, val artist: String? = null, val albumArtist: String? = null, val album: String? = null,
    /** disc * 1000 + track */
    val track: Int = 0, val year: Int = 0, val durationMs: Long = 0,
)

/** `state`: granted, denied, not-asked, no-path or failed. */
data class IndexAnswer(val rows: List<IndexRow>, val state: String)

/** Android's media index: what it already holds about the songs of a picked folder. */
interface SongIndex {
    /** The permission to ask for before adding or rescanning a folder; null when it is granted. */
    fun missingPermission(): String?
    fun songs(tree: Uri, id: String, asked: Boolean): IndexAnswer
}

/** An SD card is FAT: names compare without case, and in one form of the accents. */
fun indexKey(path: String): String = Normalizer.normalize(path, Normalizer.Form.NFC).lowercase()

/** The path of a folder of the phone's storage or its SD card; null for any other provider. */
fun storagePath(authority: String?, id: String, primary: String): String? {
    if (authority != "com.android.externalstorage.documents") return null
    val colon = id.indexOf(':')
    if (colon < 0) return null
    val volume = id.substring(0, colon)
    val rest = id.substring(colon + 1)
    val root = when {
        volume == "primary" -> primary
        Regex("[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}").matches(volume) -> "/storage/$volume"
        else -> return null
    }
    return if (rest.isEmpty()) root else "$root/$rest"
}

class MediaStoreIndex(private val context: Context) : SongIndex {
    private val permission get() = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE

    override fun missingPermission(): String? = permission.takeIf { context.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }

    override fun songs(tree: Uri, id: String, asked: Boolean): IndexAnswer {
        @Suppress("DEPRECATION")
        val dir = storagePath(tree.authority, id, Environment.getExternalStorageDirectory().path) ?: return IndexAnswer(emptyList(), "no-path")
        if (missingPermission() != null) return IndexAnswer(emptyList(), if (asked) "denied" else "not-asked")
        @Suppress("DEPRECATION")
        val columns = mutableListOf(Media.DATA, Media.SIZE, Media.TITLE, Media.ARTIST, Media.ALBUM, Media.TRACK, Media.YEAR, Media.DURATION)
        if (Build.VERSION.SDK_INT >= 30) columns.add(Media.ALBUM_ARTIST)
        val like = dir.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "/%"
        return try {
            @Suppress("DEPRECATION")
            val where = Media.DATA + " LIKE ? ESCAPE '\\'"
            val rows = ArrayList<IndexRow>()
            context.contentResolver.query(Media.EXTERNAL_CONTENT_URI, columns.toTypedArray(), where, arrayOf(like), null)?.use { c ->
                while (c.moveToNext()) {
                    val path = c.getString(0) ?: continue
                    // an SD card is FAT: the index may spell a folder in other case than the picker does
                    if (!path.startsWith("$dir/", ignoreCase = true)) continue
                    rows.add(
                        IndexRow(
                            path.substring(dir.length + 1), c.getLong(1), c.getString(2), c.getString(3),
                            if (columns.size > 8) c.getString(8) else null, c.getString(4), c.getInt(5), c.getInt(6), c.getLong(7),
                        ),
                    )
                }
            }
            IndexAnswer(rows, "granted")
        } catch (e: RuntimeException) {
            IndexAnswer(emptyList(), "failed") // the scan reads the files instead
        }
    }
}
