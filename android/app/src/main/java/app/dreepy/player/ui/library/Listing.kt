package app.dreepy.player.ui.library

import app.dreepy.player.library.Album
import app.dreepy.player.library.Artist
import app.dreepy.player.library.LIKED
import app.dreepy.player.library.LibraryViews
import app.dreepy.player.library.Playlist
import app.dreepy.player.library.Song
import app.dreepy.player.library.SongGroup
import app.dreepy.player.library.SongSort
import app.dreepy.player.library.byName
import app.dreepy.player.library.folderGroups
import app.dreepy.player.library.folderTree
import app.dreepy.player.library.groupSongs
import app.dreepy.player.library.longSongs
import app.dreepy.player.library.mostPlayed
import app.dreepy.player.library.recentlyAdded
import app.dreepy.player.library.recentlyPlayed
import app.dreepy.player.library.sortBySong
import app.dreepy.player.library.sortName
import app.dreepy.player.library.sortSongs
import app.dreepy.player.library.songsInAlbumOrder
import app.dreepy.player.ui.common.Actions
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Menu
import app.dreepy.player.ui.common.NameBox
import app.dreepy.player.ui.common.Nav
import app.dreepy.player.ui.common.Page
import app.dreepy.player.ui.common.fmtTime
import app.dreepy.player.ui.common.plural

// What each list of the library holds: its rows, how they can be sorted, and what a row is (web/android/shell/views.svelte.ts).

/** What one item of a list shows and does, whatever the density. */
class Cell(
    val title: String,
    val sub: String = "",
    /** The song whose cover is shown. */
    val art: Song? = null,
    val icon: Ic? = null,
    /** In the cover's place (an album's track number). */
    val number: Int? = null,
    val round: Boolean = false,
    /** Set for a song's row: it lights while this song plays. */
    val songId: Long? = null,
    val spatial: Boolean = false,
    /** Its songs: what selecting it adds. Without, it cannot be selected. */
    val songs: (() -> List<Song>)? = null,
    val menu: (() -> Menu)? = null,
    val pick: () -> Unit,
)

class SortOption(val id: String, val label: String)

class Listing(
    /** Remembers the density, sort and scroll. */
    val view: String,
    val title: String,
    val size: Int,
    /** Unique in the list, and saveable. */
    val key: (Int) -> Any,
    val cell: (Int) -> Cell,
    /** All its songs, in the order shown. */
    val songs: () -> List<Song>,
    val sorts: List<SortOption> = emptyList(),
    val by: String = "",
    val desc: Boolean = false,
    /** The name the list is sorted by: the letters. */
    val name: ((Int) -> String)? = null,
    /** What the fast scroll handle says at a row. */
    val label: (Int) -> String = { "" },
    /** The density until one is chosen. */
    val level: Int = 2,
    val empty: String = "",
)

val SongSort.id get() = name.lowercase()
private fun songSort(id: String) = SongSort.entries.firstOrNull { it.id == id }
private val SONG_SORTS = SongSort.entries.map { SortOption(it.id, it.label) }

/** A sortable column of a list of albums, artists or groups (web/player/columns.ts). */
private class Col<T>(val id: String, val label: String, val text: (T) -> String, val by: (T) -> Any)

private fun <T> sortRows(rows: List<T>, col: Col<T>?, desc: Boolean): List<T> {
    if (col == null) return rows
    val c = Comparator<T> { a, b ->
        val x = col.by(a)
        val y = col.by(b)
        if (x is Number && y is Number) x.toDouble().compareTo(y.toDouble()) else byName(x.toString(), y.toString())
    }
    return rows.sortedWith(if (desc) c.reversed() else c)
}

class Listings(private val nav: Nav, private val act: Actions, private val data: LibraryViews) {
    private fun sortOf(view: String, by: String, desc: Boolean = false) = nav.sorts[view] ?: app.dreepy.player.ui.common.SortChoice(by, desc)

