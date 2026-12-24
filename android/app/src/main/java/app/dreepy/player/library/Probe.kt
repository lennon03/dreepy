package app.dreepy.player.library

import app.dreepy.player.media.Source
import java.io.IOException

// What media/Tags.java does not tell (it is kept as it is): sample rate and bit depth, and the lyrics inside a file.
// Every function here returns "nothing" for a file it does not understand, and never more than a few megabytes is read.

/** `bits`: integer depth of a lossless file only. */
data class Format(val sampleRate: Int? = null, val bits: Int? = null)

private fun ascii(b: ByteArray, at: Int, n: Int) = if (at >= 0 && at + n <= b.size) String(b, at, n, Charsets.ISO_8859_1) else ""
private fun u8(b: ByteArray, i: Int) = b[i].toInt() and 255
private fun be16(b: ByteArray, i: Int) = (u8(b, i) shl 8) or u8(b, i + 1)
private fun be32(b: ByteArray, i: Int) = (be16(b, i) shl 16) or be16(b, i + 2)
private fun le16(b: ByteArray, i: Int) = u8(b, i) or (u8(b, i + 1) shl 8)
private fun le32(b: ByteArray, i: Int) = le16(b, i) or (le16(b, i + 2) shl 16)
private fun syncsafe(b: ByteArray, i: Int) = (u8(b, i) shl 21) or (u8(b, i + 1) shl 14) or (u8(b, i + 2) shl 7) or u8(b, i + 3)

/** Where the audio starts behind an ID3v2 tag. */
private fun afterId3(s: Source): Long {
    val h = s.upTo(0, 10)
    return if (h.size == 10 && ascii(h, 0, 3) == "ID3") 10L + syncsafe(h, 6) + (if (u8(h, 5) and 0x10 != 0) 10 else 0) else 0L
}

fun probeFormat(s: Source, ext: String): Format = try {
    val start = afterId3(s)
    val h = s.upTo(start, 12)
    when {
        ascii(h, 0, 4) == "fLaC" -> {
            val b = s.read(start + 8, 18) // STREAMINFO is the first block
            val rate = (u8(b, 10) shl 12) or (u8(b, 11) shl 4) or (u8(b, 12) shr 4)
            Format(rate.takeIf { it > 0 }, (((u8(b, 12) and 1) shl 4) or (u8(b, 13) shr 4)) + 1)
        }
        ascii(h, 0, 4) == "OggS" -> {
            val segments = u8(s.read(26, 1), 0)
            val first = s.upTo(27L + segments, 32)
            if (ascii(first, 0, 8) == "OpusHead") Format(48000) else if (ascii(first, 1, 6) == "vorbis") Format(le32(first, 12)) else Format()
        }
        ascii(h, 0, 4) == "RIFF" && ascii(h, 8, 4) == "WAVE" -> wavFormat(s)
        ascii(h, 4, 4) == "ftyp" -> mp4Format(s)
        ext == "mp3" -> mp3Format(s, start)
        else -> Format()
    }
} catch (e: IOException) {
    Format()
} catch (e: IndexOutOfBoundsException) {
    Format()
}

private fun wavFormat(s: Source): Format {
    var at = 12L
    while (at + 8 <= s.size) {
        val h = s.read(at, 8)
        val len = le32(h, 4).toLong() and 0xffffffffL
        if (ascii(h, 0, 4) == "fmt ") {
            val f = s.read(at + 8, 16)
            val kind = le16(f, 0)
            val bits = le16(f, 14)
            return Format(le32(f, 4), bits.takeIf { it > 0 && (kind == 1 || kind == 0xfffe) })
        }
        at += 8 + len + (len and 1)
    }
    return Format()
}

private fun mp3Format(s: Source, start: Long): Format {
    val b = s.upTo(start, 16384)
    for (i in 0..b.size - 4) {
        if (u8(b, i) != 0xff) continue
        val b1 = u8(b, i + 1)
        val version = (b1 shr 3) and 3
        val rate = (u8(b, i + 2) shr 2) and 3
        if (b1 and 0xe0 != 0xe0 || version == 1 || (b1 shr 1) and 3 != 1 || rate == 3 || u8(b, i + 2) shr 4 == 0 || u8(b, i + 2) shr 4 == 15) continue
        return Format(intArrayOf(44100, 48000, 32000)[rate] / (if (version == 3) 1 else if (version == 2) 2 else 4))
    }
    return Format()
}

