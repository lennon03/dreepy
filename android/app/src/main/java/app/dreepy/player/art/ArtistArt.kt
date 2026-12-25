package app.dreepy.player.art

import android.content.Context
import android.util.Log
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.text.Normalizer
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject

/**
 * Wide artist photos ("banners") from an online source, kept on the phone. The UI asks only while the user's
 * "Fetch artist pictures" setting is on; `cached` never touches the network.
 */
interface ArtistArt {
    /** The picture already on the phone, or null. Cheap enough for composition. */
    fun cached(artist: String): File?
    /** Looks it up once (misses are remembered too) and returns the file; null: none, or offline. Main-safe. */
    suspend fun fetch(artist: String): File?
}

/** One GET; the body is cut off with an IOException above `limit` bytes. */
internal fun interface Get {
    fun get(url: String, limit: Int): Pair<Int, ByteArray>
}

/**
 * TheAudioDB's artist fan art (wide atmosphere photos, sent in by its users), with its public test key. Only the artist's
 * name is sent. A picture is taken only when the name the service answers with is the one asked for.
 */
class ArtistArtImpl internal constructor(
    private val dir: File,
    private val http: Get,
    private val now: () -> Long = System::currentTimeMillis,
    private val io: CoroutineDispatcher = Dispatchers.IO,
    /** The free key allows 30 requests a minute. */
    private val spacingMs: Long = 2100,
) : ArtistArt {
    constructor(context: Context) : this(File(context.filesDir, "artistart"), Get(::httpGet))

    private val one = Mutex()
    private var lastAsked = 0L
    private var quietUntil = 0L

    private fun picture(key: String) = File(dir, "$key.img")
    private fun miss(key: String) = File(dir, "$key.none")

    override fun cached(artist: String): File? {
        val name = ArtistNames.normal(artist) ?: return null
        return picture(hash(name)).takeIf { it.isFile }
    }

    override suspend fun fetch(artist: String): File? = withContext(io) {
        val name = ArtistNames.normal(artist) ?: return@withContext null
        val key = hash(name)
        one.withLock {
            picture(key).takeIf { it.isFile }?.let { return@withLock it }
            val missed = miss(key)
            if (missed.isFile && now() - missed.lastModified() < MISS_MS) return@withLock null
            if (now() < quietUntil) return@withLock null
            try {
                val url = lookUp(artist.trim(), name)
                if (url == null) {
                    remember(missed)
                    null
                } else download(url, picture(key))
            } catch (e: IOException) {
                Log.w("Dreepy", "artist picture not fetched: ${e.message}")
                null // offline or busy: ask again another time
            } catch (_: JSONException) {
                null
            }
        }
    }

    private suspend fun ask(url: String, limit: Int): ByteArray {
        val wait = lastAsked + spacingMs - now()
        if (wait > 0) delay(wait)
        lastAsked = now()
        val (code, body) = http.get(url, limit)
        if (code == 429) quietUntil = now() + 60_000
        if (code != 200) throw IOException("HTTP $code")
        return body
    }

    /** The picture's address; null when the service has no artist of this name with fan art. */
    private suspend fun lookUp(asked: String, name: String): String? {
        val body = ask(SEARCH + URLEncoder.encode(asked, "UTF-8"), 1 shl 20).decodeToString()
        val list = JSONObject(body).optJSONArray("artists") ?: return null
        for (i in 0 until list.length()) {
            val a = list.optJSONObject(i) ?: continue
            val names = listOf(a.text("strArtist")) + a.text("strArtistAlternate").split(',', ';')
            if (names.none { ArtistNames.normal(it) == name }) continue
            // fan art is the wide photo; the wide thumbnail is the next best. The square thumbnail is the profile picture.
            val found = FIELDS.map { a.text(it) }.firstOrNull { trusted(it) }
            if (found != null) return found
        }
        return null
    }

    private fun JSONObject.text(key: String) = if (isNull(key)) "" else optString(key)

    private fun trusted(url: String): Boolean {
        val u = runCatching { URL(url) }.getOrNull() ?: return false
        return u.protocol == "https" && (u.host == "theaudiodb.com" || u.host.endsWith(".theaudiodb.com"))
    }

    private suspend fun download(url: String, to: File): File? {
        val bytes = ask(url, MAX_PICTURE)
        if (!isPicture(bytes)) throw IOException("Not a picture")
        dir.mkdirs()
        val part = File(dir, to.name + ".part")
        part.writeBytes(bytes)
        if (!part.renameTo(to)) throw IOException("Could not be saved")
        return to
    }

    private fun remember(missed: File) {
        dir.mkdirs()
        missed.writeBytes(ByteArray(0))
        missed.setLastModified(now())
    }

    private fun isPicture(b: ByteArray) = b.size > 12 && (
        (b[0] == 0xFF.toByte() && b[1] == 0xD8.toByte()) || // JPEG
            (b[0] == 0x89.toByte() && b[1] == 'P'.code.toByte() && b[2] == 'N'.code.toByte()) ||
            (b.decodeToString(0, 4) == "RIFF" && b.decodeToString(8, 12) == "WEBP")
        )

    private fun hash(name: String) =
        MessageDigest.getInstance("SHA-256").digest(name.encodeToByteArray()).take(16).joinToString("") { "%02x".format(it) }

    private companion object {
        const val SEARCH = "https://www.theaudiodb.com/api/v1/json/123/search.php?s="
        val FIELDS = listOf("strArtistFanart", "strArtistFanart2", "strArtistFanart3", "strArtistFanart4", "strArtistWideThumb")
        const val MAX_PICTURE = 8 shl 20
        const val MISS_MS = 30L * 24 * 3600 * 1000
    }
}

/** Artist names as they are compared. */
object ArtistNames {
    private val NOBODY = setOf("", "unknown", "unknown artist", "various artists", "various", "va")
    private val MARKS = Regex("\\p{Mn}+")
    private val OTHER = Regex("[^\\p{L}\\p{N}]+")

    /** Case, accents, punctuation, "&" and a leading "The" aside; null: no artist to look for. */
    fun normal(name: String): String? {
        val plain = Normalizer.normalize(name, Normalizer.Form.NFKD).replace(MARKS, "").lowercase().replace("&", " and ")
        val words = plain.replace(OTHER, " ").trim().removePrefix("the ")
        // a name of signs alone ("!!!") is compared as it is
        val out = words.ifEmpty { plain.trim() }
        return out.takeIf { it !in NOBODY }
    }
}

internal fun httpGet(url: String, limit: Int): Pair<Int, ByteArray> {
    val c = URL(url).openConnection() as HttpURLConnection
    try {
        c.connectTimeout = 5000
        c.readTimeout = 5000
        c.instanceFollowRedirects = false
        c.setRequestProperty("User-Agent", "Dreepy/2.0")
        val code = c.responseCode
        if (code != 200) return code to ByteArray(0)
        val end = System.currentTimeMillis() + 20_000
        val out = java.io.ByteArrayOutputStream()
        c.inputStream.use { input ->
            val buffer = ByteArray(1 shl 16)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                out.write(buffer, 0, n)
                if (out.size() > limit || System.currentTimeMillis() > end) throw IOException("Too large or too slow")
            }
        }
        return code to out.toByteArray()
    } finally {
        c.disconnect()
    }
}
