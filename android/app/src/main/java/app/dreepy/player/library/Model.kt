package app.dreepy.player.library

import androidx.compose.runtime.Immutable

/** A song of the library (the web version's `Track`). Gains and peaks are dB; null = not known. */
@Immutable
data class Song(
    val id: Long,
    /** content:// document uri, under its folder's tree. */
    val uri: String,
    val folderId: Long,
    /** The folder it is in, from the added folder's name: "Music/Album". */
    val dir: String,
    val fileName: String,
    val size: Long,
    val modified: Long,
    val title: String,
    val artist: String,
    val albumArtist: String,
    val album: String,
    val trackNo: Int? = null,
    val discNo: Int? = null,
    val year: Int? = null,
    val genre: String? = null,
    val composer: String? = null,
    val durationSec: Double = 0.0,
    /** To the -18 LUFS reference (R128 tags already converted). */
    val trackGainDb: Double? = null,
    val albumGainDb: Double? = null,
    val loudnessLufs: Double? = null,
    /** True peak in dBFS; above 0 for some lossy songs. */
    val peakDb: Double? = null,
    /** Clipping protection held the gain back. */
    val capped: Boolean = false,
    val channels: Int? = null,
    val sampleRate: Int? = null,
    /** Integer depth of a lossless file; null for lossy ones. */
    val bits: Int? = null,
    val hasArt: Boolean = false,
    /** "flac", "mp3", ... */
    val format: String = "",
    val addedAt: Long = 0,
    val plays: Int = 0,
    val playedAt: Long? = null,
    /** E-AC-3 (Atmos): decoded by OpenJOC in the core. */
    val spatial: Boolean = false,
    /** The render the gain of a spatial song was measured in. */
    val spatialRender: String? = null,
    /** Listed by name from the media index; its file has not been read yet. */
    val unread: Boolean = false,
)

@Immutable
data class Folder(
    val id: Long, val name: String, val uri: String,
    /** Not a picked folder: the songs added one by one. */
    val single: Boolean = false,
)

@Immutable
data class Playlist(val id: Long, val name: String, val songIds: List<Long>)

/** The star in the player adds songs to the playlist with this name; it is made on the first star. */
const val LIKED = "Liked Songs"

@Immutable
data class ScanState(val running: Boolean = false, val done: Int = 0, val total: Int = 0, val error: String? = null)

@Immutable
data class LyricLine(val timeSec: Double?, val text: String)

@Immutable
data class Lyrics(val lines: List<LyricLine>, val synced: Boolean, val source: String)

/** A song whose loudness was measured here, so that it can be written into its tags. */
data class TagTarget(
    val songId: Long, val name: String, val folderUri: String, val folderName: String,
    /** Added on its own, not through a folder. */
    val single: Boolean,
    val dirDocId: String, val uri: String, val size: Long, val modified: Long,
    val gainDb: Double, val lufs: Double?, val peakDb: Double?, val channels: Int?,
)

/** What became of writing a song's file anew. */
sealed interface Rewrite {
    /** Written; the song's uri now. */
    data class Done(val uri: String) : Rewrite
    /** This file is left as it is for good (until it changes). */
    data class Left(val reason: String) : Rewrite
    data class Retry(val reason: String) : Rewrite
}

/** What measuring a song found (playback decodes, the library keeps it). Null fields leave what is stored. */
data class Measurement(
    val trackGainDb: Double? = null,
    val loudnessLufs: Double? = null,
    val peakDb: Double? = null,
    val channels: Int? = null,
    val sampleRate: Int? = null,
    val durationSec: Double? = null,
    val spatialRender: String? = null,
)
