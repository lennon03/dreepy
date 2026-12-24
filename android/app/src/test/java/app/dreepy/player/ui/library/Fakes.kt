package app.dreepy.player.ui.library

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.net.Uri
import app.dreepy.player.library.Folder
import app.dreepy.player.library.Library
import app.dreepy.player.library.LIKED
import app.dreepy.player.library.LyricLine
import app.dreepy.player.library.Lyrics
import app.dreepy.player.library.Measurement
import app.dreepy.player.library.Playlist
import app.dreepy.player.library.ScanState
import app.dreepy.player.library.Song
import app.dreepy.player.playback.Loop
import app.dreepy.player.playback.MeasureStatus
import app.dreepy.player.playback.Player
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.playback.Position
import app.dreepy.player.playback.Repeat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update

/** Invented songs. */
object Invented {
    private val albums = listOf(
        Triple("Glass Harbor", "Mira Solen", 2021),
        Triple("Paper Lanterns", "The Quiet Fields", 2018),
        Triple("Night Ferry", "Oren Vale", 2023),
        Triple("Slow Orchard", "Mira Solen", 2019),
        Triple("Copper Weather", "Juno Park Trio", 2016),
        Triple("Éclats", "Zéphyr Morand", 2020),
        Triple("Amber Lines", "Halden", 2014),
        Triple("Tidewater", "Bright Kettle", 2022),
    )
    private val words = listOf("Morning", "Salt", "Windows", "Ember", "Lighthouse", "Drift", "Cinder", "Willow", "Harbor", "Signal")

    fun songs(count: Int = 60): List<Song> = List(count) { i ->
        val (album, artist, year) = albums[i % albums.size]
        Song(
            id = i + 1L, uri = "content://x/$i", folderId = 1, dir = "Music/$artist/$album", fileName = "$i.flac", size = 1000, modified = 1,
            title = "${words[i % words.size]} ${words[(i / 3) % words.size]} ${i + 1}", artist = artist, albumArtist = artist, album = album,
            trackNo = i / albums.size + 1, year = year, genre = listOf("Folk", "Jazz", "Ambient")[i % 3], composer = if (i % 2 == 0) artist else null,
            durationSec = 150.0 + (i * 17 % 200), hasArt = true, format = "flac", sampleRate = 96000, bits = 24, addedAt = i.toLong(),
            plays = i % 5, playedAt = if (i % 4 == 0) 1000L + i else null,
        )
    }

    /** A cover: two colours of its own, by album. */
    fun cover(song: Song, px: Int): Bitmap {
        val n = px.coerceAtMost(256)
        val b = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888)
        val hue = (song.album.hashCode() and 0x7fffffff) % 360f
        val paint = Paint().apply {
            shader = LinearGradient(
                0f, 0f, n.toFloat(), n.toFloat(), android.graphics.Color.HSVToColor(floatArrayOf(hue, .65f, .85f)),
                android.graphics.Color.HSVToColor(floatArrayOf((hue + 70) % 360, .7f, .35f)), Shader.TileMode.CLAMP,
            )
        }
        Canvas(b).drawRect(0f, 0f, n.toFloat(), n.toFloat(), paint)
        return b
    }
}

