package app.dreepy.player.link

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import app.dreepy.core.defaultSettings
import app.dreepy.core.forkBuiltin
import app.dreepy.core.settingsToJson
import app.dreepy.player.library.LIKED
import app.dreepy.player.library.Library
import app.dreepy.player.library.Measurement
import app.dreepy.player.library.Playlist
import app.dreepy.player.playback.FakeLibrary
import app.dreepy.player.playback.LibraryModeState
import app.dreepy.player.playback.UsbLevel
import app.dreepy.player.playback.song
import app.dreepy.player.sound.PhoneVolume
import app.dreepy.player.sound.SoundStore
import app.dreepy.player.sync.DiskTree
import app.dreepy.player.wishlist.RemoteWishlist
import app.dreepy.player.ui.library.FakePlayer
import java.io.File
import java.net.InetAddress
import java.net.Socket
import java.nio.ByteBuffer
import java.util.Base64
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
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

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class LinkTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val dir = File(context.filesDir, "linktest").apply { deleteRecursively(); mkdirs() }
    private val store = LinkStore(dir)
    private val peer = LinkServer.Peer("0011223344556677", "Desk", "11".repeat(32), "22".repeat(32))

    private val songs = listOf(song(1, gain = null, peak = null), song(2, gain = -3.0)).map { it.copy(plays = 4) }
    private val inner = FakeLibrary(songs)
    private val library = object : Library by inner {
        override suspend fun setPlays(songId: Long, plays: Int) {
            inner.songs.value = inner.songs.value.map { if (it.id == songId) it.copy(plays = plays) else it }
        }
        override suspend fun toggleLiked(songIds: List<Long>) {
            val have = inner.playlists.value.firstOrNull()?.songIds.orEmpty()
            val next = if (songIds.all { it in have }) have - songIds.toSet() else have + songIds.filterNot { it in have }
            inner.playlists.value = listOf(Playlist(1, LIKED, next))
        }
    }
    private val mode = MutableStateFlow(LibraryModeState())
    private val sound = object : RemoteSound {
        override var current = defaultSettings(100.0)
        override fun change(edit: (app.dreepy.core.Settings) -> app.dreepy.core.Settings) {
            current = forkBuiltin(edit(current), "px")
        }
    }
    private val player = FakePlayer()
    private val app = LinkApp(library, player, sound, mode, store, Dispatchers.Unconfined, pollMs = 10)

    private fun ask(q: JSONObject) = JSONObject(app.handle(peer.id, q.toString().encodeToByteArray()).decodeToString())
    private fun op(name: String) = JSONObject().put("op", name)
    private fun rows(vararg o: JSONObject) = JSONArray(o.toList())

    @Test
    fun loudnessOnlyFillsWhatIsMissing() {
        store.add(peer)
        ask(op("apply").put("loudness", rows(
            JSONObject().put("id", 1).put("lufs", -9.0).put("peak", -0.5),
            JSONObject().put("id", 2).put("lufs", -30.0).put("peak", JSONObject.NULL),
        )))
        assertEquals(listOf(1L to Measurement(trackGainDb = -9.0, loudnessLufs = -9.0, peakDb = -0.5)), inner.measured)
        // too quiet to take on the computer's word
        inner.measured.clear()
        ask(op("apply").put("loudness", rows(JSONObject().put("id", 1).put("lufs", -60.0))))
        assertTrue(inner.measured.isEmpty())
    }

    @Test
    fun playsAndLikesAreNotCountedTwice() {
        store.add(peer)
        val q = op("apply").put("plays", rows(JSONObject().put("id", 1).put("n", 3))).put("like", JSONArray(listOf(1)))
        ask(q)
        ask(q)
        assertEquals(7, library.song(1)!!.plays)
        assertEquals(listOf(1L), inner.playlists.value.single().songIds)
        val data = ask(op("data")).getJSONArray("songs").getJSONObject(0)
        assertEquals(4, data.getInt("own"))
        assertEquals(3, data.getInt("other"))
        assertTrue(data.getBoolean("liked"))
        // the computer pairs again: what it brought is still not the phone's own
        store.add(LinkServer.Peer("8899aabbccddeeff", "Desk", "33".repeat(32), "44".repeat(32)))
        assertEquals(3, store.playsFromAll(1))
        assertNull(store.peer(peer.id))
    }

    @Test
    fun theComputerStartsSongsButNotOnTheSpeakerInLibraryMode() {
        val q = op("play").put("ids", JSONArray(listOf(2, 1))).put("index", 1).put("position", 12.0)
        mode.value = LibraryModeState(enabled = true, privateOutput = false)
        assertFalse(ask(q).getBoolean("ok"))
        assertNull(player.state.value.current?.takeIf { it.id == 1L && it.plays == 4 })
        mode.value = LibraryModeState()
        assertTrue(ask(q).getBoolean("ok"))
        assertEquals(1L, player.state.value.current!!.id)
    }

    @Test
    fun aProfileFromTheComputerKeepsThisPhonesHeadphones() {
        val theirs = defaultSettings(100.0).let { it.copy(preampDb = -4.0, markers = emptyList()) }
        val here = sound.current
        val answer = ask(op("sound.copy").put("settings", settingsToJson(theirs)).put("id", theirs.profileId).put("name", "Car"))
        assertTrue(answer.getBoolean("ok"))
        val added = sound.current.profiles.single { it.name == "Car (computer)" }
        assertEquals(added.id, sound.current.profileId)
        assertEquals(-4.0, sound.current.preampDb, 1e-9)
        assertEquals(here.gear, sound.current.gear)
        assertEquals(here.markers, sound.current.markers)
    }

    @Test
    fun aRemoteChangeIsNeverLouder() {
        val scope = CoroutineScope(Dispatchers.Unconfined)
        val sounds = SoundStore(context, scope, PhoneVolume(context), MutableStateFlow(UsbLevel()))
        val from = sounds.settings.value
        sounds.changeRemote { it.copy(preampDb = it.preampDb + 9) }
        assertTrue(sounds.louderBy(from, sounds.settings.value) < 0.05)
        val before = sounds.settings.value
        sounds.changeRemote { it.copy(volumeEqEnabled = !it.volumeEqEnabled, boostAmount = 2.0) }
        assertTrue(sounds.louderBy(before, sounds.settings.value) < 0.05)
    }

    // ---------- songs from the computer, and the wishlist ----------

    private val music = File(dir, "music").apply { mkdirs() }
    private var taking = true
    private var rescans = 0
    private val inbox = Inbox(File(dir, "cache"), { if (taking) DiskTree(music) else null }, { rescans++ })
    private val wishes = object : RemoteWishlist {
        override var isOn = true
        var added = JSONArray()
        var removed = emptyList<String>()
        override fun wire() = JSONArray(listOf(JSONObject().put("key", "release:1")))
        override fun merge(add: JSONArray, remove: List<String>) {
            added = add
            removed = remove
        }
    }
    private val full = LinkApp(library, player, sound, mode, store, Dispatchers.Unconfined, pollMs = 10, wishlist = wishes, inbox = inbox)

    private fun send(q: JSONObject) = JSONObject(full.handle(peer.id, q.toString().encodeToByteArray()).decodeToString())
    private fun begin(path: String, size: Int) = send(op("file.begin").put("path", path).put("size", size))
    private fun put(at: Int, text: String) =
        send(op("file.put").put("at", at).put("data", Base64.getEncoder().encodeToString(text.toByteArray())))

    @Test
    fun aSongArrivesWholeAndReplacesNothing() {
        store.add(peer)
        assertTrue(send(op("data")).getBoolean("receive"))
        assertTrue(begin("A/Al/s.flac", 8).getBoolean("ok"))
        assertTrue(put(0, "abcd").getBoolean("ok"))
        assertFalse(File(music, "A/Al/s.flac").exists())
        assertTrue(put(4, "efgh").getBoolean("ok"))
        assertTrue(send(op("file.end")).getBoolean("ok"))
        assertEquals("abcdefgh", File(music, "A/Al/s.flac").readText())
        assertTrue(send(op("file.done")).getBoolean("ok"))
        assertEquals(1, rescans)
        // there already, also in other letters
        assertTrue(begin("a/al/S.flac", 3).getBoolean("skip"))
        assertEquals("abcdefgh", File(music, "A/Al/s.flac").readText())
    }

    @Test
    fun aBrokenOrStrangeTransferLeavesNothing() {
        for (bad in listOf("../s.flac", "/etc/s.flac", "A/s.exe", "A/.hidden.flac")) assertFalse(bad, begin(bad, 3).getBoolean("ok"))
        assertTrue(begin("s.flac", 8).getBoolean("ok"))
        assertFalse(put(4, "efgh").getBoolean("ok"))
        assertFalse(send(op("file.end")).getBoolean("ok"))
        assertTrue(begin("s.flac", 8).getBoolean("ok"))
        assertTrue(put(0, "abcd").getBoolean("ok"))
        assertFalse(send(op("file.end")).getBoolean("ok"))
        assertTrue(music.listFiles()!!.isEmpty())
        // switched off
        taking = false
        assertFalse(begin("s.flac", 3).getBoolean("ok"))
        assertFalse(send(op("data")).getBoolean("receive"))
    }

    @Test
    fun theWishlistIsToldOnlyWhileItIsOn() {
        store.add(peer)
        val told = send(op("data")).getJSONObject("wishlist")
        assertTrue(told.getBoolean("on"))
        assertEquals(1, told.getJSONArray("items").length())
        send(op("apply").put("wishAdd", rows(JSONObject().put("key", "track:2"))).put("wishRemove", JSONArray(listOf("release:1"))))
        assertEquals(1, wishes.added.length())
        assertEquals(listOf("release:1"), wishes.removed)
        wishes.isOn = false
        assertFalse(send(op("data")).getJSONObject("wishlist").has("items"))
    }

    // ---------- the server ----------

    private fun post(port: Int, path: String, body: ByteArray, id: String? = null): Pair<Int, ByteArray> =
        Socket(InetAddress.getLoopbackAddress(), port).use { s ->
            val head = "POST $path HTTP/1.1\r\n" + (id?.let { "x-dreepy-peer: $it\r\n" } ?: "") + "Content-Length: ${body.size}\r\n\r\n"
            s.getOutputStream().write(head.toByteArray() + body)
            val all = s.getInputStream().readBytes()
            val text = String(all, Charsets.ISO_8859_1)
            text.substringAfter(' ').take(3).toInt() to all.copyOfRange(text.indexOf("\r\n\r\n") + 4, all.size)
        }

    private fun serve(test: (LinkServer, Int) -> Unit) {
        val server = LinkServer(store, { _, body -> body }, { _, _ -> }, "id", "Phone")
        try {
            test(server, server.start(InetAddress.getLoopbackAddress(), 0, 0))
        } finally {
            server.stop()
        }
    }

    private fun sealed(server: LinkServer, counter: Long, text: String) = server.seal(
        peer.receive, "dreepy-link c2s ${peer.id}", ByteBuffer.allocate(8).putLong(counter).array() + text.toByteArray(),
    )

    @Test
    fun onlyAPairedComputerWithItsKeyGetsAnAnswerAndNothingTwice() = serve { server, port ->
        val message = sealed(server, 5, "hi")
        assertEquals(401, post(port, "/link", message, peer.id).first)
        store.add(peer)
        val (status, answer) = post(port, "/link", message, peer.id)
        assertEquals(200, status)
        assertEquals("hi", server.open(peer.send, "dreepy-link s2c ${peer.id} 5", answer).decodeToString())
        assertEquals(409, post(port, "/link", message, peer.id).first)
        assertEquals(409, post(port, "/link", sealed(server, 4, "older"), peer.id).first)
        message[message.size - 1] = (message.last() + 1).toByte()
        assertEquals(401, post(port, "/link", message, peer.id).first)
        store.remove(peer.id)
        assertEquals(401, post(port, "/link", sealed(server, 6, "gone"), peer.id).first)
    }

    @Test
    fun pairingOnlyWhileTheWindowIsOpenAndGuessingIsShutOut() = serve { server, port ->
        val hello = "commit=AAAA\n".toByteArray()
        assertEquals(403, post(port, "/pair/hello", hello).first)
        server.openPairing(60_000)
        repeat(5) { assertEquals(200, post(port, "/pair/hello", hello).first) }
        assertEquals(429, post(port, "/pair/hello", hello).first)
        repeat(9) { post(port, "/pair/status", "session=x\n".toByteArray()) }
        // too many wrong requests: the address is not answered for a while
        assertTrue(runCatching { post(port, "/pair/hello", hello) }.map { it.first }.getOrNull() == null)
        assertTrue(store.all().isEmpty())
    }
}
