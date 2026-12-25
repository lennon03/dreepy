package app.dreepy.player.wishlist

import app.dreepy.player.art.Get
import app.dreepy.player.playback.song
import java.io.File
import java.io.IOException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** With answers shaped like Deezer's; the service itself is not asked. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class WishlistTest {
    private val dir = File(RuntimeEnvironment.getApplication().filesDir, "wish").apply { deleteRecursively(); mkdirs() }
    private val asked = mutableListOf<String>()
    private var offline = false
    private val http = Get { url, _ ->
        asked += url
        if (offline) throw IOException("no network")
        val body = when {
            "/search/artist" in url -> """{"data":[{"id":9,"name":"Somebody Else","nb_fan":99},{"id":1,"name":"Björk","nb_fan":5}]}"""
            "/artist/1/albums" in url -> """{"data":[
                {"id":11,"title":"Homogenic (Remastered)","record_type":"album","release_date":"1997-09-22",
                 "cover_big":"https://cdn-images.dzcdn.net/a.jpg","link":"https://www.deezer.com/album/11"},
                {"id":12,"title":"Post","release_date":"1995-06-13","cover_big":"http://elsewhere.example/b.jpg"}]}"""
            "/album/11/tracks" in url -> """{"data":[{"id":101,"title":"Jóga","duration":305},{"id":102,"title":"Hunter","duration":255}]}"""
            else -> """{"error":{"message":"no"}}"""
        }
        200 to body.toByteArray()
    }
    private val songs = MutableStateFlow(listOf(song(1).copy(artist = "Bjork", album = "Homogenic", title = "Joga")))
    private fun wishlist() = Wishlist(dir, File(dir, "covers"), songs, CoroutineScope(Dispatchers.Unconfined), http, Dispatchers.Unconfined) { 7L }

    @Test
    fun offByDefaultAndThenNothingIsSent() = runBlocking {
        val w = wishlist()
        assertFalse(w.enabled.value)
        assertEquals(Discography.Off, w.discography("Björk"))
        assertNull(w.cover("https://cdn-images.dzcdn.net/a.jpg"))
        assertTrue(asked.isEmpty())
    }

    @Test
    fun releasesAndSongsAreMarkedAndOnlyTheNameIsSent() = runBlocking {
        val w = wishlist().apply { setEnabled(true) }
        val found = w.discography("Björk") as Discography.Found
        assertEquals(listOf("Homogenic (Remastered)", "Post"), found.releases.map { it.title })
        assertEquals(listOf(true, false), found.releases.map { it.owned })
        assertNull(found.releases[1].coverUrl) // not the source's own server
        assertEquals("https://api.deezer.com/search/artist?limit=25&q=Bj%C3%B6rk", asked.first())
        assertEquals(listOf(true, false), w.tracks(found.releases[0])!!.map { it.owned })
    }

    @Test
    fun wishesAreKeptAndTickedOffWhenTheyArrive() = runBlocking {
        val w = wishlist().apply { setEnabled(true) }
        val post = (w.discography("Björk") as Discography.Found).releases[1]
        w.add(post)
        w.add(post)
        assertEquals(1, w.items.value.size)
        assertFalse(w.items.value.single().owned)
        val again = wishlist()
        assertTrue(again.enabled.value)
        assertEquals("Post", again.items.value.single().title)
        songs.value = songs.value + song(2).copy(artist = "Björk", album = "Post")
        assertTrue(again.items.value.single().owned)
        again.remove("release:12")
        assertTrue(wishlist().items.value.isEmpty())
    }

    @Test
    fun noNetworkIsSaidSo() = runBlocking {
        offline = true
        assertEquals(Discography.Offline, wishlist().apply { setEnabled(true) }.discography("Björk"))
    }

    @Test
    fun aPairedComputerAddsAndRemovesAndOnlyWhatIsAWish() {
        val w = wishlist()
        val coming = JSONArray(
            listOf(
                JSONObject().put("key", "release:5").put("artist", "Björk").put("title", "Vespertine").put("added", 9)
                    .put("cover", "http://elsewhere.example/c.jpg").put("page", "https://www.deezer.com/album/5"),
                JSONObject().put("key", "release:x").put("artist", "a").put("title", "b"),
                JSONObject().put("key", "track:6").put("artist", "").put("title", "b"),
            ),
        )
        w.merge(coming, emptyList())
        assertTrue(w.items.value.isEmpty()) // off: nothing is taken
        w.setEnabled(true)
        w.merge(coming, emptyList())
        val wish = w.items.value.single()
        assertEquals("release:5", wish.key)
        assertNull(wish.coverUrl)
        assertEquals("https://www.deezer.com/album/5", wish.pageUrl)
        assertNull(wish.album)
        assertEquals("release:5", w.wire().getJSONObject(0).getString("key"))
        assertEquals("release:5", wishlist().items.value.single().key) // saved
        w.merge(JSONArray(), listOf("release:5"))
        assertTrue(w.items.value.isEmpty())
    }
}
