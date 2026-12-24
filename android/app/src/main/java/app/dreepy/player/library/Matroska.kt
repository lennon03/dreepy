package app.dreepy.player.library

import app.dreepy.player.media.Source
import java.io.IOException

/**
 * The tags of a WebM / Matroska file, which media/Tags.java leaves alone: length, the audio track, names, ReplayGain on the
 * track (as the web version's reader took them) and an attached or tagged cover. Null: not one, or nothing in it.
 */
object Matroska {
    class Result(val tags: RawTags, val picture: ByteArray?)

    private const val SEGMENT = 0x18538067L
    private const val INFO = 0x1549A966L
    private const val TRACKS = 0x1654AE6BL
    private const val TAGS = 0x1254C367L
    private const val ATTACHMENTS = 0x1941A469L

    private class Element(val id: Long, val data: Long, val size: Long) {
        val end get() = data + size
    }

    /** A variable size number at `at`: {value, bytes used}; value -1 for "unknown size". */
    private fun vint(b: ByteArray, at: Int, keepMarker: Boolean): Pair<Long, Int> {
        val first = b[at].toInt() and 255
        if (first == 0) throw IOException("not EBML")
        val len = Integer.numberOfLeadingZeros(first) - 23
        var v = (if (keepMarker) first else first and (0xff shr len)).toLong()
        var ones = !keepMarker && v == (0xffL shr len)
        for (i in 1 until len) {
            val x = b[at + i].toInt() and 255
            v = (v shl 8) or x.toLong()
            if (x != 0xff) ones = false
        }
        return (if (ones) -1L else v) to len
    }

    private fun element(s: Source, at: Long, end: Long): Element? {
        if (at + 2 > end) return null
        val h = s.upTo(at, 12)
        val (id, a) = vint(h, 0, true)
        val (size, b) = vint(h, a, false)
        val data = at + a + b
        return Element(id, data, if (size < 0) end - data else minOf(size, end - data))
    }

    private fun children(s: Source, from: Long, end: Long, see: (Element) -> Unit) {
        var at = from
        while (at < end) {
            val e = element(s, at, end) ?: return
            see(e)
            if (e.end <= at) return
            at = e.end
        }
    }

    private fun uint(s: Source, e: Element): Long = s.read(e.data, e.size.toInt().coerceIn(0, 8)).fold(0L) { v, x -> (v shl 8) or (x.toLong() and 255) }

    private fun float(s: Source, e: Element): Double = when (e.size) {
        4L -> java.lang.Float.intBitsToFloat(uint(s, e).toInt()).toDouble()
        8L -> java.lang.Double.longBitsToDouble(uint(s, e))
        else -> 0.0
    }

    private fun text(s: Source, e: Element): String = String(s.read(e.data, e.size.toInt().coerceIn(0, 1 shl 20)), Charsets.UTF_8).trimEnd('\u0000')

    fun read(s: Source, wantPicture: Boolean): Result? = try {
        parse(s, wantPicture)
    } catch (e: IOException) {
        null
    } catch (e: IndexOutOfBoundsException) {
        null
    }

