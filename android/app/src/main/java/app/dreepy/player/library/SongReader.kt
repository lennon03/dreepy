package app.dreepy.player.library

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.ParcelFileDescriptor
import app.dreepy.player.media.Source
import app.dreepy.player.media.Tags
import java.io.FileInputStream
import java.io.IOException

private val EAC3_RATES = intArrayOf(48000, 44100, 32000)
private val EAC3_RATES_HALF = intArrayOf(24000, 22050, 16000)
private val EAC3_BLOCKS = intArrayOf(1, 2, 3, 6)

/** The little a raw E-AC-3 stream says about itself: its length, from the frame headers. Null: these are not E-AC-3 frames. */
fun eac3Tags(s: Source): RawTags? {
    var at = 0L
    var samples = 0L
    var rate = 0
    var chunk = ByteArray(0)
    var base = 0L
    while (at + 5 <= s.size) {
        if (at - base + 5 > chunk.size || at < base) {
            base = at
            chunk = s.upTo(at, 256 * 1024)
        }
        val i = (at - base).toInt()
        if (chunk[i] != 0x0b.toByte() || chunk[i + 1] != 0x77.toByte()) break
        val b2 = chunk[i + 2].toInt() and 255
        val b4 = chunk[i + 4].toInt() and 255
        val size = (((b2 and 7) shl 8) or (chunk[i + 3].toInt() and 255)) * 2 + 2
        val fscod = b4 shr 6
        val code = (b4 shr 4) and 3
        if (rate == 0) rate = (if (fscod == 3) EAC3_RATES_HALF.getOrNull(code) else EAC3_RATES[fscod]) ?: 0
        // a dependent substream is part of its frame
        if (b2 shr 6 != 1 && (b2 shr 3) and 7 == 0) samples += (if (fscod == 3) 6 else EAC3_BLOCKS[code]) * 256L
        at += size
    }
    if (samples == 0L || rate == 0) return null
    return RawTags(codec = "E-AC-3", sampleRate = rate, durationSec = samples.toDouble() / rate)
}

/** Opens `uri` for reading at any place. */
inline fun <T> ParcelFileDescriptor.asSource(block: (Source) -> T): T = use { fd -> FileInputStream(fd.fileDescriptor).use { block(Source(it.channel)) } }

private fun rawOf(t: Tags, format: Format) = RawTags(
    t.title, t.artist, t.albumArtist, t.album, t.track, t.disc, t.date, t.genre, t.composer,
    t.duration, t.channels, t.codec, t.picture, format.sampleRate, format.bits, t.extra.map { it[0] to it[1] },
)

/** Reads one file's tags: media/Tags.java, then Matroska and raw E-AC-3 here, then Android's own reader. */
class SongReader(private val context: Context, private val open: (Uri) -> ParcelFileDescriptor) {

    /** Throws when nothing can read it. */
    fun read(uri: Uri, ext: String): RawTags {
        val fd = open(uri)
        val own: RawTags? = fd.asSource { s ->
            if (ext in RAW_EAC3_EXTENSIONS) {
                eac3Tags(s) ?: throw IOException("not an E-AC-3 stream")
            } else if (ext == "webm") {
                Matroska.read(s, false)?.tags
            } else {
                try {
                    Tags.read(s, ext, false)?.let { rawOf(it, probeFormat(s, ext)) }
                } catch (e: IOException) {
                    null
                } catch (e: RuntimeException) {
                    null
                } catch (e: OutOfMemoryError) {
                    null
                }
            }
        }
        return own ?: system(uri)
    }

    private fun system(uri: Uri): RawTags = retriever { r ->
        r.setDataSource(context, uri)
        fun get(key: Int) = r.extractMetadata(key)
        RawTags(
            title = get(MediaMetadataRetriever.METADATA_KEY_TITLE),
            artist = get(MediaMetadataRetriever.METADATA_KEY_ARTIST),
            albumArtist = get(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST),
            album = get(MediaMetadataRetriever.METADATA_KEY_ALBUM),
            track = get(MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER),
            disc = get(MediaMetadataRetriever.METADATA_KEY_DISC_NUMBER),
            date = get(MediaMetadataRetriever.METADATA_KEY_YEAR) ?: get(MediaMetadataRetriever.METADATA_KEY_DATE),
            genre = get(MediaMetadataRetriever.METADATA_KEY_GENRE),
            composer = get(MediaMetadataRetriever.METADATA_KEY_COMPOSER),
            durationSec = (get(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0) / 1000.0,
            picture = r.embeddedPicture != null,
        )
    }

    /** Not `use`: MediaMetadataRetriever is only AutoCloseable from Android 10. */
    private fun <T> retriever(block: (MediaMetadataRetriever) -> T): T {
        val r = MediaMetadataRetriever()
        try {
            return block(r)
        } finally {
            r.release()
        }
    }

    /** The picture inside a song's file, or null. */
    fun picture(uri: Uri, ext: String): ByteArray? {
        try {
            open(uri).asSource { s ->
                if (ext == "webm") Matroska.read(s, true)?.picture else Tags.read(s, ext, true)?.pictureData
            }?.let { return it }
        } catch (e: Exception) {
            // Android's reader below
        } catch (e: OutOfMemoryError) {
            return null
        }
        return try {
            retriever { it.setDataSource(context, uri); it.embeddedPicture }
        } catch (e: Exception) {
            null
        }
    }
}