/** The moov box of an MP4, or null. */
private fun moov(s: Source): ByteArray? {
    var at = 0L
    while (at + 8 <= s.size) {
        val h = s.upTo(at, 16)
        var len = be32(h, 0).toLong() and 0xffffffffL
        var head = 8
        if (len == 1L) {
            len = (be32(h, 8).toLong() shl 32) or (be32(h, 12).toLong() and 0xffffffffL)
            head = 16
        } else if (len == 0L) len = s.size - at
        if (len < head) return null
        if (ascii(h, 4, 4) == "moov") return if (len > 48 shl 20) null else s.read(at + head, (len - head).toInt())
        at += len
    }
    return null
}

/** Calls `see` with every box inside `from..to`, going into the containers. */
private fun boxes(b: ByteArray, from: Int, to: Int, see: (type: String, at: Int, end: Int) -> Unit) {
    var at = from
    while (at + 8 <= to) {
        val len = be32(b, at)
        if (len < 8 || len > to - at) return
        val type = ascii(b, at + 4, 4)
        see(type, at + 8, at + len)
        when (type) {
            "trak", "mdia", "minf", "stbl", "udta", "ilst" -> boxes(b, at + 8, at + len, see)
            "meta" -> boxes(b, at + 12, at + len, see)
        }
        at += len
    }
}

private fun mp4Format(s: Source): Format {
    val b = moov(s) ?: return Format()
    var out: Format? = null
    var sound = false
    boxes(b, 0, b.size) { type, p, end ->
        if (type == "hdlr" && ascii(b, p + 8, 4) == "soun") sound = true
        if (type == "trak") sound = false
        if (type == "stsd" && sound && out == null && end - p >= 44) {
            val codec = ascii(b, p + 12, 4)
            var rate = be32(b, p + 40) ushr 16
            var bits: Int? = null
            // ALAC keeps its depth and full rate in its own box behind the sample entry
            if (codec == "alac" && end - p >= 44 + 36 && ascii(b, p + 48, 4) == "alac") {
                bits = u8(b, p + 61)
                rate = be32(b, p + 76)
            }
            out = Format(rate.takeIf { it > 0 }, bits)
        }
    }
    return out ?: Format()
}

// ---------- lyrics ----------
/** The lyrics a file's tags hold (ID3v2 USLT and SYLT, Vorbis comments, MP4 ©lyr). */
fun probeLyrics(s: Source, ext: String): List<EmbeddedText> = try {
    val out = ArrayList<EmbeddedText>()
    val start = afterId3(s)
    if (start > 0) id3Lyrics(s, out)
    val h = s.upTo(start, 12)
    when {
        ascii(h, 0, 4) == "fLaC" -> flacLyrics(s, start, out)
        ascii(h, 0, 4) == "OggS" -> oggLyrics(s, out)
        ascii(h, 4, 4) == "ftyp" -> mp4Lyrics(s, out)
    }
    out
} catch (e: IOException) {
    emptyList()
} catch (e: IndexOutOfBoundsException) {
    emptyList()
} catch (e: IllegalArgumentException) {
    emptyList()
}

private fun vorbisLyrics(b: ByteArray, from: Int, out: MutableList<EmbeddedText>) {
    var at = from + 4 + le32(b, from)
    val count = le32(b, at)
    at += 4
    repeat(count) {
        val len = le32(b, at)
        val c = String(b, at + 4, len, Charsets.UTF_8)
        at += 4 + len
        val eq = c.indexOf('=')
        if (eq > 0 && c.substring(0, eq).uppercase() in setOf("LYRICS", "UNSYNCEDLYRICS", "SYNCEDLYRICS")) out.add(EmbeddedText(c.substring(eq + 1)))
    }
}

private fun flacLyrics(s: Source, start: Long, out: MutableList<EmbeddedText>) {
    var at = start + 4
    do {
        val h = s.read(at, 4)
        val len = (u8(h, 1) shl 16) or (u8(h, 2) shl 8) or u8(h, 3)
        if (u8(h, 0) and 0x7f == 4) vorbisLyrics(s.read(at + 4, len), 0, out)
        at += 4 + len
    } while (u8(h, 0) and 0x80 == 0)
}

