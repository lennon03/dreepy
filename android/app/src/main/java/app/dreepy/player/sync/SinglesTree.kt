// The songs added one by one, as a flat folder the server can only read. Android gave the app each of those files to read and
// nothing else, and there is no folder to put a new one into, so a computer can copy them and can change no file.
package app.dreepy.player.sync

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract.Document
import app.dreepy.player.library.Song
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/**
 * The name each song goes by in the flat folder: its file's, numbered when two are alike (names that differ only in case are
 * one file on a phone). The oldest in the library keeps the plain name, so a name stays when songs are added.
 */
fun singleNames(songs: List<Song>): List<Pair<String, Song>> {
    val taken = HashSet<String>()
    return songs.sortedBy { it.id }.map { song ->
        val dot = song.fileName.lastIndexOf('.').let { if (it > 0) it else song.fileName.length }
        var name = song.fileName
        var n = 2
        while (!taken.add(key(name))) name = "${song.fileName.substring(0, dot)} (${n++})${song.fileName.substring(dot)}"
        name to song
    }
}

/** What a file is now; null when it cannot be read. */
class FileNow(val size: Long, val modified: Long)

fun statOf(resolver: ContentResolver): (Uri) -> FileNow? = { uri ->
    try {
        resolver.query(uri, arrayOf(Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED), null, null, null)?.use { c ->
            if (c.moveToFirst()) FileNow(c.getLong(0), c.getLong(1)) else null
        }
    } catch (e: RuntimeException) { // permission lost, or the provider is gone
        null
    }
}

class SinglesTree(
    private val songs: () -> List<Song>,
    private val stat: (Uri) -> FileNow?,
    private val open: (Uri) -> InputStream?,
) : SyncServer.Tree {
    /** Asked for its size only when that is needed: the server looks through the names for every file it sends. */
    private inner class Node(private val label: String, val uri: Uri?) : Stamped {
        private val now by lazy { uri?.let(stat) }
        override fun name() = label
        override fun dir() = uri == null
        override fun size() = now?.size ?: 0L
        override val modified: Long get() = now?.modified ?: 0L
    }

    override fun root(): SyncServer.Tree.Node = Node("", null)

    override fun list(dir: SyncServer.Tree.Node): List<SyncServer.Tree.Node> =
        singleNames(songs()).map { (name, song) -> Node(name, Uri.parse(song.uri)) }

    override fun read(file: SyncServer.Tree.Node): InputStream = try {
        open((file as Node).uri!!)
    } catch (e: SecurityException) {
        null
    } ?: throw IOException("could not open ${file.name()}")

    private fun no(): Nothing = throw IOException("the songs added one by one can only be read")

    override fun mkdir(dir: SyncServer.Tree.Node, name: String): SyncServer.Tree.Node = no()
    override fun create(dir: SyncServer.Tree.Node, name: String): SyncServer.Tree.Node = no()
    override fun write(file: SyncServer.Tree.Node): OutputStream = no()
    override fun rename(dir: SyncServer.Tree.Node, file: SyncServer.Tree.Node, name: String): SyncServer.Tree.Node = no()
    override fun delete(file: SyncServer.Tree.Node): Unit = no()
    override fun writable() = false
}
