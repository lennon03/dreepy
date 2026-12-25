package app.dreepy.player.library

import java.io.IOException
import java.net.URLDecoder
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Made-up lines, not from any song. */
private const val JP = "[00:01.00]あおいつくえのうえに\n[00:02.00]ちいさなかぎを置いた"
private const val ROMAJI = "[00:01.00]aoi tsukue no ue ni\n[00:02.00]chiisana kagi wo oita yo"
private const val ENGLISH = "[00:01.00]the green table holds a small key\n[00:02.00]and nothing else is there"

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class LrclibTest {
    private fun hit(synced: String?, title: String = "Kagi", artist: String = "Band", duration: Int = 200, plain: String? = null) =
        JSONObject().put("trackName", title).put("artistName", artist).put("duration", duration)
            .put("syncedLyrics", synced ?: JSONObject.NULL).put("plainLyrics", plain ?: JSONObject.NULL)

    private val asked = ArrayList<String>()

    /** `exact` answers /get, `named` the search by names, `loose` the free search. */
    private fun search(exact: JSONObject?, named: List<JSONObject>, loose: List<JSONObject> = emptyList(), title: String = "Kagi", fail: Boolean = false): String? {
        val http = Http { url ->
            asked.add(URLDecoder.decode(url, "UTF-8"))
            when {
                "/get?" in url -> exact?.let { 200 to it.toString() } ?: (404 to "")
                "q=" in url -> if (fail) throw IOException("offline") else 200 to JSONArray(loose).toString()
                else -> 200 to JSONArray(named).toString()
            }
        }
        return searchLrclib(http, title, "Band", "Record", 200.0)
    }

    @Test
    fun scripts() {
        assertTrue(isJapaneseText(JP))
        assertFalse(isJapaneseText(ROMAJI))
        assertFalse(isJapaneseText("[00:01.00]蓝色的桌子上放着一把钥匙")) // Chinese: no kana
        assertTrue(isRomaji(ROMAJI))
        assertTrue(isRomaji("Kyō wa ii tenki da ne, issho ni ikou zutto matte'ta"))
        assertFalse(isRomaji(ENGLISH))
        assertFalse(isRomaji(JP))
    }

    @Test
    fun japaneseGoesBeforeRomaji() {
        assertEquals(JP, search(hit(ROMAJI), listOf(hit(ROMAJI), hit(JP))))
        assertEquals(2, asked.size)
        // found only by the looser search, under both names
        assertEquals(JP, search(hit(ROMAJI), listOf(hit(ROMAJI)), listOf(hit(JP, title = "鍵 - Kagi", artist = "Band (バンド)"))))
        assertTrue(asked.last().endsWith("/search?q=Kagi Band"))
        // plain Japanese before timed romaji
        assertEquals("鍵をおいたよ、あおい", search(null, listOf(hit(ROMAJI), hit(null, plain = "鍵をおいたよ、あおい"))))
    }

    @Test
    fun neverAnotherSong() {
        val others = listOf(
            hit(JP, title = "Kagi no Uta"), hit(JP, artist = "Another"), hit(JP, duration = 230), hit(JP, title = "Kagi (Remix)"),
        )
        assertEquals(ROMAJI, search(hit(ROMAJI), listOf(hit(ROMAJI), hit(JP, duration = 190)), others))
    }

    @Test
    fun romajiStaysWhenThereIsNothingElse() {
        assertEquals(ROMAJI, search(null, listOf(hit(ROMAJI))))
        assertEquals(ROMAJI, search(hit(ROMAJI), emptyList(), fail = true))
    }

    @Test
    fun englishIsNotSwappedForATranslation() {
        assertEquals(ENGLISH, search(null, listOf(hit(ENGLISH), hit(JP))))
        assertEquals(ENGLISH, search(hit(ENGLISH), emptyList()))
        assertEquals(4, asked.size) // the looser search is not asked
    }

    @Test
    fun aTranslationGivesWayWhereTheSongIsPlainlyJapanese() {
        assertEquals(JP, search(hit(ENGLISH), listOf(hit(ENGLISH), hit(ROMAJI), hit(JP))))
    }

    @Test
    fun noHitAsksOnlyForJapaneseNames() {
        assertNull(search(null, emptyList()))
        assertEquals(2, asked.size)
        assertEquals(JP, search(null, emptyList(), listOf(hit(JP, title = "鍵")), title = "鍵 (Kagi)"))
    }
}