    fun songCell(song: Song, list: List<Song>, i: Int, sub: String = song.artist) = Cell(
        title = song.title, sub = sub, art = song, songId = song.id, spatial = song.spatial, songs = { listOf(song) },
        pick = { act.play(list, i) },
        menu = { act.selectable(act.songMenu(song, list, i), song.id.toString()) { listOf(song) } },
    )

    fun songListing(view: String, title: String, all: List<Song>, by: SongSort, desc: Boolean, empty: String): Listing {
        val s = sortOf(view, by.id, desc)
        val key = songSort(s.by) ?: by
        val items = sortSongs(all, key, s.desc)
        val name = sortName(key)
        return Listing(
            view, title, items.size, { items[it].id },
            { i ->
                val t = items[i]
                val sub = when (key) {
                    SongSort.PLAYS -> "${plural(t.plays, "play")} • ${t.artist}"
                    SongSort.LENGTH -> "${fmtTime(t.durationSec)} • ${t.artist}"
                    else -> t.artist
                }
                songCell(t, items, i, sub)
            },
            { items }, SONG_SORTS, key.id, s.desc, name?.let { n -> { i: Int -> n(items[i]) } },
            { i ->
                val t = items.getOrNull(i)
                when {
                    t == null -> ""
                    key == SongSort.YEAR -> t.year?.toString() ?: ""
                    key == SongSort.LENGTH -> fmtTime(t.durationSec)
                    key == SongSort.PLAYS -> t.plays.toString()
                    else -> ""
                }
            },
            empty = empty,
        )
    }

    /**
     * Songs that come in an order of their own (an album's, a playlist's, a search's relevance), which `own` names: the
     * default, beside the usual sorts. `key`: what tells rows apart. `cell`: what differs from a song's row anywhere.
     */
    fun <T> ownListing(
        view: String, title: String, own: String, all: List<T>, song: (T) -> Song, key: (T) -> Any,
        empty: String = "", cell: ((T, List<Song>, Int) -> Cell)? = null,
    ): Listing {
        val s = sortOf(view, "own")
        val sort = songSort(s.by)
        val items = if (sort == null) (if (s.desc) all.asReversed() else all) else sortBySong(all, song, sort, s.desc)
        val list = items.map(song)
        val name = sort?.let(::sortName)
        return Listing(
            view, title, items.size, { key(items[it]) },
            { i -> cell?.invoke(items[i], list, i) ?: songCell(list[i], list, i) },
            { list }, listOf(SortOption("own", own)) + SONG_SORTS.filter { it.id != "folder" }, s.by, s.desc,
            name?.let { n -> { i: Int -> n(list[i]) } },
            { i -> if (sort == SongSort.YEAR) list.getOrNull(i)?.year?.toString() ?: "" else "" },
            empty = empty,
        )
    }

    private fun <T> rows(
        view: String, title: String, all: List<T>, cols: List<Col<T>>, by: String, key: (T) -> Any, songs: (T) -> List<Song>,
        named: Set<String>, cell: (T) -> Cell, level: Int = 2, empty: String = "",
    ): Listing {
        val s = sortOf(view, by)
        val col = cols.firstOrNull { it.id == s.by }
        val items = sortRows(all, col, s.desc)
        return Listing(
            view, title, items.size, { key(items[it]) }, { cell(items[it]) }, { items.flatMap(songs) },
            cols.map { SortOption(it.id, it.label) }, s.by, s.desc,
            if (col != null && col.id in named) ({ i: Int -> col.text(items[i]) }) else null,
            { i -> items.getOrNull(i)?.let { col?.text?.invoke(it) } ?: "" },
            level, empty,
        )
    }

    /** As `rows`, with the order they came in as a sort of its own. */
    private fun <T> inOwnOrder(
        view: String, title: String, own: String, all: List<T>, cols: List<Col<T>>, key: (T) -> Any, songs: (T) -> List<Song>,
        named: Set<String>, cell: (T) -> Cell,
    ): Listing {
        val at = all.withIndex().associate { it.value to it.index }
        return rows(view, title, all, listOf(Col<T>("own", own, { "" }, { at.getValue(it) })) + cols, "own", key, songs, named, cell)
    }

