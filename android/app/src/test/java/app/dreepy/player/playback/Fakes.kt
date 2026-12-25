package app.dreepy.player.playback

import android.graphics.Bitmap
import android.net.Uri
import app.dreepy.core.LoudnessProfile
import app.dreepy.player.library.Folder
import app.dreepy.player.library.Library
import app.dreepy.player.library.Lyrics
import app.dreepy.player.library.Measurement
import app.dreepy.player.library.Playlist
import app.dreepy.player.library.ScanState
import app.dreepy.player.library.Song
import app.dreepy.player.sound.PlayContext
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.MutableStateFlow

fun song(id: Long, gain: Double? = -3.0, peak: Double? = -1.0, spatial: Boolean = false, render: String? = null, dur: Double = 100.0) = Song(
    id = id, uri = "content://s/$id", folderId = 1, dir = "Music", fileName = "$id.flac", size = 1, modified = 1,
    title = "Song $id", artist = "A", albumArtist = "A", album = "B", durationSec = dur, trackGainDb = gain,
    peakDb = peak, spatial = spatial, spatialRender = render, channels = 2,
)

class FakeLibrary(initial: List<Song> = emptyList()) : Library {
    override val songs = MutableStateFlow(initial)
    override val folders = MutableStateFlow(emptyList<Folder>())
    override val playlists = MutableStateFlow(emptyList<Playlist>())
    override val scan = MutableStateFlow(ScanState())
    override val scanReport = MutableStateFlow(emptyList<String>())
    val measured = mutableListOf<Pair<Long, Measurement>>()
    val plays = mutableListOf<Long>()
    override fun song(id: Long) = songs.value.firstOrNull { it.id == id }
    override fun addFolder(treeUri: Uri) {}
    override fun removeFolder(id: Long) {}
    override fun rescan() {}
    override fun mediaPermission(): String? = null
    override suspend fun ensureRead(songId: Long) = song(songId)
    override suspend fun createPlaylist(name: String) = Playlist(1, name, emptyList())
    override suspend fun renamePlaylist(id: Long, name: String) {}
    override suspend fun setPlaylistSongs(id: Long, songIds: List<Long>) {}
    override suspend fun deletePlaylist(id: Long) {}
    override suspend fun toggleLiked(songIds: List<Long>) {}
    override suspend fun recordPlay(songId: Long) { plays += songId }
    override suspend fun saveMeasurement(songId: Long, m: Measurement) { measured += songId to m }
    override suspend fun loudnessProfile(songId: Long): String? = null
    override suspend fun saveLoudnessProfile(songId: Long, json: String) {}
    override suspend fun waveform(songId: Long): ByteArray? = null
    override suspend fun saveWaveform(songId: Long, levels: ByteArray) {}
    override suspend fun cover(song: Song, px: Int): Bitmap? = null
    override suspend fun lyrics(song: Song, web: Boolean): Lyrics? = null
}

class FakeSound : SoundPort {
    override val spatialMode = MutableStateFlow("binaural-dreepy")
    override val lab = MutableStateFlow(Lab.NONE)
    override val convolution = MutableStateFlow(false)
    var given = PlayContext()
    override fun setContext(context: PlayContext) { given = context }
}

/** The core's rules as simple stand-ins, so what the player asks is seen. */
class FakeRules : Rules {
    override fun playRender(mode: String) = mode
    override fun spatialGain(gainDb: Double?, measuredIn: String?, render: String) =
        if (gainDb == null) -8.0 else if (measuredIn == render) gainDb else gainDb - 6
    override fun needsSpatialGain(gainDb: Double?, measuredIn: String?, render: String) = gainDb == null || measuredIn != render
    override fun headroomPeakDb(peakDb: Double?, labGain: Boolean, convolution: Boolean, multichannel: Boolean) =
        if (labGain || convolution) 0.0 else peakDb ?: 0.0
}

class FakeDeck : Deck {
    override var listener: EngineListener? = null
    val loads = mutableListOf<Pair<Int, LoadSpec>>()
    val calls = mutableListOf<String>()
    val last get() = loads.last()
    override fun load(token: Int, spec: LoadSpec) { loads += token to spec; calls += "load"; next = null }
    override fun play() { calls += "play" }
    override fun pause() { calls += "pause" }
    override fun seek(timeSec: Double) { calls += "seek $timeSec" }
    override fun setLoop(loop: Loop?) {}
    override fun setProfile(token: Int, profile: LoudnessProfile?) {}
    override fun close() { calls += "close" }

    class Prepared(val forToken: Int, val token: Int, val spec: LoadSpec, val context: PlayContext)
    /** The song made ready now; null after a cancel or a load. */
    var next: Prepared? = null
    var cancels = 0
    override fun prepareNext(forToken: Int, token: Int, spec: LoadSpec, context: PlayContext) {
        next = Prepared(forToken, token, spec, context)
    }
    override fun cancelNext() {
        cancels++
        next = null
    }

    /** The prepared song is what is heard now. */
    fun goOver() {
        val n = next!!
        next = null
        loads += n.token to n.spec
        listener!!.advanced(n.token, n.spec.song!!.durationSec)
    }

    /** The deck says the last load opened and, unless it was asked not to play, plays. */
    fun started(held: Boolean = false) {
        val (t, spec) = last
        listener!!.opened(t, spec.song?.durationSec ?: 8.0, "Phone output", false, held)
        if (spec.autoplay && !held) listener!!.playing(t)
    }
    fun end() = listener!!.ended(last.first)
    fun at(sec: Double) = listener!!.position(last.first, sec)
}

class FakeAnalysis : Analysis {
    /** Set to make a measure wait, to look at what happens meanwhile. */
    var gate: CompletableDeferred<Unit>? = null
    var result: (Song) -> Measurement? = { Measurement(trackGainDb = -5.0, loudnessLufs = -13.0, peakDb = -0.5) }
    val measured = mutableListOf<Pair<Long, String?>>()
    override suspend fun measure(song: Song, render: String?, progress: (Float) -> Unit): Measurement? {
        measured += song.id to render
        gate?.await()
        return result(song)
    }
    override suspend fun labProfile(song: Song, render: String?): LoudnessProfile? = null
    override suspend fun waveform(song: Song) {}
    override fun wantHead(mode: String) {}
}

class FakeFocus : Focus {
    var granted = true
    override fun request() = granted
    override fun abandon() {}
}
