package app.dreepy.player.library

import android.icu.text.CollationKey
import android.icu.text.Collator
import android.icu.text.RuleBasedCollator
import java.text.Normalizer
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

// How a library is grouped, sorted and searched (shared/library.ts, web/player/library.svelte.ts, search.ts). Pure.

private val collator: ThreadLocal<Collator> = ThreadLocal.withInitial {
    Collator.getInstance().apply {
        strength = Collator.PRIMARY // case and accents do not count
        (this as? RuleBasedCollator)?.numericCollation = true // "a2" before "a10"
    }
}

/**
 * A name's collation key: comparing keys is far cheaper than comparing names through the collator, and a library's names
 * are compared again on every sort.
 */
private val keys = ConcurrentHashMap<String, CollationKey>()
private const val MOST_KEYS = 200_000

private fun keyOf(name: String): CollationKey = keys[name] ?: collator.get()!!.getCollationKey(name).also {
    if (keys.size >= MOST_KEYS) keys.clear()
    keys[name] = it
}

/** Names as people order them. */
fun byName(a: String, b: String): Int = if (a == b) 0 else keyOf(a).compareTo(keyOf(b))

/** Works out the keys ahead, away from the main thread. */
fun warmNames(songs: List<Song>) {
    for (s in songs) {
        keyOf(s.title)
        keyOf(s.artist)
        keyOf(s.albumArtist)
        keyOf(s.album)
    }
}

const val LONG_SEC = 600
const val RECENT = 200

enum class SongSort(val label: String) {
    TITLE("Title"), ARTIST("Artist"), ALBUM("Album"), ALBUM_ARTIST("Album artist"), YEAR("Year"), ADDED("Date added"),
    LENGTH("Length"), PLAYS("Play count"), PLAYED("Last played"), FOLDER("File"),
}

private val names = Comparator<String> { a, b -> byName(a, b) }
private val discTrackTitle: Comparator<Song> =
    compareBy<Song> { it.discNo ?: 0 }.thenBy { it.trackNo ?: 0 }.thenBy(names) { it.title }
private val albumOrder: Comparator<Song> = compareBy<Song, String>(names) { it.album }.then(discTrackTitle)

private fun comparator(by: SongSort): Comparator<Song> = when (by) {
    SongSort.TITLE -> compareBy(names) { it.title }
    SongSort.ARTIST -> compareBy<Song, String>(names) { it.artist }.then(albumOrder)
    SongSort.ALBUM -> albumOrder
    SongSort.ALBUM_ARTIST -> compareBy<Song, String>(names) { it.albumArtist }.thenBy { it.year ?: 0 }.then(albumOrder)
    SongSort.YEAR -> compareBy<Song> { it.year ?: 0 }.then(albumOrder)
    SongSort.ADDED -> compareBy { it.addedAt }
    SongSort.LENGTH -> compareBy { it.durationSec }
    SongSort.PLAYS -> compareBy { it.plays }
    SongSort.PLAYED -> compareBy { it.playedAt ?: 0L }
    SongSort.FOLDER -> compareBy<Song, String>(names) { it.dir }.then(discTrackTitle)
}

/** A new list; equal ones keep the order they came in, in either direction. */
fun sortSongs(songs: List<Song>, by: SongSort, desc: Boolean = false): List<Song> = sortBySong(songs, { it }, by, desc)

/** The same for rows that carry a song (a playlist's, with their place in it). */
fun <T> sortBySong(rows: List<T>, song: (T) -> Song, by: SongSort, desc: Boolean = false): List<T> {
    val c = comparator(by)
    return rows.sortedWith { a, b -> if (desc) c.compare(song(b), song(a)) else c.compare(song(a), song(b)) }
}