    private fun parse(s: Source, wantPicture: Boolean): Result? {
        val head = element(s, 0, s.size) ?: return null
        if (head.id != 0x1A45DFA3L) return null
        val segment = element(s, head.end, s.size) ?: return null
        if (segment.id != SEGMENT) return null
        var scale = 1_000_000L
        var length = 0.0
        var segmentTitle: String? = null
        var codec = ""
        var channels = 0
        var rate = 0
        var bits = 0
        var picture: ByteArray? = null
        var hasPicture = false
        val names = HashMap<String, String>()
        val gains = ArrayList<Pair<String, String>>()
        children(s, segment.data, segment.end) { top ->
            when (top.id) {
                INFO -> children(s, top.data, top.end) {
                    when (it.id) {
                        0x2AD7B1L -> scale = uint(s, it)
                        0x4489L -> length = float(s, it)
                        0x7BA9L -> segmentTitle = text(s, it)
                    }
                }
                TRACKS -> children(s, top.data, top.end) { track ->
                    if (track.id != 0xAEL) return@children
                    var type = 0L
                    var id = ""
                    var ch = 1
                    var hz = 8000.0
                    var depth = 0
                    children(s, track.data, track.end) {
                        when (it.id) {
                            0x83L -> type = uint(s, it)
                            0x86L -> id = text(s, it)
                            0xE1L -> children(s, it.data, it.end) { a ->
                                when (a.id) {
                                    0x9FL -> ch = uint(s, a).toInt()
                                    0xB5L -> hz = float(s, a)
                                    0x6264L -> depth = uint(s, a).toInt()
                                }
                            }
                        }
                    }
                    if (type == 2L && codec.isEmpty()) {
                        codec = if (id == "A_EAC3") "E-AC-3" else id.removePrefix("A_")
                        channels = ch
                        rate = hz.toInt()
                        if (id == "A_FLAC" || id.startsWith("A_PCM")) bits = depth
                    }
                }
                TAGS -> children(s, top.data, top.end) { tag ->
                    if (tag.id != 0x7373L) return@children
                    var target = 50L
                    var onTrack = false
                    val simple = ArrayList<Pair<String, String>>()
                    children(s, tag.data, tag.end) {
                        when (it.id) {
                            0x63C0L -> children(s, it.data, it.end) { t ->
                                if (t.id == 0x68CAL) target = uint(s, t)
                                if (t.id == 0x63C5L) onTrack = true
                            }
                            0x67C8L -> {
                                var name = ""
                                var value: String? = null
                                children(s, it.data, it.end) { t ->
                                    if (t.id == 0x45A3L) name = text(s, t)
                                    if (t.id == 0x4487L) value = text(s, t)
                                }
                                value?.let { v -> simple.add(name.uppercase() to v) }
                            }
                        }
                    }
                    val ofTrack = onTrack || target == 30L
                    for ((name, value) in simple) {
                        if (name.startsWith("R128_") || name == "REPLAYGAIN_REFERENCE_LOUDNESS") gains.add(name to value)
                        else if (name.startsWith("REPLAYGAIN_")) {
                            val full = if (name == "REPLAYGAIN_GAIN" || name == "REPLAYGAIN_PEAK") {
                                "REPLAYGAIN_" + (if (ofTrack) "TRACK_" else "ALBUM_") + name.removePrefix("REPLAYGAIN_")
                            } else name
                            gains.add(full to value)
                        } else names.putIfAbsent(if (!ofTrack && (name == "TITLE" || name == "ARTIST")) "ALBUM/$name" else name, value)
                    }
                }
                ATTACHMENTS -> children(s, top.data, top.end) { file ->
                    var mime = ""
                    var data: Element? = null
                    children(s, file.data, file.end) {
                        if (it.id == 0x4660L) mime = text(s, it)
                        if (it.id == 0x465CL) data = it
                    }
                    val d = data
                    if (mime.startsWith("image/") && d != null) {
                        hasPicture = true
                        if (wantPicture && picture == null && d.size < 32 shl 20) picture = s.read(d.data, d.size.toInt())
                    }
                }
            }
        }
        if (codec.isEmpty() && length == 0.0) return null
        val tags = RawTags(
            title = names["TITLE"] ?: segmentTitle,
            artist = names["ARTIST"] ?: names["ALBUM/ARTIST"],
            albumArtist = names["ALBUM_ARTIST"] ?: names["ALBUMARTIST"] ?: names["ALBUM/ARTIST"],
            album = names["ALBUM"] ?: names["ALBUM/TITLE"],
            track = names["PART_NUMBER"] ?: names["TRACKNUMBER"] ?: names["TRACK"],
            disc = names["DISC"] ?: names["DISCNUMBER"],
            date = names["DATE_RELEASED"] ?: names["DATE_RECORDED"] ?: names["DATE"],
            genre = names["GENRE"],
            composer = names["COMPOSER"],
            durationSec = length * scale / 1e9,
            channels = channels,
            codec = codec,
            picture = hasPicture,
            sampleRate = rate.takeIf { it > 0 },
            bits = bits.takeIf { it > 0 },
            gains = gains,
        )
        return Result(tags, picture)
    }
}
