package app.dreepy.player.library

import android.graphics.Bitmap
import android.net.Uri
import kotlinx.coroutines.flow.StateFlow

/**
 * The library: folders picked through the Storage Access Framework, their songs, playlists, play counts, covers and lyrics.
 * Kept on the phone. All flows are safe to collect on the main thread; suspend functions may be called from it.
 */
interface Library {
    val songs: StateFlow<List<Song>>
    val folders: StateFlow<List<Folder>>
    val playlists: StateFlow<List<Playlist>>
    val scan: StateFlow<ScanState>
    /** One line per thing worth saying about the last scans (permission, index matches, who read what, times). */
    val scanReport: StateFlow<List<String>>

    fun song(id: Long): Song?

    /** A tree uri from OpenDocumentTree; takes the persistable permission and scans. */
    fun addFolder(treeUri: Uri)
    fun removeFolder(id: Long)
    fun rescan()

    suspend fun createPlaylist(name: String): Playlist
    suspend fun renamePlaylist(id: Long, name: String)
    suspend fun setPlaylistSongs(id: Long, songIds: List<Long>)
    suspend fun deletePlaylist(id: Long)
    /** Likes all of them, or unlikes them when every one is liked already. */
    suspend fun toggleLiked(songIds: List<Long>)

    /** The song counts as played (rules in PlayCounting). */
    suspend fun recordPlay(songId: Long)
    suspend fun saveMeasurement(songId: Long, m: Measurement)

    /** The loudness lab's analysis, as `loudnessProfileToJson` writes it. */
    suspend fun loudnessProfile(songId: Long): String?
    suspend fun saveLoudnessProfile(songId: Long, json: String)
    /** A song's level per half second, for seek bars. */
    suspend fun waveform(songId: Long): ByteArray?
    suspend fun saveWaveform(songId: Long, levels: ByteArray)

    /** The cover scaled to about `px`, cached on disk; null when the song has none. */
    suspend fun cover(song: Song, px: Int): Bitmap?
    /** A lyrics file next to the song or its tags, then (only with `web`) lrclib.net. */
    suspend fun lyrics(song: Song, web: Boolean): Lyrics?
}