/** The text a name sort goes by (what the alphabet slider runs through); null: the sort is not by a name. */
fun sortName(by: SongSort): ((Song) -> String)? = when (by) {
    SongSort.TITLE -> { s -> s.title }
    SongSort.ARTIST -> { s -> s.artist }
    SongSort.ALBUM -> { s -> s.album }
    SongSort.ALBUM_ARTIST -> { s -> s.albumArtist }
    else -> null
}

/** A name's letter on the slider: accents dropped; digits and signs are "#". */
fun letterOf(name: String): String {
    val n = Normalizer.normalize(name.trim(), Normalizer.Form.NFD)
    if (n.isEmpty()) return "#"
    val c = n.codePointAt(0)
    return if (Character.isLetter(c)) String(Character.toChars(c)).uppercase(Locale.getDefault()) else "#"
}

data class Letter(val letter: String, val at: Int)

/** Where each letter starts in a list sorted by `names`, in the list's own order. */
fun letterIndex(names: List<String>): List<Letter> {
    val seen = HashSet<String>()
    return names.mapIndexedNotNull { at, n -> letterOf(n).let { if (seen.add(it)) Letter(it, at) else null } }
}

data class SongGroup(val key: String, val name: String, val songs: List<Song>)

/** Songs gathered by what `key` says of them, groups by name; a null or empty key is left out. Songs keep their order. */
fun groupSongs(songs: List<Song>, key: (Song) -> String?, name: (String) -> String = { it }): List<SongGroup> {
    val m = LinkedHashMap<String, MutableList<Song>>()
    for (s in songs) {
        val k = key(s)
        if (k.isNullOrEmpty()) continue
        m.getOrPut(k) { ArrayList() }.add(s)
    }
    return m.map { (k, v) -> SongGroup(k, name(k), v) }.sortedWith { a, b -> byName(a.name, b.name) }
}

private fun leaf(path: String) = path.substring(path.lastIndexOf('/') + 1)

/** The folders that hold songs themselves, by their own name. */
fun folderGroups(songs: List<Song>): List<SongGroup> = groupSongs(songs, { it.dir }, ::leaf)

/** `count`: songs in it and below. */
data class FolderNode(val path: String, val name: String, val folders: List<String>, val songs: List<Song>, val count: Int)

/** Every folder that leads to a song, by path; "" is the root. */
fun folderTree(songs: List<Song>): Map<String, FolderNode> {
    class Build(val path: String) {
        val folders = ArrayList<String>()
        val songs = ArrayList<Song>()
        var count = 0
    }
    val tree = LinkedHashMap<String, Build>()
    fun parent(path: String) = path.substring(0, maxOf(0, path.lastIndexOf('/')))
    fun make(path: String): Build {
        tree[path]?.let { return it }
        val f = Build(path)
        tree[path] = f
        if (path.isNotEmpty()) make(parent(path)).folders.add(path)
        return f
    }
    make("")
    for (s in songs) {
        var path = s.dir
        make(path).songs.add(s)
        while (true) {
            tree.getValue(path).count++
            if (path.isEmpty()) break
            path = parent(path)
        }
    }
    return tree.mapValues { (_, f) ->
        FolderNode(f.path, leaf(f.path), f.folders.sortedWith { a, b -> byName(leaf(a), leaf(b)) }, f.songs, f.count)
    }
}

fun mostPlayed(songs: List<Song>) = sortSongs(songs.filter { it.plays > 0 }, SongSort.PLAYS, true).take(RECENT)
fun recentlyPlayed(songs: List<Song>) = sortSongs(songs.filter { it.playedAt != null }, SongSort.PLAYED, true).take(RECENT)
fun recentlyAdded(songs: List<Song>) = sortSongs(songs, SongSort.ADDED, true).take(RECENT)
fun longSongs(songs: List<Song>) = songs.filter { it.durationSec >= LONG_SEC }

// ---------- albums and artists ----------
data class Album(val key: String, val title: String, val artist: String, val year: Int?, val songs: List<Song>, val artSong: Song?, val seconds: Double)

