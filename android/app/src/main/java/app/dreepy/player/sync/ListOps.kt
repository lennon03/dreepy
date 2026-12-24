// The playlist changes the other side asks for (web/core/sync/plan.ts applyOp and phone.ts cleanOps). Pure.
package app.dreepy.player.sync

import app.dreepy.player.library.LIKED
import org.json.JSONArray
import org.json.JSONObject

/** `create` makes the list; `add` only appends; `set` replaces the songs of the families in `over`, keeping the rest. */
data class ListOp(val op: String, val name: String, val songs: List<String>, val over: List<String> = emptyList())

private fun JSONArray?.strings(): List<String> =
    if (this == null) emptyList() else (0 until length()).mapNotNull { opt(it) as? String }

/** Changes asked by the other side: only the three kinds there are, over paths that stay inside the folder. */
fun cleanOps(raw: JSONArray?): List<ListOp> {
    if (raw == null) return emptyList()
    return (0 until raw.length()).mapNotNull { i ->
        val o = raw.opt(i) as? JSONObject ?: return@mapNotNull null
        val name = (o.opt("name") as? String)?.takeIf { it.isNotBlank() }?.take(200) ?: return@mapNotNull null
        val songs = o.optJSONArray("songs").strings().filter(::safePath)
        when (o.opt("op")) {
            "create" -> ListOp("create", name, songs)
            "add" -> ListOp("add", name, songs)
            "set" -> if (name == LIKED) null else ListOp("set", name, songs, o.optJSONArray("over").strings())
            else -> null
        }
    }
}

/** A playlist after an op. `ids` are its songs now, `pathOf` the path of one inside the synced folder, `idOf` the song at a path. */
fun applyOp(ids: List<Long>, op: ListOp, pathOf: (Long) -> String?, idOf: (String) -> Long?): List<Long> {
    val want = op.songs.mapNotNull(idOf)
    if (op.op == "create") return want
    if (op.op == "add") {
        val have = ids.toHashSet()
        return ids + want.filterNot { it in have }
    }
    val over = op.over.toHashSet()
    val keep = ids.filter { id -> pathOf(id).let { it == null || family(it) !in over } }
    val wanted = want.toHashSet()
    return want + keep.filterNot { it in wanted }
}
