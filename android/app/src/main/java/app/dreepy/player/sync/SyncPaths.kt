// Names that come from the other device are not trusted: what may be read or written, and which files belong together.
// The phone's part of web/core/sync/paths.ts; SyncServer.java checks the same: keep them in step.
package app.dreepy.player.sync

import app.dreepy.player.library.AUDIO_EXTENSIONS
import app.dreepy.player.library.COVER_EXTS
import app.dreepy.player.library.COVER_NAMES
import java.text.Normalizer

/** Characters that Android's shared storage and Windows cannot hold, and control characters. */
private val BAD = Regex("[\\x00-\\x1f\\x7f\"*:<>?\\\\|]")
private val RESERVED = Regex("^(con|prn|aux|nul|com\\d|lpt\\d)(\\.|$)", RegexOption.IGNORE_CASE)

/** A path inside the music folder that either side can hold. Hidden names (also our own temporary files) are not synced. */
fun safePath(path: String): Boolean {
    if (path.isEmpty() || path.length > 1000) return false
    val parts = path.split("/")
    return parts.size <= 16 && parts.all {
        it.isNotEmpty() && !it.startsWith(".") && !it.endsWith(".") && !it.endsWith(" ") &&
            !BAD.containsMatchIn(it) && !RESERVED.containsMatchIn(it) && it.toByteArray(Charsets.UTF_8).size <= 240
    }
}

private class Split(val dir: String, val stem: String, val ext: String)

private fun split(path: String): Split {
    val slash = path.lastIndexOf('/') + 1
    val dot = path.lastIndexOf('.')
    val cut = if (dot > slash) dot else path.length
    return Split(path.substring(0, slash), path.substring(slash, cut), path.substring(cut))
}

enum class FileKind { SONG, LYRICS, COVER }

/** What a file is to the library; null: not synced. */
fun kindOf(path: String): FileKind? {
    val s = split(path)
    val e = s.ext.drop(1).lowercase()
    return when {
        e in AUDIO_EXTENSIONS -> FileKind.SONG
        e == "lrc" || e == "txt" -> FileKind.LYRICS
        e in COVER_EXTS && bare(s.stem).lowercase() in COVER_NAMES -> FileKind.COVER
        else -> null
    }
}

/** Both sides treat names that differ only in case or in how accents are stored as one: the phone's storage does. */
fun key(path: String): String = Normalizer.normalize(path, Normalizer.Form.NFC).lowercase()

private val SUFFIX = Regex(" \\((web|phone)( \\d+)?\\)$", RegexOption.IGNORE_CASE)
private fun bare(name: String) = name.replace(SUFFIX, "")

/** A file and its "keep both" copies are one family. */
fun family(path: String): String = split(path).let { key(it.dir + bare(it.stem) + it.ext) }

/** The lyrics of "a.lrc" belong to "a.flac". */
fun stemKey(path: String): String = split(path).let { key(it.dir + it.stem) }
