package app.dreepy.player.library

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Not written yet: an empty library. */
class LibraryImpl(context: Context, scope: CoroutineScope) : Library {
    override val songs: StateFlow<List<Song>> = MutableStateFlow(emptyList())
    override val folders: StateFlow<List<Folder>> = MutableStateFlow(emptyList())
    override val playlists: StateFlow<List<Playlist>> = MutableStateFlow(emptyList())
    override val scan: StateFlow<ScanState> = MutableStateFlow(ScanState())
    override val scanReport: StateFlow<List<String>> = MutableStateFlow(emptyList())
    override fun song(id: Long): Song? = null
    override fun addFolder(treeUri: Uri) {}
    override fun removeFolder(id: Long) {}
    override fun rescan() {}
    override suspend fun createPlaylist(name: String): Playlist = Playlist(0, name, emptyList())
    override suspend fun renamePlaylist(id: Long, name: String) {}
    override suspend fun setPlaylistSongs(id: Long, songIds: List<Long>) {}
    override suspend fun deletePlaylist(id: Long) {}
    override suspend fun toggleLiked(songIds: List<Long>) {}
    override suspend fun recordPlay(songId: Long) {}
    override suspend fun saveMeasurement(songId: Long, m: Measurement) {}
    override suspend fun loudnessProfile(songId: Long): String? = null
    override suspend fun saveLoudnessProfile(songId: Long, json: String) {}
    override suspend fun waveform(songId: Long): ByteArray? = null
    override suspend fun saveWaveform(songId: Long, levels: ByteArray) {}
    override suspend fun cover(song: Song, px: Int): Bitmap? = null
    override suspend fun lyrics(song: Song, web: Boolean): Lyrics? = null
}
