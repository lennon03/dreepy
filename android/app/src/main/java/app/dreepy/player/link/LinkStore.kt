package app.dreepy.player.link

import android.content.Context
import android.util.AtomicFile
import android.util.Log
import java.io.File
import org.json.JSONObject

/**
 * The paired computers, their keys and what they played, in a file that no backup takes (`noBackupFilesDir`).
 * Safe from any thread.
 */
class LinkStore(dir: File) : LinkServer.Store {
    private val file = AtomicFile(File(dir, "link.json"))
    private val root: JSONObject = try {
        JSONObject(file.readFully().decodeToString())
    } catch (_: Exception) {
        JSONObject()
    }

    constructor(context: Context) : this(context.noBackupFilesDir)

    private fun peers() = root.optJSONObject("peers") ?: JSONObject().also { root.put("peers", it) }

    /** The switch: off, nothing listens. */
    var enabled: Boolean
        @Synchronized get() = root.optBoolean("enabled", true)
        @Synchronized set(on) {
            root.put("enabled", on)
            save()
        }

    /** The library folder that songs from a paired computer go into; 0: none are taken. */
    var receiveFolder: Long
        @Synchronized get() = root.optLong("receive")
        @Synchronized set(folder) {
            root.put("receive", folder)
            save()
        }

    /** How computers tell this phone from another. */
    @get:Synchronized
    val phoneId: String
        get() = root.optString("id").ifEmpty {
            val bytes = ByteArray(8).also { java.security.SecureRandom().nextBytes(it) }
            LinkServer.hex(bytes).also {
                root.put("id", it)
                save()
            }
        }

    /** (id, name) of every paired computer. */
    @Synchronized
    fun all(): List<Pair<String, String>> = peers().keys().asSequence().map { it to peers().getJSONObject(it).getString("name") }.toList()

    @Synchronized
    override fun peer(id: String): LinkServer.Peer? {
        val o = peers().optJSONObject(id) ?: return null
        return LinkServer.Peer(id, o.getString("name"), o.getString("receive"), o.getString("send"))
    }

    @Synchronized
    override fun add(peer: LinkServer.Peer) {
        // a computer that pairs again replaces its old entry and keeps the plays it brought
        val old = all().firstOrNull { it.second == peer.name }?.first
        val plays = old?.let { peers().getJSONObject(it).optJSONObject("plays") }
        if (old != null) peers().remove(old)
        peers().put(
            peer.id,
            JSONObject().put("name", peer.name).put("receive", peer.receive).put("send", peer.send)
                .put("plays", plays ?: JSONObject()),
        )
        save()
    }

    /** Its keys are gone at once; its plays stay counted on the songs. */
    @Synchronized
    fun remove(id: String) {
        peers().remove(id)
        save()
    }

    @Synchronized
    override fun last(id: String): Long = peers().optJSONObject(id)?.optLong("last") ?: Long.MAX_VALUE

    @Synchronized
    override fun setLast(id: String, counter: Long) {
        val o = peers().optJSONObject(id) ?: return
        o.put("last", counter)
        // the counter rises with every request, also every poll: written now and then, the rest is redone by the 409
        if (counter - o.optLong("saved") > 60_000) {
            o.put("saved", counter)
            save()
        }
    }

    /** The plays of a song that came from this computer, as of the last sync. */
    @Synchronized
    fun playsFrom(peer: String, song: Long): Int = peers().optJSONObject(peer)?.optJSONObject("plays")?.optInt(song.toString()) ?: 0

    /** The plays of a song that came from any computer. */
    @Synchronized
    fun playsFromAll(song: Long): Int = all().sumOf { playsFrom(it.first, song) }

    @Synchronized
    fun setPlaysFrom(peer: String, counts: Map<Long, Int>) {
        val o = peers().optJSONObject(peer) ?: return
        val plays = o.optJSONObject("plays") ?: JSONObject().also { o.put("plays", it) }
        for ((song, n) in counts) plays.put(song.toString(), n)
        save()
    }

    @Synchronized
    fun save() {
        var out: java.io.FileOutputStream? = null
        try {
            out = file.startWrite()
            out.write(root.toString().encodeToByteArray())
            file.finishWrite(out)
        } catch (e: java.io.IOException) {
            out?.let(file::failWrite)
            Log.w("Dreepy", "pairing not saved", e)
        }
    }
}
