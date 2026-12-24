package app.dreepy.player.library

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.LruCache
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/** The sizes (px) a cover is kept at: rows, album tiles, big views, the now playing screen. */
val COVER_SIZES = listOf(96, 256, 512, 1024)

/** The smallest size that is at most 15% blurry at `px`, the biggest at most. */
fun coverSize(px: Int): Int = COVER_SIZES.firstOrNull { it >= px * 0.85 } ?: COVER_SIZES.last()

/** The sizes made together the first time a picture is seen; the biggest is only made when it is asked for. */
private val MADE_AT_ONCE = listOf(512, 256, 96)

/** What a song's cover is found by; a copy of the row's values, so no thread has to be asked for them. */
internal data class CoverRef(
    val uri: String,
    val format: String,
    val coverUri: String?,
    val coverVersion: String?,
    val size: Long,
    val mtime: Long,
    /** False: the file holds no picture. */
    val picture: Boolean?,
) {
    /** Names a song's cover: it changes with the file and with the folder's picture. */
    val key: String by lazy { sha1("$uri\n$coverUri\n$size-$mtime\n$coverVersion".toByteArray()) }
}

private fun sha1(data: ByteArray): String = MessageDigest.getInstance("SHA-1").digest(data).joinToString("") { "%02x".format(it) }

/**
 * Covers: the picture in the song, else its folder's. Thumbnails are named by the picture's own hash, so the songs of an
 * album that carry the same picture share one file and one bitmap; `<song key>.ref` says which picture a song has (empty:
 * none). All of it is made once, on disk; what was shown lately is also in memory and is given without waiting.
 */
internal class CoverCache(private val context: Context, private val reader: SongReader, private val open: (Uri) -> android.os.ParcelFileDescriptor) {
    private val dir get() = File(context.cacheDir, "covers2")
    private val memory = object : LruCache<String, Bitmap>((Runtime.getRuntime().maxMemory() / 8).coerceAtMost(96L shl 20).toInt()) {
        override fun sizeOf(key: String, value: Bitmap) = value.allocationByteCount
    }
    /** Song key to picture hash, as far as it is known; "" = it has no picture. */
    private val index = ConcurrentHashMap<String, String>()
    /** A folder's picture to its hash, so it is read once for all the songs that use it. */
    private val folders = ConcurrentHashMap<String, String>()
    private val atOnce = Semaphore(3) // a big picture takes memory
    private val locks = Array(8) { Mutex() }

    /** The cover if it is in memory now, else null (which says nothing about whether there is one). */
    fun peek(ref: CoverRef, px: Int): Bitmap? = index[ref.key]?.takeIf { it.isNotEmpty() }?.let { memory.get("$it-${coverSize(px)}") }

    suspend fun cover(ref: CoverRef, px: Int): Bitmap? {
        val size = coverSize(px)
        peek(ref, px)?.let { return it }
        if (index[ref.key] == "") return null
        return withContext(Dispatchers.IO) {
            locks[(ref.key.hashCode() and 0x7fffffff) % locks.size].withLock {
                peek(ref, px) ?: atOnce.withPermit {
                    ensureActive() // scrolled away while it waited
                    try {
                        load(ref, size)
                    } catch (e: Exception) {
                        null // tried again next time
                    } catch (e: OutOfMemoryError) {
                        null
                    }
                }
            }
        }
    }

    /** Makes the thumbnails of a song that has none yet, ahead of being shown. */
    suspend fun prepare(ref: CoverRef) {
        if (index.containsKey(ref.key) || File(dir, "${ref.key}.ref").exists()) return
        withContext(Dispatchers.IO) {
            locks[(ref.key.hashCode() and 0x7fffffff) % locks.size].withLock {
                atOnce.withPermit {
                    try {
                        if (!File(dir, "${ref.key}.ref").exists()) make(ref, 96)
                    } catch (e: Exception) {
                        // made when it is shown
                    } catch (e: OutOfMemoryError) {
                        // the same
                    }
                }
            }
        }
    }

