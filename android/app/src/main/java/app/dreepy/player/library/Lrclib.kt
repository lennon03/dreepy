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
    val song = listOf("track_name" to title, "artist_name" to artist)
    val exact = get("get", song + listOf("album_name" to album, "duration" to Math.round(durationSec).toString()))?.let { JSONObject(it) }
    exact?.text("syncedLyrics")?.let { return it }
    val found = get("search", song)?.let { JSONArray(it) } ?: JSONArray()
    val near = (0 until found.length()).map { found.getJSONObject(it) }
        .filter { Math.abs(it.optDouble("duration", 0.0) - durationSec) <= MAX_OFF_SEC }
    return near.firstNotNullOfOrNull { it.text("syncedLyrics") } ?: exact?.text("plainLyrics") ?: near.firstNotNullOfOrNull { it.text("plainLyrics") }
}