    private fun groupListing(view: String, title: String, groups: List<SongGroup>, icon: Ic?, empty: String) = rows(
        view, title, groups,
        listOf(Col("name", "Name", { it.name }, { it.name }), Col("tracks", "Songs", { it.songs.size.toString() }, { it.songs.size })),
        "name", { it.key }, { it.songs }, setOf("name"),
        { g ->
            Cell(
                title = g.name, sub = plural(g.songs.size, "song"), icon = icon,
                art = if (icon != null) null else g.songs.firstOrNull { it.hasArt }, round = view == "artists",
                songs = { g.songs }, pick = { nav.openInside(g.key) },
                menu = { act.selectable(act.groupMenu(g.name, g.songs), g.key) { g.songs } },
            )
        },
        empty = empty,
    )

    private val albumCols = listOf<Col<Album>>(
        Col("title", "Title", { it.title }, { it.title }),
        Col("artist", "Artist", { it.artist }, { it.artist }),
        Col("date", "Date", { it.year?.toString() ?: "" }, { it.year ?: 0 }),
        Col("count", "Songs", { it.songs.size.toString() }, { it.songs.size }),
        Col("length", "Length", { fmtTime(it.seconds) }, { it.seconds }),
    )
    private val artistCols = listOf<Col<Artist>>(
        Col("name", "Name", { it.name }, { it.name }),
        Col("albums", "Albums", { it.albums.size.toString() }, { it.albums.size }),
        Col("tracks", "Songs", { it.songCount.toString() }, { it.songCount }),
    )

    private fun albumCell(a: Album) = Cell(
        title = a.title, sub = a.artist, art = a.artSong, songs = { a.songs }, pick = { nav.go(Page.Album(a.key)) },
        menu = { act.selectable(act.albumMenu(a), a.key) { a.songs } },
    )

    private fun artistSongs(a: Artist) = a.albums.flatMap { it.songs }
    private fun artistCell(a: Artist) = Cell(
        title = a.name, sub = "${plural(a.albums.size, "album")} • ${plural(a.songCount, "song")}", art = a.artSong, round = true,
        songs = { artistSongs(a) }, pick = { nav.go(Page.Artist(a.name)) },
        menu = { act.selectable(act.artistMenu(a), a.name) { artistSongs(a) } },
    )

    fun albumListing(view: String, title: String, albums: List<Album>, level: Int, empty: String = "") =
        rows(view, title, albums, albumCols, "artist", { it.key }, { it.songs }, setOf("title", "artist"), ::albumCell, level, empty)

    fun artistListing(view: String, title: String, artists: List<Artist>, empty: String = "") =
        rows(view, title, artists, artistCols, "name", { it.name }, ::artistSongs, setOf("name"), ::artistCell, empty = empty)

    /** An artist's albums, as they come on the artist's page. */
    fun artistAlbums(view: String, albums: List<Album>, own: String) = inOwnOrder(
        view, "Albums", own, albums, albumCols.filter { it.id != "artist" }, { it.key }, { it.songs }, setOf("title"), ::albumCell,
    )

    // the groups of an unfiltered search, sorted one by one; by relevance until asked
    fun foundArtists(artists: List<Artist>) =
        inOwnOrder("search:all:artists", "Artists", "Relevance", artists, artistCols, { it.name }, ::artistSongs, setOf("name"), ::artistCell)

    fun foundAlbums(albums: List<Album>) = inOwnOrder(
        "search:all:albums", "Albums", "Relevance", albums, albumCols, { it.key }, { it.songs }, setOf("title", "artist"), ::albumCell,
    )

    fun songsOf(p: Playlist): List<Song> = p.songIds.mapNotNull { data.songById[it] }

