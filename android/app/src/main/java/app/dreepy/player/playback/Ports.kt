package app.dreepy.player.playback

import app.dreepy.core.LoudnessProfile
import app.dreepy.player.library.Measurement
import app.dreepy.player.library.Song
import app.dreepy.player.sound.PlayContext
import kotlinx.coroutines.flow.StateFlow

/** What `PlayerCore` asks of the sound settings. */
interface SoundPort {
    val spatialMode: StateFlow<String>
    val lab: StateFlow<Lab>
    /** A room file is there and switched on. */
    val convolution: StateFlow<Boolean>
    fun setContext(context: PlayContext)
}

/** `song` null: the test song. `render`: the Atmos render; `binaural` switches the convolution off. */
data class LoadSpec(
    val song: Song?,
    val render: String? = null,
    val binaural: Boolean = false,
    val profile: LoudnessProfile? = null,
    val startSec: Double = 0.0,
    val autoplay: Boolean = false,
)

/** Plays one song at a time. Events come to `listener` on the main thread, with the token of the load they belong to. */
interface Deck {
    var listener: EngineListener?
    fun load(token: Int, spec: LoadSpec)
    fun play()
    fun pause()
    fun seek(timeSec: Double)
    fun setLoop(loop: Loop?)
    /** The loudness lab's profile arrived for the song that plays. */
    fun setProfile(token: Int, profile: LoudnessProfile?)
    /**
     * Makes the song after the one loaded as [forToken] ready, to follow it without a gap, with [context] as its level. It is
     * taken only if it fits the output the current song plays on; otherwise nothing happens and the song loads as usual at
     * the end. When it becomes the audible one, `EngineListener.advanced` comes with [token].
     */
    fun prepareNext(forToken: Int, token: Int, spec: LoadSpec, context: PlayContext) {}
    /** Nothing follows without a gap. If its sound is already on the way to the output, it is taken back. */
    fun cancelNext() {}
    fun close()
}

/** Decoding done for its numbers. All calls may be cancelled; null means it could not be done. */
interface Analysis {
    /** Loudness, gain, true peak (and the render, for an Atmos song). Throws SecurityException when the file may not be read. */
    suspend fun measure(song: Song, render: String?, progress: (Float) -> Unit): Measurement?
    suspend fun labProfile(song: Song, render: String?): LoudnessProfile?
    /** Makes and stores the seek bar's levels if there are none. */
    suspend fun waveform(song: Song)
    /** The head model for `mode` is wanted (downloaded in the background; it counts from the next play). */
    fun wantHead(mode: String)
}

/** Android's audio focus; losses and gains come back through `PlayerCore`. */
interface Focus {
    fun request(): Boolean
    fun abandon()
}