    private fun load(ref: CoverRef, size: Int): Bitmap? {
        val named = File(dir, "${ref.key}.ref")
        var hash = index[ref.key] ?: if (named.exists()) named.readText() else make(ref, size)
        if (hash.isNotEmpty() && !File(dir, "$hash-$size.jpg").exists()) hash = make(ref, size)
        index[ref.key] = hash
        if (hash.isEmpty()) return null
        memory.get("$hash-$size")?.let { return it }
        val options = BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.RGB_565 } // covers are opaque
        return BitmapFactory.decodeFile(File(dir, "$hash-$size.jpg").path, options)?.also { memory.put("$hash-$size", it) }
    }

    /** Finds the song's picture, writes its thumbnails and what the song's picture is. Returns the hash, "" for none. */
    private fun make(ref: CoverRef, wanted: Int): String {
        val uri = Uri.parse(ref.uri)
        // a file that cannot be opened now is not one without a picture: nothing is written
        open(uri).close()
        dir.mkdirs()
        var hash = ""
        val own = if (ref.picture != false) reader.picture(uri, ref.format) else null
        if (own != null) hash = keep(own, wanted)
        val folderCover = ref.coverUri
        if (hash.isEmpty() && folderCover != null) {
            val folderKey = "$folderCover\n${ref.coverVersion}"
            val known = folders[folderKey]?.takeIf { File(dir, "$it-$wanted.jpg").exists() }
            hash = known ?: keep(read(Uri.parse(folderCover)), wanted).also { folders[folderKey] = it }
        }
        write(File(dir, "${ref.key}.ref")) { it.write(hash.toByteArray()) }
        index[ref.key] = hash
        return hash
    }

    private fun read(uri: Uri): ByteArray = android.os.ParcelFileDescriptor.AutoCloseInputStream(open(uri)).use { input ->
        val all = ByteArrayOutputStream()
        val buffer = ByteArray(65536)
        while (all.size() < 32 shl 20) {
            val n = input.read(buffer)
            if (n <= 0) break
            all.write(buffer, 0, n)
        }
        all.toByteArray()
    }

    /** The thumbnails of a picture that are not there yet. "" when the bytes are not a picture. */
    private fun keep(data: ByteArray, wanted: Int): String {
        val hash = sha1(data)
        val sizes = (MADE_AT_ONCE + wanted).distinct().sortedDescending().filter { !File(dir, "$hash-$it.jpg").exists() }
        if (sizes.isEmpty()) return hash
        var bitmap = decode(data, sizes.first()) ?: return ""
        for (size in sizes) {
            bitmap = scaled(bitmap, size)
            val made = bitmap
            write(File(dir, "$hash-$size.jpg")) { made.compress(Bitmap.CompressFormat.JPEG, 85, it) }
        }
        return hash
    }

    /** Written aside and renamed: a half written file is never read. */
    private fun write(file: File, content: (java.io.OutputStream) -> Unit) {
        val part = File.createTempFile("part", null, dir)
        part.outputStream().use(content)
        if (!part.renameTo(file)) {
            part.delete()
            throw IOException("could not keep the cover")
        }
    }

    private fun decode(data: ByteArray, size: Int): Bitmap? {
        val o = BitmapFactory.Options()
        o.inJustDecodeBounds = true
        BitmapFactory.decodeByteArray(data, 0, data.size, o)
        if (o.outWidth <= 0) return null
        o.inSampleSize = 1
        while (o.outWidth / (o.inSampleSize * 2) >= size) o.inSampleSize *= 2
        o.inJustDecodeBounds = false
        return BitmapFactory.decodeByteArray(data, 0, data.size, o)
    }

    private fun scaled(b: Bitmap, size: Int): Bitmap =
        if (b.width <= size) b else Bitmap.createScaledBitmap(b, size, maxOf(1, b.height * size / b.width), true)
}
