package app.dreepy.player.library

// What a file's tags mean for the library (shared/tags.ts, shared/math.ts isGainCapped, web/core/web/measuring.ts). Pure.

val AUDIO_EXTENSIONS = setOf("flac", "mp3", "m4a", "aac", "ogg", "opus", "wav", "webm", "ec3", "eac3")
/** Raw E-AC-3 streams: no container and no tags. */
val RAW_EAC3_EXTENSIONS = setOf("ec3", "eac3")
/** Pictures in a song's folder that count as its cover, best first (name without extension, then extension). */
val COVER_NAMES = listOf("cover", "folder", "front", "album", "albumart")
val COVER_EXTS = listOf("jpg", "jpeg", "png", "webp")

fun extensionOf(name: String): String = name.substring(name.lastIndexOf('.') + 1).lowercase()

/** The better cover has the lower number; -1: not a cover. */
fun coverRank(fileName: String): Int {
    val name = fileName.lowercase()
    val dot = name.lastIndexOf('.')
    if (dot < 0) return -1
    val n = COVER_NAMES.indexOf(name.substring(0, dot))
    val e = COVER_EXTS.indexOf(name.substring(dot + 1))
    return if (n < 0 || e < 0) -1 else n * COVER_EXTS.size + e
}

private val NUMBER = Regex("""^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?""")

/** JavaScript's parseFloat: the number a text starts with ("-9.12 dB"). */
fun leadingNumber(s: String): Double? = NUMBER.find(s)?.value?.trim()?.toDoubleOrNull()?.takeIf { it.isFinite() }

private val INTEGER = Regex("""^\s*[+-]?\d+""")
private fun positive(s: String?): Int? = s?.let { INTEGER.find(it)?.value?.trim()?.toIntOrNull() }?.takeIf { it > 0 }

private fun round2(x: Double) = Math.round(x * 100) / 100.0

/** A file's tags as they were read, before the library's rules. `gains`: ReplayGain and R128, name (upper case) to value. */
data class RawTags(
    val title: String? = null,
    val artist: String? = null,
    val albumArtist: String? = null,
    val album: String? = null,
    val track: String? = null,
    val disc: String? = null,
    val date: String? = null,
    val genre: String? = null,
    val composer: String? = null,
    val durationSec: Double = 0.0,
    val channels: Int = 0,
    val codec: String = "",
    val picture: Boolean = false,
    val sampleRate: Int? = null,
    val bits: Int? = null,
    val gains: List<Pair<String, String>> = emptyList(),
)

/** A song's tags as the library keeps them. */
data class SongTags(
    val title: String, val artist: String, val albumArtist: String, val album: String,
    val trackNo: Int?, val discNo: Int?, val year: Int?, val genre: String?, val composer: String?,
    val durationSec: Double, val spatial: Boolean, val trackGainDb: Double?, val albumGainDb: Double?, val trackPeak: Double?,
    val hasPicture: Boolean, val channels: Int?, val sampleRate: Int?, val bits: Int?,
    /** The loudness and true peak the computer measured, from a compressed copy it made: both or neither. */
    val loudnessLufs: Double? = null, val truePeakDb: Double? = null,
)

private val LUFS = Regex("""^\s*(-\d+(?:\.\d*)?)\s*LUFS\s*$""", RegexOption.IGNORE_CASE)

/** `fileTitle`: the file name without extension, used when the song has no title. `ext`: the file's extension, lower case. */
fun tagsOf(raw: RawTags, fileTitle: String, ext: String): SongTags {
    fun value(name: String) = raw.gains.firstOrNull { it.first == name }?.second
    fun number(name: String) = value(name)?.let(::leadingNumber)
    // Q7.8 relative to -23 LUFS, moved to the -18 reference
    fun r128(name: String) = value(name)?.trim()?.toDoubleOrNull()?.takeIf { it.isFinite() }?.let { it / 256 + 5 }
    // what a ReplayGain gain lacks to -18 LUFS, from the reference the file declares (some taggers aim at -23)
    val toReference = raw.gains.filter { it.first.endsWith("REPLAYGAIN_REFERENCE_LOUDNESS") }
        .firstNotNullOfOrNull { LUFS.find(it.second)?.groupValues?.get(1)?.toDouble() }?.let { -18 - it } ?: 0.0
    fun moved(gain: Double?) = gain?.let { round2(it + toReference) }
    val artist = raw.artist?.ifEmpty { null } ?: raw.albumArtist?.ifEmpty { null } ?: "Unknown Artist"
    // written together by the computer into the copies it makes, so the song is not measured again here
    val lufs = number("DREEPY_LOUDNESS_LUFS")
    val truePeak = number("DREEPY_PEAK_DB")
    val measured = lufs != null && truePeak != null
    return SongTags(
        title = raw.title?.ifEmpty { null } ?: fileTitle,
        artist = artist,
        albumArtist = raw.albumArtist?.ifEmpty { null } ?: artist,
        album = raw.album?.ifEmpty { null } ?: "Unknown Album",
        trackNo = positive(raw.track), discNo = positive(raw.disc), year = positive(raw.date),
        genre = raw.genre?.ifEmpty { null }, composer = raw.composer?.ifEmpty { null },
        durationSec = raw.durationSec.takeIf { it.isFinite() } ?: 0.0,
        spatial = raw.codec == "E-AC-3" || ext in RAW_EAC3_EXTENSIONS,
        trackGainDb = moved(number("REPLAYGAIN_TRACK_GAIN")) ?: r128("R128_TRACK_GAIN"),
        albumGainDb = moved(number("REPLAYGAIN_ALBUM_GAIN")) ?: r128("R128_ALBUM_GAIN"),
        trackPeak = number("REPLAYGAIN_TRACK_PEAK"),
        hasPicture = raw.picture,
        channels = raw.channels.takeIf { it > 0 },
        sampleRate = raw.sampleRate, bits = raw.bits,
        loudnessLufs = lufs.takeIf { measured }, truePeakDb = truePeak.takeIf { measured },
    )
}

/** Clipping protection in the tagger held this gain at the song's peak. */
fun isGainCapped(gainDb: Double?, peak: Double?): Boolean {
    if (gainDb == null || peak == null || !(peak > 0) || gainDb < 0) return false
    val peakDb = 20 * Math.log10(peak)
    return Math.abs(gainDb + peakDb) <= 0.02 || (gainDb == 0.0 && peakDb > 0)
}

/** A tag's peak is a sample peak; what the speakers get can be higher between samples, so it is taken this much higher. */
const val TAG_PEAK_MARGIN_DB = 3.0

/**
 * The peak to keep headroom for, never knowingly too low: the measured one (or the loudness profile's, for up to two
 * channels), else the tags' with a margin where the gain is the tags' too. Null: not known.
 */
fun knownPeakDb(
    peakDb: Double?, profileTruePeakDb: Double?, spatial: Boolean, channels: Int?, measured: Boolean, trackGainDb: Double?, trackPeak: Double?,
): Double? {
    if (peakDb != null) return peakDb
    val two = channels != null && channels <= 2
    if (spatial || !two) return null
    // (the profile rounds to 0.1 dB, hence the 0.05 on top)
    if (profileTruePeakDb != null && profileTruePeakDb > -99) return round2(profileTruePeakDb + 0.05)
    if (measured || trackGainDb == null || trackPeak == null || !(trackPeak > 0)) return null
    return round2(round2(20 * Math.log10(trackPeak)) + TAG_PEAK_MARGIN_DB)
}