private fun oggLyrics(s: Source, out: MutableList<EmbeddedText>) {
    val packet = java.io.ByteArrayOutputStream()
    var packets = 0
    var at = 0L
    var serial = 0
    while (at < s.size) {
        val h = s.read(at, 27)
        if (ascii(h, 0, 4) != "OggS") return
        val lace = s.read(at + 27, u8(h, 26))
        val body = lace.sumOf { it.toInt() and 255 }
        if (at == 0L) serial = le32(h, 14)
        if (le32(h, 14) == serial) {
            val b = s.read(at + 27 + lace.size, body)
            var from = 0
            for (l in lace) {
                val n = l.toInt() and 255
                if (packets == 1) packet.write(b, from, n)
                from += n
                if (n < 255 && ++packets == 2) {
                    val second = packet.toByteArray()
                    vorbisLyrics(second, if (ascii(second, 0, 8) == "OpusTags") 8 else 7, out)
                    return
                }
            }
            if (packet.size() > 24 shl 20) return
        }
        at += 27 + lace.size + body
    }
}

private fun mp4Lyrics(s: Source, out: MutableList<EmbeddedText>) {
    val b = moov(s) ?: return
    boxes(b, 0, b.size) { type, p, end ->
        if (type == "\u00a9lyr" && end - p > 16 && ascii(b, p + 4, 4) == "data") out.add(EmbeddedText(String(b, p + 16, end - p - 16, Charsets.UTF_8)))
    }
}

private fun id3Lyrics(s: Source, out: MutableList<EmbeddedText>) {
    val h = s.read(0, 10)
    val version = u8(h, 3)
    val flags = u8(h, 5)
    if (version < 2 || version > 4 || flags and 0x80 != 0) return
    val end = minOf(s.size, 10L + syncsafe(h, 6))
    var p = 10L
    if (version > 2 && flags and 0x40 != 0) {
        val x = s.read(p, 4)
        p += if (version == 4) syncsafe(x, 0) else 4 + be32(x, 0)
    }
    val idLen = if (version == 2) 3 else 4
    val headLen = if (version == 2) 6 else 10
    while (p + headLen <= end) {
        val f = s.read(p, headLen)
        if (f[0].toInt() == 0) return
        val id = ascii(f, 0, idLen)
        val size = if (version == 2) (u8(f, 3) shl 16) or (u8(f, 4) shl 8) or u8(f, 5) else if (version == 4) syncsafe(f, 4) else be32(f, 4)
        if (size < 0 || p + headLen + size > end) return
        val plain = version == 2 || u8(f, 9) == 0
        if (plain && size in 5 until (1 shl 20)) {
            if (id == "USLT" || id == "ULT") uslt(s.read(p + headLen, size), out)
            if (id == "SYLT" || id == "SLT") sylt(s.read(p + headLen, size), out)
        }
        p += headLen + size
    }
}

private fun charset(encoding: Int) = when (encoding) {
    1 -> Charsets.UTF_16
    2 -> Charsets.UTF_16BE
    3 -> Charsets.UTF_8
    else -> Charsets.ISO_8859_1
}

/** The end of the zero terminated text at `from`: {end of text, start of what follows}. */
private fun terminator(b: ByteArray, from: Int, encoding: Int): Pair<Int, Int> {
    val step = if (encoding == 1 || encoding == 2) 2 else 1
    var i = from
    while (i + step <= b.size && !(b[i].toInt() == 0 && (step == 1 || b[i + 1].toInt() == 0))) i += step
    return minOf(i, b.size) to minOf(i + step, b.size)
}

private fun uslt(b: ByteArray, out: MutableList<EmbeddedText>) {
    val enc = u8(b, 0)
    val (_, from) = terminator(b, 4, enc) // behind the language and the description
    out.add(EmbeddedText(String(b, from, b.size - from, charset(enc)).trimEnd('\u0000')))
}

private fun sylt(b: ByteArray, out: MutableList<EmbeddedText>) {
    val enc = u8(b, 0)
    if (u8(b, 4) != 2) return // times in MPEG frames: not used
    var (_, at) = terminator(b, 6, enc)
    val lines = ArrayList<Pair<Long, String>>()
    while (at < b.size) {
        val (textEnd, next) = terminator(b, at, enc)
        if (next + 4 > b.size) break
        val text = String(b, at, textEnd - at, charset(enc))
        lines.add((be32(b, next).toLong() and 0xffffffffL) to text)
        at = next + 4
    }
    out.add(EmbeddedText(synced = lines))
}
