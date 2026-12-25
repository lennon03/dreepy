package app.dreepy.player.wishlist

import android.content.Context
import android.util.AtomicFile
import android.util.Log
import app.dreepy.player.art.ArtistNames
import app.dreepy.player.art.Get
import app.dreepy.player.art.httpGet
import app.dreepy.player.library.Song
import java.io.File
import java.io.IOException
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.text.Normalizer
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** An album, EP or single of an artist, as the source lists it. */
data class Release(
    val id: Long,
    val artist: String,
    val title: String,
    /** "album", "ep", "single", "compile". */
    val kind: String,
    val year: Int?,
    /** For [Wishlist.cover]. */
    val coverUrl: String?,
    /** Its page at the source. */
    val pageUrl: String?,
    /** The library has an album of this name by this artist. */
    val owned: Boolean,
)

data class ReleaseTrack(
    val id: Long,
    val title: String,
    val number: Int,
    val sec: Int,
    val pageUrl: String?,
    /** The library has a song of this name by this artist. */
    val owned: Boolean,
)

/** Something wished for: a whole release, or one song of one. */
data class Wish(
    /** "release:<id>" or "track:<id>". */
    val key: String,
    val artist: String,
    val title: String,
    /** The release a wished song is on; null for a release. */
    val album: String?,
    val coverUrl: String?,
    val pageUrl: String?,
    val addedAt: Long,
    /** It has arrived in the library since. */
    val owned: Boolean = false,
)

/** The list as a paired computer works on it; `Wishlist`, or a fake in tests. */
interface RemoteWishlist {
    val isOn: Boolean
    /** As the two sides write a wish: key, artist, title, album ("" for a release), cover, page, added. */
    fun wire(): JSONArray
    /** What the computer added and removed. */
    fun merge(add: JSONArray, remove: List<String>)
}

sealed interface Discography {
    data class Found(val artist: String, val releases: List<Release>) : Discography
    /** The source has no artist of this name. */
    data object NotFound : Discography
    /** Not reachable now. */
    data object Offline : Discography
    /** The wishlist is off: nothing was asked. */
    data object Off : Discography
}

/**
 * Artists' discographies from Deezer's public catalogue, and the list of what the user wishes to buy. Off until switched on,
 * and then only asked when the screens ask. Sent out: the artist's name, then the source's own ids. No shop in the app:
 * [storeSearch] makes a web search the user can open.
 */
