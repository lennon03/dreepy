// What the phone answers for its server: the manifest, fingerprints and playlist changes (web/core/sync/phone.ts and
// library.ts). Called on the server's threads, which may block.
package app.dreepy.player.sync

import app.dreepy.player.library.Folder
import app.dreepy.player.library.LIKED
import app.dreepy.player.library.Library
import app.dreepy.player.library.Playlist
import app.dreepy.player.library.Song
import kotlin.math.roundToLong
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject

class PhoneApp(
    private val library: Library,
    private val folderId: Long,
    private val device: String,
    private val tree: SyncServer.Tree,
) : SyncServer.App {
    /** The files of the last manifest, by path key: what may be fingerprinted. */
    @Volatile private var files: Map<String, Listed> = emptyMap()

    override fun handle(name: String, body: ByteArray): ByteArray {
        val q = JSONObject(body.toString(Charsets.UTF_8).ifBlank { "{}" })
        return runBlocking {
            when (name) {
                "manifest" -> manifest()
                "prints" -> prints(q.optJSONArray("paths"))
                "apply" -> {
                    apply(cleanOps(q.optJSONArray("ops")), q.opt("rescan") == true)
                    JSONObject()
                }
                else -> throw IllegalArgumentException("unknown request")
            }
        }.toString().toByteArray(Charsets.UTF_8)
    }

    private suspend fun folder(): Folder {
        library.awaitLoaded()
        return library.folders.value.firstOrNull { it.id == folderId } ?: throw IllegalStateException("the folder is not in the library any more")
    }

    /** The folder's songs by their path inside it. */
    private fun songsOf(folder: Folder): List<Pair<String, Song>> {
        val own = library.songs.value.filter { it.folderId == folder.id }
        if (folder.single) return singleNames(own)
        return own.map {
            val sub = it.dir.removePrefix(folder.name).removePrefix("/")
            (if (sub.isEmpty()) it.fileName else "$sub/${it.fileName}") to it
        }
    }

    private suspend fun manifest(): JSONObject {
        val folder = folder()
        val listed = listFiles(tree)
        files = listed.associateBy { key(it.path) }
        val songs = songsOf(folder)
        val byPath = songs.associate { key(it.first) to it.second }
        val pathById = songs.associate { it.second.id to it.first }
        val list = JSONArray()
        for (f in listed) {
            val o = JSONObject().put("path", f.path).put("size", f.size).put("mtime", f.modified)
            byPath[key(f.path)]?.let { if (!it.unread && it.durationSec > 0) o.put("sec", it.durationSec.roundToLong()) }
            list.put(o)
        }
        fun paths(p: Playlist) = p.songIds.mapNotNull { pathById[it] }
        val all = library.playlists.value
        return JSONObject()
            .put("device", device).put("folder", folder.name).put("writable", tree.writable()).put("files", list)
            .put("playlists", JSONArray(all.filter { it.name != LIKED }.map { JSONObject().put("name", it.name).put("songs", JSONArray(paths(it))) }))
            .put("likes", JSONArray(all.filter { it.name == LIKED }.flatMap(::paths)))
    }

    private fun prints(paths: JSONArray?): JSONObject {
        val out = JSONObject()
        for (i in 0 until (paths?.length() ?: 0)) {
            val path = paths!!.opt(i) as? String ?: continue
            val file = files[key(path)].takeIf { safePath(path) } ?: continue
            // unread: it counts as different, which only asks
            runCatching { fingerprint(tree, file) }.onSuccess { out.put(path, it) }
        }
        return JSONObject().put("prints", out)
    }

    /** Reads new and changed files into the library, then changes the playlists. */
    private suspend fun apply(ops: List<ListOp>, rescan: Boolean) {
        val folder = folder()
        // nothing can have arrived among the songs added one by one, and looking again would drop those that are gone
        if (rescan && !folder.single) library.rescanFolder(folder.id)
        val songs = songsOf(folder)
        val byPath = songs.associate { key(it.first) to it.second.id }
        val pathById = songs.associate { it.second.id to it.first }
        for (op in ops) {
            val wanted = key(op.name.trim())
            val have = library.playlists.value.firstOrNull { key(it.name.trim()) == wanted }
            if (op.op == "create" && have != null) continue // made meanwhile: it is not touched
            val playlist = have ?: library.createPlaylist(op.name)
            library.setPlaylistSongs(playlist.id, applyOp(playlist.songIds, op, { pathById[it] }, { byPath[key(it)] }))
        }
    }
}
