package app.dreepy.player.ui.common

import android.util.Log
import app.dreepy.player.library.Album
import app.dreepy.player.library.Artist
import app.dreepy.player.library.Library
import app.dreepy.player.library.LibraryViews
import app.dreepy.player.library.Playlist
import app.dreepy.player.library.Song
import app.dreepy.player.library.albumKeyOf
import app.dreepy.player.playback.Player
import app.dreepy.player.playback.Repeat
import kotlin.random.Random
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** What the menus and buttons do (web/player/actions.ts). Starts playback only when the user picks a Play or Shuffle. */
class Actions(
    val nav: Nav,
    val library: Library,
    val player: Player,
    private val scope: CoroutineScope,
    /** The library as it is now. */
    val views: () -> LibraryViews,
    /** "Compare while tuning": adds to the sound settings' list; null where there is none. */
    private val compare: ((List<Song>) -> Unit)? = null,
) {
    private fun keep(what: String, run: suspend () -> Unit) {
        scope.launch {
            try {
                run()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w("Dreepy", what, e)
                nav.message = "$what: ${e.message ?: "try again"}"
            }
        }
    }

    fun play(songs: List<Song>, at: Int = 0) {
        if (songs.isNotEmpty()) player.play(songs, at)
    }

    fun shuffle(songs: List<Song>) {
        if (songs.isEmpty()) return
        player.setShuffle(true)
        player.play(songs, Random.nextInt(songs.size))
    }

    /** A song from the history: after the one that plays, and now. */
    fun replay(song: Song) {
        val s = player.state.value
        if (s.current == null) {
            player.play(listOf(song))
            return
        }
        player.playNext(listOf(song))
        player.jumpTo(s.index + 1)
    }

    fun cycleRepeat() {
        player.setRepeat(
            when (player.state.value.repeat) {
                Repeat.OFF -> Repeat.ALL
                Repeat.ALL -> Repeat.ONE
                Repeat.ONE -> Repeat.OFF
            },
        )
    }

    // ---------- playlists ----------
    fun createPlaylist(name: String, add: List<Long>) = keep("Could not make the playlist") {
        val p = library.createPlaylist(name)
        if (add.isNotEmpty()) library.setPlaylistSongs(p.id, add) else nav.go(Page.Playlist(p.id))
    }

    fun renamePlaylist(id: Long, name: String) = keep("Could not rename") { library.renamePlaylist(id, name) }

    fun deletePlaylist(id: Long) = keep("Could not delete") {
        library.deletePlaylist(id)
        nav.forget { it == Page.Playlist(id) }
        nav.editing = false
    }

    private fun songsOfPlaylist(id: Long) = library.playlists.value.firstOrNull { it.id == id }?.songIds

    fun addToPlaylist(id: Long, ids: List<Long>) {
        val have = songsOfPlaylist(id) ?: return
        keep("Could not add") { library.setPlaylistSongs(id, have + ids) }
    }

    /** Moves the song at `from` to `to`, both positions in the playlist. */
    fun moveInPlaylist(p: Playlist, from: Int, to: Int) {
        if (from == to || from !in p.songIds.indices || to !in p.songIds.indices) return
        val ids = p.songIds.toMutableList()
        ids.add(to, ids.removeAt(from))
        keep("Could not move") { library.setPlaylistSongs(p.id, ids) }
    }

    fun removeFromPlaylist(p: Playlist, at: Int) = keep("Could not remove") {
        val gone = p.songIds.getOrNull(at) ?: return@keep
        library.setPlaylistSongs(p.id, p.songIds.filterIndexed { i, _ -> i != at })
        nav.undo = Undo("Removed from ${p.name}") {
            val now = songsOfPlaylist(p.id)?.toMutableList() ?: return@Undo
            now.add(at.coerceAtMost(now.size), gone)
            keep("Could not undo") { library.setPlaylistSongs(p.id, now) }
        }
    }

    /** Takes a song out of the queue; Undo puts it back where it was. */
    private fun removeFromQueue(song: Song, index: Int) {
        player.removeAt(index)
        nav.undo = Undo("Removed from the queue") {
            player.addToQueue(listOf(song))
            val end = player.state.value.queue.lastIndex
            if (index < end) player.move(end, index)
        }
    }

    fun toggleLike(ids: List<Long>) = keep("Could not like") { library.toggleLiked(ids) }
    fun allLiked(ids: List<Long>) = views().allLiked(ids)

    // ---------- going ----------
    fun goArtist(song: Song) = nav.go(Page.Artist(views().artistNameOf(song)))
    fun goAlbum(song: Song) = nav.go(Page.Album(albumKeyOf(song)))

    // ---------- menus ----------
    private fun headOf(song: Song) = MenuHead(song.title, song.artist, song)

    private fun playItems(songs: List<Song>) = listOf(
        MenuItem("Play", Ic.PlayerPlay) { play(songs) },
        MenuItem("Play next", Ic.PlayNext) { player.playNext(songs); nav.queued() },
    )

    private fun addItem(songs: List<Song>) = MenuItem("Add to playlist", Ic.PlaylistAdd) { nav.addTo = songs.map { it.id } }
    private fun queueItem(songs: List<Song>) = MenuItem("Add to queue", Ic.Queue) { player.addToQueue(songs); nav.queued() }
    private fun shuffleItem(songs: List<Song>) = MenuItem("Shuffle", Ic.ArrowsShuffle) { shuffle(songs) }

    private fun likeItem(songs: List<Song>): MenuItem {
        val on = allLiked(songs.map { it.id })
        return MenuItem(if (on) "Unlike" else "Like", if (on) Ic.StarFilled else Ic.Star) { toggleLike(songs.map { it.id }) }
    }

    private fun goItems(song: Song) = listOf(
        MenuItem("Go to artist", Ic.Users) { goArtist(song) },
        MenuItem("Go to album", Ic.Disc) { goAlbum(song) },
    )

    fun songMenu(song: Song, list: List<Song>? = null, index: Int = -1, playlist: Playlist? = null, at: Int = -1): Menu = menuOf(headOf(song), buildList {
        addAll(playItems(listOf(song)))
        if (list != null && index >= 0) add(MenuItem("Play from here", Ic.PlayFrom) { play(list, index) })
        add(queueItem(listOf(song)))
        compare?.let { add(MenuItem("Compare while tuning", Ic.Adjustments) { it(listOf(song)) }) }
        add(null)
        addAll(goItems(song))
        add(null)
        add(likeItem(listOf(song)))
        add(addItem(listOf(song)))
        if (playlist != null && at >= 0) {
            add(null)
            add(MenuItem("Remove from playlist", Ic.PlaylistX) { removeFromPlaylist(playlist, at) })
        }
    })

    fun albumMenu(a: Album): Menu = menuOf(MenuHead(a.title, a.artist, a.artSong), buildList {
        addAll(playItems(a.songs))
        add(shuffleItem(a.songs))
        add(queueItem(a.songs))
        add(null)
        add(MenuItem("Go to artist", Ic.Users) { nav.go(Page.Artist(a.artist)) })
        add(null)
        add(addItem(a.songs))
    })

    fun artistMenu(a: Artist): Menu {
        val songs = a.albums.flatMap { it.songs }
        return menuOf(MenuHead(a.name, plural(a.songCount, "song"), a.artSong, round = true), playItems(songs) + listOf(shuffleItem(songs), queueItem(songs), null, addItem(songs)))
    }

    /** A folder, genre or year: its songs, as a playlist would offer them. */
    fun groupMenu(name: String, songs: List<Song>): Menu =
        menuOf(MenuHead(name, plural(songs.size, "song"), songs.firstOrNull { it.hasArt }), playItems(songs) + listOf(shuffleItem(songs), queueItem(songs), null, addItem(songs)))

    fun playlistMenu(p: Playlist, songs: List<Song>): Menu {
        val base = menuOf(
            MenuHead(p.name, plural(songs.size, "song"), songs.firstOrNull { it.hasArt }, Ic.Playlist),
            playItems(songs) + listOf(shuffleItem(songs), queueItem(songs)),
        )
        if (p.id == views().likedPlaylist?.id) return base
        return base + listOf(
            null,
            MenuItem("Rename", Ic.Pencil) { nav.nameBox = NameBox(p.id, p.name) },
            MenuItem("Delete playlist", Ic.Trash, confirm = "Tap again to delete") { deletePlaylist(p.id) },
        )
    }

    fun queueMenu(song: Song, index: Int): Menu = menuOf(headOf(song), goItems(song) + listOf(
        null, likeItem(listOf(song)), addItem(listOf(song)), null,
        MenuItem("Remove from queue", Ic.X) { removeFromQueue(song, index) },
    ))

    fun repeatMenu(): Menu = menuOf(MenuHead("Repeat"), listOf(Repeat.OFF to "Off", Repeat.ALL to "All songs", Repeat.ONE to "This song").map { (id, label) ->
        MenuItem(label, checked = player.state.value.repeat == id) { player.setRepeat(id) }
    })

    /** A menu with "Select" added: the way into selecting more than one. */
    fun selectable(items: Menu, key: String, songs: () -> List<Song>): Menu =
        items + listOf(null, MenuItem("Select", Ic.Check) { nav.toggleSelected(key, songs) })
}