class Wishlist internal constructor(
    dir: File,
    private val covers: File,
    songs: StateFlow<List<Song>>,
    scope: CoroutineScope,
    private val http: Get,
    private val io: CoroutineDispatcher = Dispatchers.IO,
    private val now: () -> Long = System::currentTimeMillis,
) : RemoteWishlist {
    constructor(context: Context, songs: StateFlow<List<Song>>, scope: CoroutineScope) :
        this(context.filesDir, File(context.cacheDir, "wishcovers"), songs, scope, Get(::httpGet))

    private val file = AtomicFile(File(dir, "wishlist.json"))
    private val library = songs
    private val saved = load()
    private val on = MutableStateFlow(saved.first)
    private val list = MutableStateFlow(saved.second)
    private val one = Mutex()

    /** The setting; off by default. */
    val enabled: StateFlow<Boolean> = on

    /** Newest first, each marked with whether the library has it by now. */
    val items: StateFlow<List<Wish>> = combine(list, songs) { wishes, have -> marked(wishes, have) }
        .stateIn(scope, SharingStarted.Eagerly, marked(list.value, songs.value))

    fun setEnabled(value: Boolean) {
        on.value = value
        save()
    }

    fun wished(key: String): Boolean = list.value.any { it.key == key }

    fun add(release: Release) = add(
        Wish("release:${release.id}", release.artist, release.title, null, release.coverUrl, release.pageUrl, now()),
    )

    fun add(track: ReleaseTrack, of: Release) = add(
        Wish("track:${track.id}", of.artist, track.title, of.title, of.coverUrl, track.pageUrl, now()),
    )

    private fun add(wish: Wish) {
        list.update { if (it.any { w -> w.key == wish.key }) it else listOf(wish) + it }
        save()
    }

    fun remove(key: String) {
        list.update { it.filterNot { w -> w.key == key } }
        save()
    }

    override val isOn: Boolean
        get() = on.value

    override fun wire(): JSONArray = JSONArray(list.value.map(::written))

    override fun merge(add: JSONArray, remove: List<String>) {
        if (!on.value) return
        val coming = List(add.length()) { add.optJSONObject(it) }.mapNotNull { it?.let(::sent) }
        if (coming.isEmpty() && remove.isEmpty()) return
        list.update { have ->
            val kept = have.filterNot { it.key in remove }
            val keys = kept.map { it.key }.toHashSet()
            (kept + coming.filter { keys.add(it.key) }).sortedByDescending { it.addedAt }
        }
        save()
    }

    /** A wish another device wrote, checked as one from the source is; null when it is not one. */
    private fun sent(o: JSONObject): Wish? {
        val w = read(o) ?: return null
        val texts = listOf(w.artist, w.title, w.album.orEmpty(), w.coverUrl.orEmpty(), w.pageUrl.orEmpty())
        if (!KEY.matches(w.key) || w.artist.isBlank() || w.title.isBlank() || texts.any { it.length > 2000 }) return null
        return w.copy(coverUrl = w.coverUrl?.takeIf(::picture), pageUrl = w.pageUrl?.takeIf(::page))
    }

    private fun read(o: JSONObject): Wish? {
        val key = o.optString("key").ifEmpty { return null }
        return Wish(
            key, o.optString("artist"), o.optString("title"), o.optString("album").ifEmpty { null },
            o.optString("cover").ifEmpty { null }, o.optString("page").ifEmpty { null }, o.optLong("added"),
        )
    }

    private fun written(w: Wish): JSONObject = JSONObject().put("key", w.key).put("artist", w.artist).put("title", w.title)
        .put("album", w.album ?: "").put("cover", w.coverUrl ?: "").put("page", w.pageUrl ?: "").put("added", w.addedAt)

    /** A web search for where to buy it, to open in the browser. */
    fun storeSearch(wish: Wish): String =
        "https://duckduckgo.com/?q=" + URLEncoder.encode("${wish.artist} ${wish.title} buy download", "UTF-8")

    /** The same search at a shop of its own. */
    fun beatportSearch(wish: Wish): String = "https://www.beatport.com/search?q=" + query(wish)
    fun melonSearch(wish: Wish): String = "https://www.melon.com/search/total/index.htm?q=" + query(wish)
    private fun query(wish: Wish) = URLEncoder.encode("${wish.artist} ${wish.title}", "UTF-8")

    suspend fun discography(artist: String): Discography {
        if (!on.value) return Discography.Off
        val name = ArtistNames.normal(artist) ?: return Discography.NotFound
        return withContext(io) {
            one.withLock {
                try {
                    // several artists can share a name: the one whose releases the library knows, else the best known
                    val namesakes = ask("$API/search/artist?limit=25&q=" + URLEncoder.encode(artist.trim(), "UTF-8"))
                        .objects("data").filter { ArtistNames.normal(it.optString("name")) == name }
                        .sortedByDescending { it.optLong("nb_fan") }
                    if (namesakes.isEmpty()) return@withLock Discography.NotFound
                    val have = library.value
                    val albums = have.filter { by(it, name) }.map { plain(it.album) }.toSet()
                    var first: Discography.Found? = null
                    for (a in namesakes.take(if (albums.isEmpty()) 1 else 3)) {
                        val found = releases(a.getLong("id"), a.getString("name"), name, have)
                        if (found.releases.any { it.owned }) return@withLock found
                        if (first == null) first = found
                    }
                    first!!
                } catch (e: IOException) {
                    Log.w("Dreepy", "discography not fetched: ${e.message}")
                    Discography.Offline
                } catch (_: JSONException) {
                    Discography.Offline
                }
            }
        }
    }

    private fun releases(id: Long, shown: String, name: String, have: List<Song>): Discography.Found {
        val owned = have.filter { by(it, name) }.map { plain(it.album) }.toSet()
        // the source gives a hundred at a time and says where the next are
        val all = ArrayList<JSONObject>()
        var url: String? = "$API/artist/$id/albums?limit=100"
        var pages = 0
        while (url != null && pages++ < PAGES) {
            val got = ask(url)
            all += got.objects("data")
            url = got.optString("next").takeIf { at(it, "api.deezer.com") }
        }
        val releases = all.distinctBy { it.optLong("id") }.map { o ->
            val title = o.getString("title")
            Release(
                o.getLong("id"), shown, title, o.optString("record_type", "album"),
                o.optString("release_date").take(4).toIntOrNull()?.takeIf { it > 1800 },
                o.optString("cover_big").takeIf(::picture), o.optString("link").takeIf(::page), plain(title) in owned,
            )
        }
        return Discography.Found(shown, releases.sortedByDescending { it.year ?: 0 })
    }

    /** The songs of a release; null when the source cannot be reached (or the wishlist is off). */
    suspend fun tracks(release: Release): List<ReleaseTrack>? {
        if (!on.value) return null
        val name = ArtistNames.normal(release.artist) ?: return null
        return withContext(io) {
            one.withLock {
                try {
                    val owned = library.value.filter { by(it, name) }.map { plain(it.title) }.toSet()
                    ask("$API/album/${release.id}/tracks?limit=100").objects("data").mapIndexed { i, o ->
                        val title = o.getString("title")
                        ReleaseTrack(
                            o.getLong("id"), title, o.optInt("track_position", i + 1), o.optInt("duration"),
                            o.optString("link").takeIf(::page), plain(title) in owned,
                        )
                    }
                } catch (_: IOException) {
                    null
                } catch (_: JSONException) {
                    null
                }
            }
        }
    }

    /** A cover on the phone, fetched once; null: off, or not reachable. */
    suspend fun cover(url: String): File? {
        val name = MessageDigest.getInstance("SHA-256").digest(url.encodeToByteArray()).take(16).joinToString("") { "%02x".format(it) }
        return withContext(io) {
            val to = File(covers, name)
            if (to.isFile) return@withContext to
            if (!on.value || !picture(url)) return@withContext null
            try {
                val (code, body) = http.get(url, 4 shl 20)
                if (code != 200 || body.isEmpty()) return@withContext null
                covers.mkdirs()
                val part = File(covers, "$name.part")
                part.writeBytes(body)
                to.takeIf { part.renameTo(to) }
            } catch (_: IOException) {
                null
            }
        }
    }

    private fun ask(url: String): JSONObject {
        val (code, body) = http.get(url, 2 shl 20)
        if (code != 200) throw IOException("HTTP $code")
        val o = JSONObject(body.decodeToString())
        // the source says what went wrong in a 200
        if (o.has("error")) throw IOException("the source refused: ${o.getJSONObject("error").optString("message")}")
        return o
    }

    private fun JSONObject.objects(key: String): List<JSONObject> =
        optJSONArray(key)?.let { a -> List(a.length()) { a.getJSONObject(it) } } ?: emptyList()

    private fun at(url: String, vararg domains: String): Boolean {
        val u = runCatching { URL(url) }.getOrNull() ?: return false
        return u.protocol == "https" && domains.any { u.host == it || u.host.endsWith(".$it") }
    }

    private fun picture(url: String) = at(url, "dzcdn.net", "deezer.com")
    private fun page(url: String) = at(url, "deezer.com")

    private fun by(song: Song, artist: String) =
        ArtistNames.normal(song.artist) == artist || ArtistNames.normal(song.albumArtist) == artist

    private fun marked(wishes: List<Wish>, have: List<Song>): List<Wish> = wishes.map { w ->
        val artist = ArtistNames.normal(w.artist)
        val title = plain(w.title)
        w.copy(owned = artist != null && have.any { by(it, artist) && plain(if (w.album == null) it.album else it.title) == title })
    }

    private fun load(): Pair<Boolean, List<Wish>> = try {
        val o = JSONObject(file.readFully().decodeToString())
        o.optBoolean("enabled") to o.objects("wishes").mapNotNull(::read)
    } catch (_: IOException) {
        false to emptyList()
    } catch (_: JSONException) {
        false to emptyList()
    }

    @Synchronized
    private fun save() {
        var out: java.io.FileOutputStream? = null
        try {
            out = file.startWrite()
            out.write(JSONObject().put("enabled", on.value).put("wishes", wire()).toString().encodeToByteArray())
            file.finishWrite(out)
        } catch (e: IOException) {
            out?.let(file::failWrite)
            Log.w("Dreepy", "wishlist not saved", e)
        }
    }

    private companion object {
        const val API = "https://api.deezer.com"
        const val PAGES = 8
        private val KEY = Regex("(release|track):[0-9]{1,20}")
        private val EXTRAS = Regex("\\s*[(\\[][^)\\]]*(remaster|deluxe|edition|version|feat\\.|expanded|anniversary)[^)\\]]*[)\\]]", RegexOption.IGNORE_CASE)
        private val MARKS = Regex("\\p{Mn}+")
        private val OTHER = Regex("[^\\p{L}\\p{N}]+")

        /** A title as it is compared: editions, case, accents and punctuation aside. */
        fun plain(title: String): String {
            val bare = title.replace(EXTRAS, "")
            val folded = Normalizer.normalize(bare, Normalizer.Form.NFKD).replace(MARKS, "").lowercase().replace("&", " and ")
            return folded.replace(OTHER, " ").trim().ifEmpty { folded.trim() }
        }
    }
}
