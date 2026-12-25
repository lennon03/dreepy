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
    /**
     * Files from OpenMultipleDocuments: their read permission is kept, and they are listed in one entry of [folders]
     * (`single`). Removing that entry takes them all out.
     */
    fun addSongs(uris: List<Uri>) {}
    fun rescan()
    /**
     * The permission for Android's media index, which lists new songs with their names at once; null when granted. The UI
     * asks for it before [addFolder] and [rescan] (and only then); both work without it.
     */
    fun mediaPermission(): String?

    /** Returns once what is kept on the phone has been read into the flows. */
    suspend fun awaitLoaded() {}
    /** Like [rescan] for one folder, and returns when it is done. */
    suspend fun rescanFolder(id: Long) = rescan()

    suspend fun createPlaylist(name: String): Playlist
    suspend fun renamePlaylist(id: Long, name: String)
    suspend fun setPlaylistSongs(id: Long, songIds: List<Long>)
    suspend fun deletePlaylist(id: Long)
    /** Likes all of them, or unlikes them when every one is liked already. */
    suspend fun toggleLiked(songIds: List<Long>)

    /**
     * A song listed by name only (`unread`) has its file read now; a ReplayGain tag or Atmos is only in there. The player
     * calls this before it plays or measures a song. Returns the song as it is now; null when it is gone.
     */
    suspend fun ensureRead(songId: Long): Song?

    /** The song counts as played (rules in PlayCounting). */
    suspend fun recordPlay(songId: Long)
    /** The play count as a sync with a computer makes it. */
    suspend fun setPlays(songId: Long, plays: Int) {}
    suspend fun saveMeasurement(songId: Long, m: Measurement)

    /** The measured songs that have not been written into their tags, nor found unfit for it. */
    suspend fun tagTargets(): List<TagTarget> = emptyList()
    /**
     * Runs `write` on a song's file while no scan runs, and keeps the song as the same one (measured level, waveform,
     * playlists) under the file's new size and date. Null: the song is gone.
     */
    suspend fun rewriteFile(songId: Long, write: suspend (TagTarget) -> Rewrite): Rewrite? = null

    /** The loudness lab's analysis, as `loudnessProfileToJson` writes it. */
    suspend fun loudnessProfile(songId: Long): String?
    suspend fun saveLoudnessProfile(songId: Long, json: String)
    /** A song's level per half second, for seek bars. */
    suspend fun waveform(songId: Long): ByteArray?
    suspend fun saveWaveform(songId: Long, levels: ByteArray)

    /** The cover scaled to about `px`, cached on disk; null when the song has none. */
    suspend fun cover(song: Song, px: Int): Bitmap?
    /** The cover if it is in memory this moment, for drawing without a blank frame; null says nothing about it. */
    fun coverNow(song: Song, px: Int): Bitmap? = null
    /** A lyrics file next to the song or its tags, then (only with `web`) lrclib.net. */
    suspend fun lyrics(song: Song, web: Boolean): Lyrics?
}
