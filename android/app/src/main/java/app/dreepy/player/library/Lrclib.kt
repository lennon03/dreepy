package app.dreepy.player.library

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** Gets an address: the answer's status and text. */
fun interface Http {
    fun get(url: String): Pair<Int, String>
}

val plainHttp = Http { url ->
    val c = URL(url).openConnection() as HttpURLConnection
    try {
        c.connectTimeout = 15_000
        c.readTimeout = 15_000
        c.setRequestProperty("User-Agent", "Dreepy")
        val status = c.responseCode
        status to if (status in 200..299) c.inputStream.bufferedReader().readText() else ""
    } finally {
        c.disconnect()
    }
}

private const val MAX_OFF_SEC = 3 // another length is another version: its times would not fit

/**
 * The LRC or plain text lrclib.net has for the song; null when it has none. Throws when it cannot be reached.
 * Sends the title, artist, album and length.
 *
 * Japanese lyrics go before the same ones in Latin letters: when the best is romaji, or a translation with romaji among
 * the other hits, it takes Japanese ones from the hits it has or from a looser search. Only the same length counts, and in
 * the looser search the same names too.
 */
fun searchLrclib(http: Http, title: String, artist: String, album: String, durationSec: Double): String? {
    fun get(path: String, query: List<Pair<String, String>>): String? {
        val q = query.joinToString("&") { (k, v) -> "$k=${URLEncoder.encode(v, "UTF-8")}" }
        val (status, body) = http.get("https://lrclib.net/api/$path?$q")
        if (status == 404) return null
        if (status !in 200..299) throw IOException("lrclib.net answered $status")
        return body
    }
    fun JSONObject.text(name: String) = if (isNull(name)) null else optString(name).ifEmpty { null }
    fun hits(body: String?) = body?.let { JSONArray(it) }?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } } ?: emptyList()
    fun near(all: List<JSONObject>) = all.filter { Math.abs(it.optDouble("duration", 0.0) - durationSec) <= MAX_OFF_SEC }
    fun japanese(all: List<JSONObject>) = all.mapNotNull { it.text("syncedLyrics") }.firstOrNull(::isJapaneseText)
        ?: all.mapNotNull { it.text("plainLyrics") }.firstOrNull(::isJapaneseText)

    val song = listOf("track_name" to title, "artist_name" to artist)
    val exact = get("get", song + listOf("album_name" to album, "duration" to Math.round(durationSec).toString()))?.let { JSONObject(it) }
    exact?.text("syncedLyrics")?.let { if (isJapaneseText(it)) return it }
    val close = try {
        near(hits(get("search", song)))
    } catch (e: Exception) {
        exact?.text("syncedLyrics")?.let { if (!isRomaji(it)) return it }
        throw e
    }
    val best = exact?.text("syncedLyrics") ?: close.firstNotNullOfOrNull { it.text("syncedLyrics") }
        ?: exact?.text("plainLyrics") ?: close.firstNotNullOfOrNull { it.text("plainLyrics") }
    // romaji among them says the song is Japanese; without it an English song keeps its own words, not a translation
    val roman = (listOfNotNull(exact) + close).any { hit -> isRomaji(hit.text("syncedLyrics") ?: hit.text("plainLyrics") ?: "") }
    if (best != null && (isJapaneseText(best) || !roman)) return best
    val japaneseNames = hasJapanese(title) || hasJapanese(artist) || hasJapanese(album)
    if (best == null && !japaneseNames) return null
    japanese(listOfNotNull(exact) + close)?.let { return it }
    return try {
        // the Japanese part of a title in both writings finds more alone
        val asked = listOf(title) + title.split('(', ')', '（', '）', '/').map { it.trim().trim('-').trim() }.filter { it != title && hasJapanese(it) }
        asked.firstNotNullOfOrNull { name ->
            val loose = near(hits(get("search", listOf("q" to "$name $artist"))))
            japanese(loose.filter { sameSong(title, artist, it.optString("trackName"), it.optString("artistName")) })
        } ?: best
    } catch (e: Exception) {
        best // what there is stays
    }
}
