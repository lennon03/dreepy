// The synced folder's files and their fingerprints (web/core/sync/files.ts), over the same Tree the server writes through.
package app.dreepy.player.sync

import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest

/** A node that also knows when it was last changed, in ms. */
interface Stamped : SyncServer.Tree.Node {
    val modified: Long
}

/** A file of a manifest; `node` is how to read it again. */
class Listed(val path: String, val node: SyncServer.Tree.Node) {
    val size: Long get() = node.size()
    val modified: Long get() = (node as Stamped).modified
}

/** The songs, lyrics and covers of a folder: hidden files and names the other device could not hold are left out. */
fun listFiles(tree: SyncServer.Tree): List<Listed> {
    val found = ArrayList<Listed>()
    fun go(dir: SyncServer.Tree.Node, at: String) {
        for (n in tree.list(dir)) {
            if (n.name().startsWith(".")) continue // hidden, and our own temporary files
            val path = at + n.name()
            if (n.dir()) go(n, "$path/")
            else if (kindOf(path) != null && safePath(path)) found.add(Listed(path, n))
        }
    }
    go(tree.root(), "")
    // a .txt or .lrc is lyrics only beside a song of its name
    val songs = found.filter { kindOf(it.path) == FileKind.SONG }.map { stemKey(it.path) }.toHashSet()
    return found.filter { kindOf(it.path) != FileKind.LYRICS || stemKey(it.path) in songs }
}

private const val SAMPLE = 64 * 1024

private fun InputStream.fill(into: ByteArray, at: Int, count: Int) {
    var got = 0
    while (got < count) {
        val n = read(into, at + got, count - got)
        if (n < 0) throw IOException("the file is shorter than listed")
        got += n
    }
}

private fun InputStream.pass(count: Long) {
    var left = count
    val spare = ByteArray(8192)
    while (left > 0) {
        var n = skip(left)
        if (n <= 0) n = read(spare, 0, minOf(left, spare.size.toLong()).toInt()).toLong()
        if (n <= 0) throw IOException("the file is shorter than listed")
        left -= n
    }
}

/** A fingerprint of the content: the start, the middle and the end, where tags and sound both show a change. Not the whole song. */
fun fingerprint(tree: SyncServer.Tree, file: Listed): String {
    val size = file.size
    val whole = size <= 3 * SAMPLE
    val at = if (whole) longArrayOf(0) else longArrayOf(0, (size - SAMPLE) / 2, size - SAMPLE)
    val take = if (whole) size.toInt() else SAMPLE
    val all = ByteArray(take * at.size)
    tree.read(file.node).use { input ->
        var pos = 0L
        for ((i, from) in at.withIndex()) {
            input.pass(from - pos)
            input.fill(all, i * take, take)
            pos = from + take
        }
    }
    return MessageDigest.getInstance("SHA-256").digest(all).take(16).joinToString("") { "%02x".format(it.toInt() and 0xff) }
}