    /** A playlist wears the first cover in it. */
    private fun cover(p: Playlist?): Song? = p?.songIds?.firstNotNullOfOrNull { id -> data.songById[id]?.takeIf { it.hasArt } }

    private class PlaylistRow(val p: Playlist?, val name: String, val n: Int)

    /** `only`: these, for the search (which cannot make one). */
    fun playlistListing(view: String = "playlists", only: List<Playlist>? = null, own: Boolean = false): Listing {
        val liked = data.likedPlaylist
        fun one(p: Playlist) = PlaylistRow(p, p.name, p.songIds.size)
        val all = only?.map(::one)
            ?: (listOf(PlaylistRow(liked, LIKED, data.liked.size)) + data.playlists.filter { it.id != liked?.id }.map(::one))
        val cols = listOf<Col<PlaylistRow>>(
            Col("made", "Date created", { "" }, { if (it.name == LIKED) -1L else it.p!!.id }),
            Col("name", "Name", { it.name }, { it.name }),
            Col("tracks", "Songs", { it.n.toString() }, { it.n }),
        )
        val key = { x: PlaylistRow -> ("p${x.p?.id ?: "liked"}") as Any }
        val songs = { x: PlaylistRow -> x.p?.let(::songsOf) ?: emptyList() }
        val cell = { x: PlaylistRow ->
            val isLiked = x.name == LIKED
            val p = x.p
            Cell(
                title = x.name, icon = if (isLiked) Ic.Star else if (cover(p) == null) Ic.Playlist else null, art = if (isLiked) null else cover(p),
                sub = if (isLiked || p == null) plural(x.n, "song") else "${plural(x.n, "song")} • ${fmtTime(songsOf(p).sumOf { it.durationSec })}",
                songs = p?.let { { songsOf(it) } },
                pick = { nav.go(if (isLiked) Page.Liked else Page.Playlist(p!!.id)) },
                menu = p?.let { { act.selectable(act.playlistMenu(it, songsOf(it)), it.id.toString()) { songsOf(it) } } },
            )
        }
        val out = if (own) inOwnOrder(view, "Playlists", "Relevance", all, cols.drop(1), key, songs, setOf("name"), cell)
        else rows(view, "Playlists", all, cols, "made", key, songs, setOf("name"), cell)
        if (only != null) return out
        val new = Cell(title = "New playlist", icon = Ic.Plus, pick = { nav.nameBox = NameBox(null) })
        return Listing(
            out.view, out.title, out.size + 1, { if (it == out.size) "new" else out.key(it) },
            { if (it == out.size) new else out.cell(it) }, out.songs, out.sorts, out.by, out.desc, null,
            { if (it < out.size) out.label(it) else "" },
        )
    }

    /** The list that shows: `list`, and the groups opened inside it. */
    fun listing(list: ListId, inside: List<String>): Listing {
        val title = list.label
        val songs = data.songs
        val empty = EMPTY[list] ?: "No songs."
        return when (list) {
            ListId.TRACKS -> songListing("tracks", title, songsInAlbumOrder(data.albums), SongSort.ALBUM_ARTIST, false, empty)
            ListId.MOST -> songListing("most", title, mostPlayed(songs), SongSort.PLAYS, true, empty)
            ListId.RECENT -> songListing("recent", title, recentlyPlayed(songs), SongSort.PLAYED, true, empty)
            ListId.ADDED -> songListing("added", title, recentlyAdded(songs), SongSort.ADDED, true, empty)
            ListId.LONG -> songListing("long", title, longSongs(songs), SongSort.TITLE, false, empty)
            ListId.PLAYLISTS -> playlistListing()
            ListId.ALBUMS -> albumListing("albums", title, data.albums, 1, empty)
            ListId.ALBUM_ARTISTS -> artistListing("albumArtists", title, data.artists, empty)
            ListId.TREE -> treeListing(title, inside, empty)
            ListId.FOLDERS, ListId.ARTISTS, ListId.GENRES, ListId.YEARS, ListId.COMPOSERS -> grouped(list, inside, empty)
            ListId.LIKED, ListId.QUEUE -> error("not a list")
        }
    }

