package app.dreepy.player.link

import android.util.Log
import app.dreepy.player.sync.SyncServer
import app.dreepy.player.sync.key
import app.dreepy.player.sync.kindOf
import app.dreepy.player.sync.safePath
import java.io.File
import java.io.IOException
import java.util.Base64
import org.json.JSONObject

/**
 * Songs a paired computer sends over the link, into the folder the user chose for them (docs/next/LINK.md). A file arrives
 * in pieces, is gathered in the app's cache and only then written into the folder, whole, under its name. Nothing that is
 * there is replaced. One file at a time. Safe from the server's threads.
 */
class Inbox(
    private val cache: File,
    /** The folder to write into; null while the user takes no songs from the computer. */
    private val folder: () -> SyncServer.Tree?,
    /** The computer is done sending: the folder is to be read again. */
    private val arrived: () -> Unit,
) {
    private class Coming(val peer: String, val path: String, val size: Long, var at: Long = 0)

    private var coming: Coming? = null
    private val part get() = File(cache, "inbox.part")

    val ready: Boolean get() = folder()?.writable() == true

    @Synchronized
    fun handle(peer: String, q: JSONObject): JSONObject = try {
        when (q.getString("op")) {
            "file.begin" -> begin(peer, q.getString("path"), q.getLong("size"))
            "file.put" -> put(peer, q.getLong("at"), Base64.getDecoder().decode(q.getString("data")))
            "file.end" -> end(peer)
            else -> throw IOException("This phone's Dreepy does not know that yet.")
        }
    } catch (e: IOException) {
        drop()
        failed(e.message ?: "The phone could not save it.")
    } catch (e: IllegalArgumentException) {
        drop()
        failed("The piece could not be read.")
    } catch (e: SecurityException) {
        drop()
        failed("The phone may no longer write into that folder.")
    }

    fun done() = arrived()

    private fun ok() = JSONObject().put("ok", true)
    private fun failed(message: String) = JSONObject().put("ok", false).put("message", message)

    private fun drop() {
        coming = null
        part.delete()
    }

    private fun tree(): SyncServer.Tree =
        folder()?.takeIf { it.writable() } ?: throw IOException("The phone takes no songs from the computer now.")

    private fun begin(peer: String, path: String, size: Long): JSONObject {
        drop()
        if (!safePath(path) || kindOf(path) == null) throw IOException("Not a name for a song.")
        if (size < 0 || size > MAX_FILE) throw IOException("The file is too large.")
        if (there(tree(), path)) return ok().put("skip", true)
        cache.mkdirs()
        if (cache.usableSpace < size * 2 + SPARE) throw IOException("The phone is too full.")
        part.writeBytes(ByteArray(0))
        coming = Coming(peer, path, size)
        return ok()
    }

    private fun put(peer: String, at: Long, data: ByteArray): JSONObject {
        val file = coming?.takeIf { it.peer == peer } ?: throw IOException("The phone lost the start of the file.")
        if (at != file.at || at + data.size > file.size) throw IOException("A piece of the file is missing.")
        part.appendBytes(data)
        file.at += data.size
        return ok()
    }

    private fun end(peer: String): JSONObject {
        val file = coming?.takeIf { it.peer == peer } ?: throw IOException("The phone lost the start of the file.")
        if (file.at != file.size || part.length() != file.size) throw IOException("The file did not arrive whole.")
        part.inputStream().use { SyncServer(tree(), null, null).take(file.path, it, file.size) }
        drop()
        Log.i("Dreepy", "a song came from the computer")
        return ok()
    }

    /** A file of that name, names that differ only in case being one on a phone. */
    private fun there(tree: SyncServer.Tree, path: String): Boolean {
        var at = tree.root()
        for (name in path.split("/")) {
            if (!at.dir()) return false
            at = tree.list(at).firstOrNull { key(it.name()) == key(name) } ?: return false
        }
        return true
    }

    private companion object {
        const val MAX_FILE = 2L shl 30
        const val SPARE = 100L shl 20
    }
}