class FakeLibrary(
    all: List<Song> = Invented.songs(), lists: List<Playlist>? = null,
    private val art: (Song, Int) -> Bitmap = Invented::cover,
) : Library {
    override val songs = MutableStateFlow(all)
    override val folders = MutableStateFlow(if (all.isEmpty()) emptyList() else listOf(Folder(1, "Music", "content://x")))
    override val playlists = MutableStateFlow(
        lists ?: if (all.size < 10) emptyList() else listOf(
            Playlist(1, LIKED, listOf(1, 4, 9)), Playlist(2, "Sunday", listOf(2, 3, 5, 8, 13)), Playlist(3, "Focus", listOf(6, 7)),
        ),
    )
    override val scan = MutableStateFlow(ScanState())
    override val scanReport = MutableStateFlow(emptyList<String>())
    var lyricsText: Lyrics? = Lyrics(
        List(20) { LyricLine(it * 6.0, listOf("The harbor lights are low", "and the ferry hums along", "salt on every window", "we are nearly home")[it % 4]) },
        true, "file",
    )

    override fun song(id: Long) = songs.value.firstOrNull { it.id == id }
    override fun addFolder(treeUri: Uri) {}
    override fun removeFolder(id: Long) {}
    override fun rescan() {}
    override fun mediaPermission(): String? = null
    override suspend fun createPlaylist(name: String) = Playlist(100L + playlists.value.size, name, emptyList()).also { p -> playlists.update { it + p } }
    override suspend fun renamePlaylist(id: Long, name: String) = playlists.update { l -> l.map { if (it.id == id) it.copy(name = name) else it } }
    override suspend fun setPlaylistSongs(id: Long, songIds: List<Long>) = playlists.update { l -> l.map { if (it.id == id) it.copy(songIds = songIds) else it } }
    override suspend fun deletePlaylist(id: Long) = playlists.update { l -> l.filter { it.id != id } }
    override suspend fun toggleLiked(songIds: List<Long>) {
        val liked = playlists.value.firstOrNull { it.name == LIKED } ?: createPlaylist(LIKED)
        val have = liked.songIds.toSet()
        setPlaylistSongs(liked.id, if (songIds.all { it in have }) liked.songIds - songIds.toSet() else liked.songIds + songIds.filterNot { it in have })
    }
    override suspend fun ensureRead(songId: Long) = song(songId)
    override suspend fun recordPlay(songId: Long) {}
    override suspend fun saveMeasurement(songId: Long, m: Measurement) {}
    override suspend fun loudnessProfile(songId: Long): String? = null
    override suspend fun saveLoudnessProfile(songId: Long, json: String) {}
    override suspend fun waveform(songId: Long) = ByteArray(360) { i -> (150 + 60 * kotlin.math.sin(i / 7.0) + (i * 31 % 40)).toInt().toByte() }
    override suspend fun saveWaveform(songId: Long, levels: ByteArray) {}
    override suspend fun cover(song: Song, px: Int): Bitmap = art(song, px)
    override suspend fun lyrics(song: Song, web: Boolean) = lyricsText
}

class FakePlayer : Player {
    override val state = MutableStateFlow(PlayerState())
    override val position = MutableStateFlow(Position())
    override val history = MutableStateFlow(emptyList<Song>())
    override fun clearHistory() { history.value = emptyList() }
    val calls = ArrayList<String>()

    override fun play(songs: List<Song>, startIndex: Int) {
        calls.add("play ${songs.size} at $startIndex")
        state.update { it.copy(queue = songs, index = startIndex, playing = true) }
        position.value = Position(0.0, songs[startIndex].durationSec)
    }
    override fun playNext(songs: List<Song>) { calls.add("next ${songs.size}"); state.update { it.copy(queue = it.queue.take(it.index + 1) + songs + it.queue.drop(it.index + 1)) } }
    override fun addToQueue(songs: List<Song>) { calls.add("add ${songs.size}"); state.update { it.copy(queue = it.queue + songs) } }
    override fun removeAt(index: Int) { state.update { it.copy(queue = it.queue.filterIndexed { i, _ -> i != index }) } }
    override fun move(from: Int, to: Int) { calls.add("move $from $to") }
    override fun clear() { state.value = PlayerState() }
    override fun jumpTo(index: Int) { calls.add("jump $index"); state.update { it.copy(index = index) } }
    override fun toggle() { state.update { it.copy(playing = !it.playing) } }
    override fun resume() { state.update { it.copy(playing = true) } }
    override fun pause() { state.update { it.copy(playing = false) } }
    override fun next() { calls.add("skip") }
    override fun prev() { calls.add("prev") }
    override fun seek(timeSec: Double) { calls.add("seek"); position.update { it.copy(timeSec = timeSec) } }
    override fun setShuffle(on: Boolean) { state.update { it.copy(shuffle = on) } }
    override fun setRepeat(repeat: Repeat) { state.update { it.copy(repeat = repeat) } }
    override fun setLoop(loop: Loop?) { state.update { it.copy(loop = loop) } }
    override fun playTestSong() {}
    override fun stopTestSong() {}
    override fun reopenOutput() {}
    override val measureStatus = MutableStateFlow(MeasureStatus())
    override fun measureAll() {}
    override fun stopMeasuring() {}
}
