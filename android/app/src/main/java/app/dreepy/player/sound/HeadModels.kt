package app.dreepy.player.sound

import android.content.Context
import app.dreepy.core.HrtfAsset
import app.dreepy.core.hrtfAssets
import app.dreepy.core.hrtfValid
import app.dreepy.core.sofaId
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** The user's own SOFA head model. `id`: "sofa-<16 hex>". */
data class OwnHead(val id: String, val name: String)

data class HeadState(
    /** Ids of the head models that are here. */
    val ready: Set<String> = emptySet(),
    /** Download progress 0..1 by id. */
    val downloading: Map<String, Float> = emptyMap(),
    /** The last failure, in words, by id. */
    val failed: Map<String, String> = emptyMap(),
    val own: List<OwnHead> = emptyList(),
)

/**
 * The head models (HRTF) the binaural Atmos render needs: the Dreepy one comes with the app (assets), the others are
 * downloaded once, only when used, checked by the core and kept in the app's files.
 */
class HeadModels(context: Context) {
    private val context = context.applicationContext
    private val dir = File(this.context.filesDir, "hrtf").apply { mkdirs() }
    private val mutex = Mutex()
    private val flow = MutableStateFlow(HeadState())
    val state: StateFlow<HeadState> = flow

    private fun asset(id: String): HrtfAsset? = hrtfAssets().firstOrNull { it.id == id }
    private fun bundled(a: HrtfAsset) = !a.url.startsWith("http")

    /** Looks at what is there; call off the main thread. */
    fun refresh() {
        val own = dir.listFiles { f -> f.name.startsWith("sofa-") && f.name.endsWith(".sofa") }.orEmpty().map {
            val id = it.name.removeSuffix(".sofa")
            OwnHead(id, File(dir, "$id.name").takeIf(File::exists)?.readText() ?: "My head model")
        }
        val ready = hrtfAssets().filter { bundled(it) || File(dir, it.file).length() == it.bytes.toLong() }.map { it.id } + own.map { it.id }
        flow.update { it.copy(ready = ready.toSet(), own = own) }
    }

    /** The bytes, downloading when needed. Null when they cannot be had or are not the pinned file: render in stereo then. */
    suspend fun load(id: String): ByteArray? = withContext(Dispatchers.IO) {
        mutex.withLock {
            val a = asset(id)
            if (a == null) return@withLock File(dir, "$id.sofa").takeIf(File::exists)?.readBytes()?.takeIf { hrtfValid(id, it) }
            if (bundled(a)) return@withLock context.assets.open("hrtf/${a.file}").use { it.readBytes() }
            val file = File(dir, a.file)
            if (file.exists()) file.readBytes().takeIf { hrtfValid(id, it) }?.let { return@withLock it }
            download(a, file)
        }
    }

    private fun download(a: HrtfAsset, file: File): ByteArray? {
        flow.update { it.copy(downloading = it.downloading + (a.id to 0f), failed = it.failed - a.id) }
        var problem = "Download failed. Check your connection."
        val bytes = try {
            val c = URL(a.url).openConnection() as HttpURLConnection
            c.connectTimeout = 15000
            c.readTimeout = 30000
            c.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream(a.bytes.toInt())
                val buffer = ByteArray(64 * 1024)
                while (out.size() <= a.bytes.toLong()) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    out.write(buffer, 0, n)
                    val part = (out.size().toFloat() / a.bytes.toLong()).coerceIn(0f, 1f)
                    flow.update { it.copy(downloading = it.downloading + (a.id to part)) }
                }
                out.toByteArray()
            }.takeIf { hrtfValid(a.id, it) }.also { if (it == null) problem = "The download is not the expected file." }
        } catch (_: java.io.IOException) {
            null
        }
        if (bytes != null) {
            val part = File(dir, a.file + ".part")
            part.writeBytes(bytes)
            part.renameTo(file)
        }
        flow.update {
            it.copy(
                downloading = it.downloading - a.id,
                ready = if (bytes != null) it.ready + a.id else it.ready,
                failed = if (bytes != null) it.failed else it.failed + (a.id to problem),
            )
        }
        return bytes
    }

    /** A SOFA file the user picked. Returns its id. */
    suspend fun importOwn(name: String, bytes: ByteArray): String = withContext(Dispatchers.IO) {
        val id = sofaId(bytes)
        File(dir, "$id.sofa").writeBytes(bytes)
        File(dir, "$id.name").writeText(name)
        refresh()
        id
    }

    fun remove(id: String) {
        File(dir, asset(id)?.file ?: "$id.sofa").delete()
        File(dir, "$id.name").delete()
        refresh()
    }
}
