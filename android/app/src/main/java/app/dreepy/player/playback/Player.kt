package app.dreepy.player.playback

import androidx.compose.runtime.Immutable
import app.dreepy.player.library.Song
import kotlinx.coroutines.flow.StateFlow

enum class Repeat { OFF, ALL, ONE }

/** The passage that repeats (Set by ear, A-B loop). */
@Immutable
data class Loop(val startSec: Double, val endSec: Double)

@Immutable
data class PlayerState(
    val queue: List<Song> = emptyList(),
    val index: Int = -1,
    val playing: Boolean = false,
    val loading: Boolean = false,
    val shuffle: Boolean = false,
    val repeat: Repeat = Repeat.OFF,
    val loop: Loop? = null,
    /** The test song plays (measuring a marker, comparing by ear), not the queue. */
    val testing: Boolean = false,
    /** "Play failed: ..." for the current song. */
    val error: String? = null,
    /** Where the sound goes, in words ("Phone speaker", "USB: Fiio K3, bit-perfect mixer"). */
    val output: String = "",
    /** The song goes past all processing, untouched (the DAC's Pure). */
    val pure: Boolean = false,
    /** The song now playing is rendered for headphones (Atmos binaural). */
    val binaural: Boolean = false,
    /** 0..1 while the current song is being measured; null otherwise. */
    val measuring: Float? = null,
    /** Queue positions already played (what shuffle no longer picks). */
    val heard: Set<Int> = emptySet(),
) {
    val current: Song? get() = queue.getOrNull(index)
}

@Immutable
data class Position(val timeSec: Double = 0.0, val durationSec: Double = 0.0)

/** "Measure all songs" (Library settings): `missing` songs have no gain for how they would play now. */
@Immutable
data class MeasureStatus(
    val missing: Int = 0,
    val running: Boolean = false,
    val done: Int = 0,
    val total: Int = 0,
    /** "folder/file: reason" for each song of the last run that could not be measured. */
    val failed: List<String> = emptyList(),
    /** 0..1 of a song being measured now; null between songs. */
    val part: Float? = null,
)

/** The queue and the transport. Call from the main thread. Playback never starts by itself. */
interface Player {
    val state: StateFlow<PlayerState>
    /** Moves about ten times a second while playing. */
    val position: StateFlow<Position>
    /** What was played this session, oldest first. */
    val history: StateFlow<List<Song>>
    /** Empties the history. The song now playing comes back into it when another takes its place. */
    fun clearHistory()

    fun play(songs: List<Song>, startIndex: Int = 0)
    fun playNext(songs: List<Song>)
    fun addToQueue(songs: List<Song>)
    fun removeAt(index: Int)
    fun move(from: Int, to: Int)
    fun clear()
    fun jumpTo(index: Int)

    fun toggle()
    fun resume()
    fun pause()
    fun next()
    fun prev()
    fun seek(timeSec: Double)
    fun setShuffle(on: Boolean)
    fun setRepeat(repeat: Repeat)
    fun setLoop(loop: Loop?)

    /** The test song (made at the reference loudness) plays instead of the queue until `stopTestSong`. */
    fun playTestSong()
    fun stopTestSong()

    /** The output changed (a DAC arrived or left, a route was picked): the song loads again at its position and waits. */
    fun reopenOutput()

    val measureStatus: StateFlow<MeasureStatus>
    /** Measures every song that has no gain, two at a time. Nothing happens while one runs or the library scans. */
    fun measureAll()
    fun stopMeasuring()
}
