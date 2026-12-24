package app.dreepy.player.playback

import android.content.Context
import app.dreepy.player.library.Library
import app.dreepy.player.library.Song
import app.dreepy.player.sound.HeadModels
import app.dreepy.player.sound.RoomStore
import app.dreepy.player.sound.SoundStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Not written yet: a queue that plays nothing. */
class PlayerImpl(context: Context, scope: CoroutineScope, library: Library, sound: SoundStore, heads: HeadModels, room: RoomStore, outputs: OutputProvider) : Player {
    override val state: StateFlow<PlayerState> = MutableStateFlow(PlayerState())
    override val position: StateFlow<Position> = MutableStateFlow(Position())
    override val history: StateFlow<List<Song>> = MutableStateFlow(emptyList())
    override fun play(songs: List<Song>, startIndex: Int) {}
    override fun playNext(songs: List<Song>) {}
    override fun addToQueue(songs: List<Song>) {}
    override fun removeAt(index: Int) {}
    override fun move(from: Int, to: Int) {}
    override fun clear() {}
    override fun jumpTo(index: Int) {}
    override fun toggle() {}
    override fun resume() {}
    override fun pause() {}
    override fun next() {}
    override fun prev() {}
    override fun seek(timeSec: Double) {}
    override fun setShuffle(on: Boolean) {}
    override fun setRepeat(repeat: Repeat) {}
    override fun setLoop(loop: Loop?) {}
    override fun playTestSong() {}
    override fun stopTestSong() {}
    override fun reopenOutput() {}
}
