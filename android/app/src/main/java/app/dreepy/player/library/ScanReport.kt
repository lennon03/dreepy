package app.dreepy.player.library

import java.util.Locale

/** How one folder's scan went. Times in ms. */
internal data class FolderReport(
    val folder: String,
    var found: Int = 0,
    var fresh: Int = 0,
    var unchanged: Int = 0,
    var read: Int = 0,
    val failed: MutableList<String> = ArrayList(),
    var index: Index? = null,
    var listMs: Long = 0,
    var rowsMs: Long = 0,
    var indexMs: Long = 0,
    var readMs: Long = 0,
    var totalMs: Long = 0,
) {
    data class Index(val state: String, val rows: Int, val matched: Int)
}

private val PERMISSION = mapOf(
    "granted" to "allowed", "denied" to "refused (Android settings, Apps, Dreepy, Permissions)", "not-asked" to "not asked yet",
    "no-path" to "this folder has no path in the index", "failed" to "the query failed",
)

private fun seconds(ms: Long) = String.format(Locale.US, if (ms < 10_000) "%.2f s" else "%.1f s", ms / 1000.0)

/** The last scan as the app saw it, one line each: there is no other way to see what happens on a phone. */
internal fun reportLines(at: String, folders: List<FolderReport>): List<String> {
    val out = mutableListOf("Dreepy scan, $at")
    for (r in folders) {
        out += ""
        out += "Folder: ${r.folder}"
        out += "Files found: ${r.found} (${r.fresh} new)"
        r.index?.let {
            out += "Music permission: ${PERMISSION[it.state] ?: it.state}"
            out += "In Android's media index: ${it.matched} matched of ${r.fresh} new (${it.rows} indexed in this folder)"
        }
        out += "Read: ${r.read}"
        out += "Unchanged: ${r.unchanged}"
        out += "Failed: ${r.failed.size}"
        val each = if (r.read > 0) ", ${Math.round(r.readMs.toDouble() / r.read)} ms a file" else ""
        out += "Time: listing files ${seconds(r.listMs)}, showing rows ${seconds(r.rowsMs)}, index ${seconds(r.indexMs)}, " +
            "reading tags ${seconds(r.readMs)}$each, total ${seconds(r.totalMs)}"
        out += r.failed.take(30).map { "  $it" }
    }
    return out
}
