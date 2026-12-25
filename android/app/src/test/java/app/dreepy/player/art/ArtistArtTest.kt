package app.dreepy.player.art

import java.io.IOException
import java.nio.file.Files
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Against made-up answers in the shape TheAudioDB documents; the real service is never asked. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class ArtistArtTest {
    private val dir = Files.createTempDirectory("art").toFile()
    private val asked = mutableListOf<String>()
    private var search = """{"artists":[{"strArtist":"The Beatles","strArtistAlternate":null,
        "strArtistThumb":"https://r2.theaudiodb.com/thumb.jpg","strArtistFanart":"https://r2.theaudiodb.com/fan.jpg"}]}"""
    private var status = 200
    private var offline = false
    private var clock = 1_700_000_000_000L
    private val jpeg = byteArrayOf(-1, -40) + ByteArray(20)

    private val art = ArtistArtImpl(
        dir,
        Get { url, _ ->
            if (offline) throw IOException("offline")
            asked += url
            status to if ("search.php" in url) search.toByteArray() else jpeg
        },
        now = { clock }, io = Dispatchers.Unconfined, spacingMs = 0,
    )

    private fun fetch(name: String) = runBlocking { art.fetch(name) }

    @Test
    fun theFanArtIsFetchedOnceAndKept() {
        assertNull(art.cached("Beatles"))
        assertNotNull(fetch("Beatles"))
        assertEquals("https://r2.theaudiodb.com/fan.jpg", asked.last())
        assertNotNull(art.cached("the BEATLES"))
        fetch("The Beatles")
        assertEquals(2, asked.size)
    }

    @Test
    fun anotherArtistsPictureIsNotTakenAndTheMissIsRemembered() {
        assertNull(fetch("Beat"))
        assertNull(fetch("Beat"))
        assertEquals(1, asked.size)
        clock += 31L * 24 * 3600 * 1000
        assertNull(fetch("Beat"))
        assertEquals(2, asked.size)
    }

    @Test
    fun theProfilePictureAndOtherHostsDoNotCount() {
        search = """{"artists":[{"strArtist":"X","strArtistThumb":"https://r2.theaudiodb.com/t.jpg",
            "strArtistFanart":"https://evil.example/fan.jpg","strArtistWideThumb":null}]}"""
        assertNull(fetch("X"))
        assertEquals(1, asked.size)
    }

    @Test
    fun offlineAndBusyAreNotMisses() {
        offline = true
        assertNull(fetch("The Beatles"))
        offline = false
        status = 429
        assertNull(fetch("The Beatles"))
        status = 200
        assertNull(fetch("The Beatles")) // still waiting out the limit
        clock += 61_000
        assertNotNull(fetch("The Beatles"))
    }

    @Test
    fun namesThatAreNobodyAreNotSent() {
        assertNull(fetch("Unknown artist"))
        assertNull(fetch("  "))
        assertNull(fetch("Various Artists"))
        assertEquals(0, asked.size)
        assertEquals("bjork", ArtistNames.normal("Björk"))
        assertEquals("simon and garfunkel", ArtistNames.normal("Simon & Garfunkel"))
        assertEquals("!!!", ArtistNames.normal("!!!"))
        assertEquals("кино", ArtistNames.normal("Кино"))
    }
}
