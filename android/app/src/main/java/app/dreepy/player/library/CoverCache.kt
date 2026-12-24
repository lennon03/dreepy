package app.dreepy.player.library

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.LruCache
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.security.MessageDigest

/** The sizes (px) a cover is kept at: rows, album tiles, big views, the now playing screen. */
val COVER_SIZES = listOf(96, 256, 512, 1024)

/** The smallest size that is at most 15% blurry at `px`, the biggest at most. */
fun coverSize(px: Int): Int = COVER_SIZES.firstOrNull { it >= px * 0.85 } ?: COVER_SIZES.last()

/** Covers: the picture in the song, else its folder's, scaled once, kept on disk (an empty file: it has none) and in memory. */
internal class CoverCache(private val context: Context, private val reader: SongReader, private val open: (Uri) -> android.os.ParcelFileDescriptor) {
    private val dir get() = File(context.cacheDir, "covers")
    private val memory = object : LruCache<String, Bitmap>((Runtime.getRuntime().maxMemory() / 12).coerceAtMost(64L shl 20).toInt()) {
        override fun sizeOf(key: String, value: Bitmap) = value.allocationByteCount
    }
    private val atOnce = Semaphore(3) // a big picture takes memory
    private val locks = Array(8) { Mutex() }

    /** What names a song's cover: it changes with the file and with the folder's picture. */
    private fun key(row: SongRow, size: Int): String {
        val text = "${row.uri}\n${row.coverUri}\n${row.size}-${row.mtime}\n${row.coverVersion}"
        val hash = MessageDigest.getInstance("SHA-1").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
        return "$hash-$size"
    }

    suspend fun cover(row: SongRow, px: Int): Bitmap? {
        val size = coverSize(px)
        val key = key(row, size)
        memory.get(key)?.let { return it }
        val song = row.copy()
        return withContext(Dispatchers.IO) {
            locks[(key.hashCode() and 0x7fffffff) % locks.size].withLock {
                memory.get(key) ?: atOnce.withPermit {
                    try {
                        val file = File(dir, "$key.jpg")
                        if (!file.exists()) make(song, size, file)
                        BitmapFactory.decodeFile(file.path)?.also { memory.put(key, it) }
                    } catch (e: Exception) {
                        null // tried again next time
                    } catch (e: OutOfMemoryError) {
                        null
                    }
                }
            }
        }
    }

    private fun make(row: SongRow, size: Int, file: File) {
        val uri = Uri.parse(row.uri)
        // a file that cannot be opened now is not one without a picture: nothing is written
        open(uri).close()
        var bitmap: Bitmap? = if (row.picture != false) reader.picture(uri, row.format)?.let { decode(it, size) } else null
        val folderCover = row.coverUri
        if (bitmap == null && folderCover != null) {
            android.os.ParcelFileDescriptor.AutoCloseInputStream(open(Uri.parse(folderCover))).use { input ->
                val all = ByteArrayOutputStream()
                val buffer = ByteArray(65536)
                while (all.size() < 32 shl 20) {
                    val n = input.read(buffer)
                    if (n <= 0) break
                    all.write(buffer, 0, n)
                }
                bitmap = decode(all.toByteArray(), size)
            }
        }
        dir.mkdirs()
        // written aside and renamed: a half written picture is never read
        val part = File(file.path + ".part")
        part.outputStream().use { bitmap?.compress(Bitmap.CompressFormat.JPEG, 85, it) }
        if (!part.renameTo(file)) throw IOException("could not keep the cover")
    }

    private fun decode(data: ByteArray, size: Int): Bitmap? {
        val o = BitmapFactory.Options()
        o.inJustDecodeBounds = true
        BitmapFactory.decodeByteArray(data, 0, data.size, o)
        if (o.outWidth <= 0) return null
        o.inSampleSize = 1
        while (o.outWidth / (o.inSampleSize * 2) >= size) o.inSampleSize *= 2
        o.inJustDecodeBounds = false
        val b = BitmapFactory.decodeByteArray(data, 0, data.size, o) ?: return null
        return if (b.width <= size) b else Bitmap.createScaledBitmap(b, size, maxOf(1, b.height * size / b.width), true)
    }
}