data class Artist(val name: String, val albums: List<Album>, val songCount: Int, val artSong: Song?)

private fun albumArtistOf(s: Song) = s.albumArtist.ifEmpty { s.artist }.ifEmpty { "Unknown artist" }
private fun albumTitleOf(s: Song) = s.album.ifEmpty { "Unknown album" }

fun albumKeyOf(s: Song): String = "${albumArtistOf(s)}\u0000${albumTitleOf(s)}"

/** Order within an album. */
val trackOrder: Comparator<Song> = discTrackTitle

fun albumsOf(songs: List<Song>): List<Album> =
    songs.groupByTo(LinkedHashMap()) { albumKeyOf(it) }.map { (key, list) ->
        Album(
            key, albumTitleOf(list[0]), albumArtistOf(list[0]), list.firstNotNullOfOrNull { it.year },
            list.sortedWith(trackOrder), list.firstOrNull { it.hasArt }, list.sumOf { it.durationSec },
        )
    }.sortedWith(compareBy<Album, String>(names) { it.artist }.thenBy { it.year ?: 0 }.thenBy(names) { it.title })

fun artistsOf(albums: List<Album>): List<Artist> =
    albums.groupByTo(LinkedHashMap()) { it.artist }.map { (name, list) ->
        Artist(name, list, list.sumOf { it.songs.size }, list.firstNotNullOfOrNull { it.artSong })
    }.sortedWith { a, b -> byName(a.name, b.name) }

/** All songs, album by album in the albums' order. */
fun songsInAlbumOrder(albums: List<Album>): List<Song> = albums.flatMap { it.songs }

/** The albums, artists and search text of one list of songs, each built when first asked for. */
class LibraryViews(val songs: List<Song>, val playlists: List<Playlist> = emptyList()) {
    val albums: List<Album> by lazy { albumsOf(songs) }
    val albumByKey: Map<String, Album> by lazy { albums.associateBy { it.key } }
    val artists: List<Artist> by lazy { artistsOf(albums) }
    val artistByName: Map<String, Artist> by lazy { artists.associateBy { it.name } }
    val songById: Map<Long, Song> by lazy { songs.associateBy { it.id } }
    val likedPlaylist: Playlist? get() = playlists.firstOrNull { it.name == LIKED }
    val liked: Set<Long> by lazy { likedPlaylist?.songIds?.toSet() ?: emptySet() }
    private val haystack: List<String> by lazy { songs.map { "${it.title}\n${it.artist}\n${it.album}".lowercase() } }

    /** The artist page a song leads to. */
    fun artistNameOf(s: Song): String = if (s.artist in artistByName) s.artist else albumByKey[albumKeyOf(s)]?.artist ?: s.artist

    fun allLiked(ids: List<Long>) = ids.isNotEmpty() && ids.all { it in liked }

    /** Up to `max` of each kind that has every term. No terms: everything matches, so ask only with some. */
    fun search(query: String, max: Int = 30): SearchResults {
        val terms = searchTerms(query)
        fun <T> take(list: List<T>, text: (Int, T) -> String): List<T> {
            val out = ArrayList<T>()
            var i = 0
            while (i < list.size && out.size < max) {
                val s = text(i, list[i])
                if (terms.all { it in s }) out.add(list[i])
                i++
            }
            return out
        }
        return SearchResults(
            take(artists) { _, a -> a.name.lowercase() },
            take(albums) { _, a -> "${a.title} ${a.artist}".lowercase() },
            take(songs) { i, _ -> haystack[i] },
            take(playlists) { _, p -> p.name.lowercase() },
        )
    }
}

data class SearchResults(val artists: List<Artist>, val albums: List<Album>, val songs: List<Song>, val playlists: List<Playlist>)

private val spaces = Regex("\\s+")
fun searchTerms(query: String): List<String> = query.lowercase().split(spaces).filter { it.isNotEmpty() }
