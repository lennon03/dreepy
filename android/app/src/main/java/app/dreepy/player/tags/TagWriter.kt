package app.dreepy.player.tags

import android.content.Context
import android.util.Log
import app.dreepy.core.TagResult
import app.dreepy.core.writeGainTags
import app.dreepy.player.library.Library
import app.dreepy.player.library.Rewrite
import app.dreepy.player.library.TagTarget
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** A picked folder that Dreepy may only read. */
data class LockedFolder(val name: String, val uri: String)

data class TagState(
    val enabled: Boolean = false,
    val written: Int = 0,
    /** "file: why" for what was not written. */
    val left: List<String> = emptyList(),
    val locked: List<LockedFolder> = emptyList(),
    val working: Boolean = false,
)

private const val NEW = ".dreepy-new"
private const val OLD = ".dreepy-old"

/**
 * "Write ReplayGain into files" (off unless asked for): the loudness measured here goes into the songs' tags, one file at a
 * time. The core writes a tagged copy in the cache and checks it (`core/src/tagwrite`); that goes beside the song, is read
 * back, and then takes its name. The old file is removed only after that. The library keeps the song's measured level, so
 * it plays as loud as before.
 */
class TagWriter(
    context: Context,
    private val scope: CoroutineScope,
    private val library: Library,
    private val files: TagFiles,
    private val tag: (String, String, Double, Double?, Double?) -> TagResult = ::writeGainTags,
) {
    private val prefs = context.getSharedPreferences("tags", Context.MODE_PRIVATE)
    private val work = File(context.cacheDir, "tagging")
    private val one = Mutex()
    private val flow = MutableStateFlow(TagState(enabled = prefs.getBoolean("write", false)))
    val state: StateFlow<TagState> = flow
    /** Counts what asks for another look: the switch, a folder that was allowed. */
    private val asked = MutableStateFlow(0)
    /** Songs that failed this time, not tried again until something is asked. */
    private val failed = HashSet<Long>()
    private var watching: Job? = null

    fun setEnabled(on: Boolean) {
        prefs.edit().putBoolean("write", on).apply()
        flow.update { TagState(enabled = on) }
        retry()
    }

    /** Also after Android gave the right to write in a folder. */
    fun retry() {
        failed.clear()
        flow.update { it.copy(locked = emptyList(), left = emptyList()) }
        asked.value++
    }

    /** `busy`: the songs the player holds (the one that plays and the next): they are written when it has moved on. */
    fun start(busy: Flow<Set<Long>>) {
        watching = scope.launch {
            withContext(Dispatchers.IO) { recover() }
            var now = emptySet<Long>()
            launch { busy.distinctUntilChanged().collect { now = it; asked.value++ } }
            combine(asked, library.songs, library.scan.map { it.running }.distinctUntilChanged()) { _, _, scanning -> scanning }
                .conflate()
                .collect { scanning -> if (!scanning) run { now } }
        }
    }

    /** Writes what is waiting. */
    suspend fun run(busy: () -> Set<Long> = { emptySet() }) = one.withLock {
        if (!flow.value.enabled) return@withLock
        for (target in library.tagTargets()) {
            if (!flow.value.enabled || library.scan.value.running) break
            if (target.songId in busy() || target.songId in failed) continue
            if (flow.value.locked.any { it.uri == target.folderUri }) continue
            flow.update { it.copy(working = true) }
            var locked = false
            val result = library.rewriteFile(target.songId) { t ->
                if (!t.single && !files.canWrite(t.folderUri)) {
                    locked = true
                    Rewrite.Retry("no right to write")
                } else withContext(Dispatchers.IO) { replace(t) }
            }
            when {
                locked -> flow.update { it.copy(locked = (it.locked + LockedFolder(target.folderName, target.folderUri)).distinct()) }
                result is Rewrite.Done -> flow.update { it.copy(written = it.written + 1) }
                result is Rewrite.Left -> say(target, result.reason)
                result is Rewrite.Retry -> {
                    failed.add(target.songId)
                    say(target, result.reason)
                }
            }
        }
        flow.update { it.copy(working = false) }
    }

    private fun say(t: TagTarget, why: String) {
        Log.i("Dreepy", "no ReplayGain tags for ${t.name}: $why")
        flow.update { it.copy(left = (it.left + "${t.name}: $why").takeLast(50)) }
    }

    private fun replace(t: TagTarget): Rewrite {
        if (t.single) return Rewrite.Left("added on its own, so it cannot be replaced safely. Add its folder instead")
        // the phone measures a mono song as heard in both ears, other players do not
        if (t.channels != 2) return Rewrite.Left("only stereo songs are written")
        val input = File(work, "in")
        val output = File(work, "out")
        return try {
            work.mkdirs()
            input.delete()
            output.delete()
            val list = files.list(t.folderUri, t.dirDocId)
            val song = list.firstOrNull { it.uri == t.uri } ?: return Rewrite.Retry("the file is gone")
            if (song.size != t.size || song.modified != t.modified) return Rewrite.Retry("the file changed: scan again")
            if (list.any { it.name == song.name + OLD }) return Rewrite.Retry("there is a ${song.name}$OLD beside it: look at it first")
            if (work.usableSpace < song.size * 2 + (16 shl 20)) return Rewrite.Retry("not enough free space")
            files.open(song.uri).use { from -> input.outputStream().use { from.copyTo(it, 1 shl 16) } }
            if (input.length() != song.size) return Rewrite.Retry("the file could not be read whole")
            when (val r = tag(input.path, output.path, t.gainDb, t.lufs, t.peakDb)) {
                is TagResult.Skipped -> return Rewrite.Left(r.reason)
                is TagResult.Failed -> return Rewrite.Retry(r.reason)
                TagResult.Written -> {}
            }
            swap(t, song.name, list.filter { it.name == song.name + NEW }.map { it.uri }, output)
        } catch (e: IOException) {
            Rewrite.Retry(e.message ?: "could not be written")
        } catch (e: SecurityException) {
            Rewrite.Retry(e.message ?: "no right to write")
        } catch (e: RuntimeException) {
            // a storage provider may answer with about anything
            Rewrite.Retry(e.message ?: e.javaClass.simpleName)
        } finally {
            input.delete()
            output.delete()
        }
    }

    private fun swap(t: TagTarget, name: String, leftovers: List<String>, tagged: File): Rewrite {
        leftovers.forEach(files::delete)
        var temp: String? = files.create(t.folderUri, t.dirDocId, name + NEW)
        try {
            files.write(temp!!, tagged)
            if (!files.open(temp).use(::hash).contentEquals(tagged.inputStream().use(::hash))) return Rewrite.Retry("the new file did not read back")
            val still = files.list(t.folderUri, t.dirDocId).firstOrNull { it.uri == t.uri }
            if (still == null || still.size != t.size || still.modified != t.modified) return Rewrite.Retry("the file changed meanwhile")
            // noted first: should the app die between the two renames, the next start puts the old file back
            prefs.edit().putString("swap", listOf(t.folderUri, t.dirDocId, name).joinToString("\n")).commit()
            val old = files.rename(t.uri, name + OLD)
            val now = try {
                files.rename(temp, name)
            } catch (e: Exception) {
                files.rename(old, name)
                throw e
            }
            temp = null
            try {
                files.delete(old)
            } catch (e: Exception) {
                Log.w("Dreepy", "the old file stays beside $name", e)
            }
            prefs.edit().remove("swap").apply()
            return Rewrite.Done(now)
        } finally {
            temp?.let { runCatching { files.delete(it) } }
        }
    }

    /** A swap that did not finish: the song gets its name back. */
    internal fun recover() {
        val (tree, dir, name) = prefs.getString("swap", null)?.split('\n')?.takeIf { it.size == 3 } ?: return
        try {
            val list = files.list(tree, dir)
            val old = list.firstOrNull { it.name == name + OLD }
            if (old != null && list.none { it.name == name }) files.rename(old.uri, name)
            list.firstOrNull { it.name == name + NEW }?.let { files.delete(it.uri) }
            prefs.edit().remove("swap").apply()
        } catch (e: Exception) {
            Log.w("Dreepy", "could not finish writing $name", e)
        }
    }

    private fun hash(from: InputStream): ByteArray {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(1 shl 16)
        while (true) {
            val n = from.read(buffer)
            if (n < 0) return digest.digest()
            digest.update(buffer, 0, n)
        }
    }
}
