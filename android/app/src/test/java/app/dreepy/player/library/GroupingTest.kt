package app.dreepy.player.library

import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

private fun t(
    id: Long, title: String = "t$id", genre: String? = null, dir: String = "", plays: Int = 0, playedAt: Long? = null,
    durationSec: Double = 200.0, artist: String = "A", album: String = "X", hasArt: Boolean = false, year: Int? = null,
) = Song(
    id = id, uri = "u$id", folderId = 1, dir = dir, fileName = "f$id", size = 1, modified = 1, title = title, artist = artist,
    albumArtist = artist, album = album, trackNo = id.toInt(), genre = genre, durationSec = durationSec, addedAt = id, plays = plays,
    playedAt = playedAt, hasArt = hasArt, year = year,
)

private fun ids(l: List<Song>) = l.map { it.id }

/** shared/library.test.ts, and the albums, artists and search of web/player. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class GroupingTest {
    @Test
    fun sortingGoesBothWaysAndKeepsEqualOnesInTheirOrder() {
        val l = listOf(t(1, "b"), t(2, "A"), t(3, "a10"), t(4, "a2"))
        assertEquals(listOf(2L, 4, 3, 1), ids(sortSongs(l, SongSort.TITLE)))
        assertEquals(listOf(1L, 3, 4, 2), ids(sortSongs(l, SongSort.TITLE, true)))
        assertEquals(listOf(1L, 2, 3, 4), ids(sortSongs(l, SongSort.LENGTH, true)))
        assertEquals(listOf(1L, 2, 3, 4), ids(l))
    }

    @Test
    fun letters() {
        assertEquals(listOf("E", "Z", "#", "#", "#"), listOf("Émile", " zed", "99 Red", "...And", "").map(::letterOf))
        assertEquals(listOf(Letter("#", 0), Letter("A", 1), Letter("C", 3)), letterIndex(listOf("1", "Abc", "abd", "Cee")))
    }

    @Test
    fun groupingLeavesOutSongsWithoutTheThing() {
        val g = groupSongs(listOf(t(1, genre = "Rock"), t(2), t(3, genre = "Jazz"), t(4, genre = "Rock")), { it.genre })
        assertEquals(listOf("Jazz" to listOf(3L), "Rock" to listOf(1L, 4L)), g.map { it.name to ids(it.songs) })
    }

    @Test
    fun foldersFlatAndAsATree() {
        val l = listOf(t(1, dir = "Music/b"), t(2, dir = "Music/a/deep"), t(3, dir = "Music"))
        assertEquals(listOf("b", "deep", "Music"), folderGroups(l).map { it.name })
        val tree = folderTree(l)
        assertEquals(listOf("Music"), tree.getValue("").folders)
        assertEquals(listOf("Music/a", "Music/b"), tree.getValue("Music").folders)
        assertEquals(3, tree.getValue("Music").count)
        assertEquals(1, tree.getValue("Music/a").count)
        assertEquals(listOf(3L), ids(tree.getValue("Music").songs))
    }

    @Test
    fun theMadeLists() {
        val l = listOf(t(1, plays = 1, playedAt = 50), t(2, durationSec = 600.0), t(3, plays = 4, playedAt = 10))
        assertEquals(listOf(3L, 1), ids(mostPlayed(l)))
        assertEquals(listOf(1L, 3), ids(recentlyPlayed(l)))
        assertEquals(listOf(3L, 2, 1), ids(recentlyAdded(l)))
        assertEquals(listOf(2L), ids(longSongs(l)))
    }

    @Test
    fun rowsSortByTheirSongAndKeepWhatElseTheyCarry() {
        val rows = listOf(0 to t(1, "b"), 1 to t(2, "a"), 2 to t(3, "b"))
        assertEquals(listOf(1, 0, 2), sortBySong(rows, { it.second }, SongSort.TITLE).map { it.first })
        assertEquals(listOf(0, 2, 1), sortBySong(rows, { it.second }, SongSort.TITLE, true).map { it.first })
    }

    @Test
    fun albumsArtistsAndSearch() {
        val l = listOf(
            t(2, "Two", artist = "Bee", album = "Late", year = 2001), t(1, "One", artist = "Bee", album = "Late", hasArt = true),
            t(3, "Three", artist = "Bee", album = "Early", year = 1990), t(4, "Four", artist = "Ant", album = "Late"),
        )
        val v = LibraryViews(l, listOf(Playlist(1, LIKED, listOf(1, 2))))
        assertEquals(listOf("Ant" to "Late", "Bee" to "Early", "Bee" to "Late"), v.albums.map { it.artist to it.title })
        assertEquals(listOf(1L, 2), ids(v.albums[2].songs))
        assertEquals(1L, v.albums[2].artSong?.id)
        assertEquals(listOf("Ant" to 1, "Bee" to 3), v.artists.map { it.name to it.songCount })
        assertEquals(listOf(4L, 3, 1, 2), ids(songsInAlbumOrder(v.albums)))
        assertEquals(listOf(2L, 1), ids(v.search("late BEE").songs))
        assertEquals(listOf("Bee"), v.search("bee").artists.map { it.name })
        assertEquals(1, v.search("liked").playlists.size)
        assertEquals(true, v.allLiked(listOf(1, 2)))
        assertEquals(false, v.allLiked(listOf(1, 3)))
    }
}
