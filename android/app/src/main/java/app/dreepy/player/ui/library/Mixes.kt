package app.dreepy.player.ui.library

import app.dreepy.player.library.LibraryViews
import app.dreepy.player.library.Song
import kotlin.random.Random

/** What a card of "Top picks" stands for: a list to look through, to play or to keep as a playlist. */
internal class Mix(val name: String, val mood: Mood, val songs: List<Song>)

internal object Mixes {
    const val OBSESSIONS = "obsessions"
    const val MOST = "most"
    const val ARTIST = "artist:"
    const val SHUFFLE = "shuffle:"
    const val SHUFFLED = 50
    private const val ESSENTIALS = 25

    fun of(data: LibraryViews, id: String, now: Long): Mix? {
        val mix = when {
            id == OBSESSIONS -> Mix("Obsessions", Mood.FOLDS, homeContent(data, now).obsessions)
            id == MOST -> Mix("Most played", Mood.PEAKS, homeContent(data, now).mostPlayed)
            id.startsWith(ARTIST) -> {
                val name = id.removePrefix(ARTIST)
                val songs = data.artistByName[name]?.albums?.flatMap { it.songs }.orEmpty()
                Mix("$name Essentials", Mood.ORBS, songs.sortedByDescending { it.plays }.take(ESSENTIALS))
            }
            // the seed is in the id: the same songs in the same order for as long as the page is there
            id.startsWith(SHUFFLE) -> Mix("Shuffle mix", Mood.TILES, data.songs.shuffled(Random(id.removePrefix(SHUFFLE).toLongOrNull() ?: 0L)).take(SHUFFLED))
            else -> return null
        }
        return mix.takeIf { it.songs.isNotEmpty() }
    }
}