    private fun grouped(list: ListId, inside: List<String>, empty: String): Listing {
        val songs = data.songs
        val view = list.name.lowercase()
        val groups = when (list) {
            ListId.FOLDERS -> folderGroups(songs)
            ListId.ARTISTS -> groupSongs(songs, { it.artist })
            ListId.GENRES -> groupSongs(songs, { it.genre })
            ListId.YEARS -> groupSongs(songs, { it.year?.takeIf { y -> y > 0 }?.toString() })
            else -> groupSongs(songs, { it.composer })
        }
        val key = inside.lastOrNull() ?: return groupListing(view, list.label, groups, ICONS[list], empty)
        val g = groups.firstOrNull { it.key == key }
        val by = when (list) {
            ListId.FOLDERS -> SongSort.FOLDER
            ListId.ARTISTS -> SongSort.ALBUM
            else -> SongSort.TITLE
        }
        return songListing("$view:inside", g?.name ?: list.label, g?.songs ?: emptyList(), by, false, "No songs.")
    }

    private fun treeListing(title: String, inside: List<String>, empty: String): Listing {
        val tree = folderTree(data.songs)
        // one folder alone at the top says nothing: start inside it
        var at = inside.lastOrNull() ?: ""
        if (inside.isEmpty()) while (tree.getValue(at).folders.size == 1 && tree.getValue(at).songs.isEmpty()) at = tree.getValue(at).folders[0]
        val folder = tree[at] ?: tree.getValue("")
        val s = sortOf("tree", "folder")
        val by = songSort(s.by) ?: SongSort.FOLDER
        fun under(path: String) =
            sortSongs(data.songs.filter { path.isEmpty() || it.dir == path || it.dir.startsWith("$path/") }, by, s.desc)
        val songs = sortSongs(folder.songs, by, s.desc)
        // folders stay first, by name
        val folders = if (s.desc) folder.folders.asReversed() else folder.folders
        // letters only where one alphabet runs through the list
        val name = if (folder.folders.isEmpty()) sortName(by) else null
        return Listing(
            "tree", if (inside.isEmpty()) title else folder.name, folders.size + songs.size,
            { if (it < folders.size) folders[it] else songs[it - folders.size].id },
            { i ->
                if (i < folders.size) {
                    val path = folders[i]
                    val node = tree.getValue(path)
                    Cell(
                        title = node.name, sub = plural(node.count, "song"), icon = Ic.Folder, songs = { under(path) },
                        pick = { nav.openInside(path) },
                        menu = { act.selectable(act.groupMenu(node.name, under(path)), path) { under(path) } },
                    )
                } else songCell(songs[i - folders.size], songs, i - folders.size)
            },
            { under(at) }, SONG_SORTS, by.id, s.desc, name?.let { n -> { i: Int -> n(songs[i - folders.size]) } },
            empty = empty,
        )
    }

    private companion object {
        val ICONS = mapOf(ListId.FOLDERS to Ic.Folder, ListId.GENRES to Ic.Guitar, ListId.YEARS to Ic.Calendar, ListId.COMPOSERS to Ic.Pencil)
        val EMPTY = mapOf(
            ListId.GENRES to "No genres in your songs’ tags.",
            ListId.YEARS to "No years in your songs’ tags.",
            ListId.COMPOSERS to "No composer tags. Rescan in Library settings.",
            ListId.FOLDERS to "No folders.",
            ListId.MOST to "Nothing yet. A play counts after half a song or 4\u00a0min.",
            ListId.RECENT to "Nothing yet. Songs show after half or 4\u00a0min played.",
            ListId.LONG to "No songs of 10\u00a0minutes or more.",
        )
    }
}
