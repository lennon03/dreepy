// The server (SyncServer.java) over a temporary folder, with the phone's Kotlin answering from a real library.
package app.dreepy.player.sync

import android.content.Context
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import app.dreepy.player.library.LIKED
import app.dreepy.player.library.LibraryImpl
import java.io.File
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import java.net.URLEncoder
import java.nio.file.Files
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class SyncServerTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private lateinit var music: File
    private lateinit var library: LibraryImpl
    private lateinit var scope: CoroutineScope
    private val session = SyncSession({ InetAddress.getByName("127.0.0.1") }, intArrayOf(0))
    private var folderId = 0L
    private val big = ByteArray(200_000) { (it * 31 % 251).toByte() }

    @Before
    fun setUp() {
        music = Files.createTempDirectory("dreepy-sync").toFile()
        File(music, "Album").mkdirs()
        File(music, "Album/Song.flac").writeText("the phone's song")
        File(music, "Album/Song.lrc").writeText("[00:01.00]hi")
        File(music, "same.mp3").writeBytes(big)
        scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        library = LibraryImpl(context, scope, DiskSource(music), NoIndex, { 404 to "" }, "sync-test.db")
        library.addFolder(Uri.parse("content://test/tree/music"))
        runBlocking {
            library.awaitIdle()
            folderId = library.folders.value.single().id
            val drive = library.createPlaylist("Drive")
            library.setPlaylistSongs(drive.id, listOf(id("Song.flac")))
            library.toggleLiked(listOf(id("same.mp3")))
        }
    }

    @After
    fun tearDown() {
        session.stop()
        scope.cancel()
        music.deleteRecursively()
    }

    private fun id(name: String) = library.songs.value.first { it.fileName == name }.id

    private fun start(writable: Boolean = true) {
        val tree = DiskTree(music, writable)
        session.start(tree, PhoneApp(library, folderId, "phone-1", tree))
    }

    private class Answer(val status: Int, val body: ByteArray) {
        val json get() = JSONObject(body.toString(Charsets.UTF_8))
    }

    private fun call(method: String, path: String, body: ByteArray? = null, code: String = session.state.value.code): Answer {
        val c = URL("http://${session.state.value.address}$path").openConnection() as HttpURLConnection
        c.requestMethod = method
        c.setRequestProperty("x-dreepy-code", code)
        c.connectTimeout = 5000
        c.readTimeout = 60_000
        if (body != null) {
            c.doOutput = true
            c.setFixedLengthStreamingMode(body.size)
            c.outputStream.use { it.write(body) }
        }
        val status = c.responseCode
        val stream = if (status < 400) c.inputStream else c.errorStream
        return Answer(status, stream?.use { it.readBytes() } ?: ByteArray(0))
    }

    private fun app(name: String, body: JSONObject = JSONObject()) = call("POST", "/v1/app/$name", body.toString().toByteArray()).also {
        assertEquals(it.body.toString(Charsets.UTF_8), 200, it.status)
    }.json

    private fun put(path: String, data: ByteArray, replace: Boolean = false) =
        call("PUT", "/v1/file?path=${URLEncoder.encode(path, "UTF-8").replace("+", "%20")}${if (replace) "&replace=1" else ""}", data)

    private fun strings(a: JSONArray) = (0 until a.length()).map { a.getString(it) }

    @Test
    fun manifestAndFingerprints() {
        start()
        assertTrue(session.state.value.address.startsWith("127.0.0.1:"))
        assertEquals(6, session.state.value.code.length)
        assertTrue(call("GET", "/v1/hello").json.getBoolean("writable"))
        val m = app("manifest")
        assertEquals("phone-1", m.getString("device"))
        assertEquals("Music", m.getString("folder"))
        assertTrue(m.getBoolean("writable"))
        val files = m.getJSONArray("files").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.associateBy { it.getString("path") }
        assertEquals(setOf("Album/Song.flac", "Album/Song.lrc", "same.mp3"), files.keys)
        assertEquals(16L, files.getValue("Album/Song.flac").getLong("size"))
        assertEquals(File(music, "same.mp3").lastModified(), files.getValue("same.mp3").getLong("mtime"))
        val list = m.getJSONArray("playlists").getJSONObject(0)
        assertEquals(1, m.getJSONArray("playlists").length())
        assertEquals("Drive", list.getString("name"))
        assertEquals(listOf("Album/Song.flac"), strings(list.getJSONArray("songs")))
        assertEquals(listOf("same.mp3"), strings(m.getJSONArray("likes")))
        val prints = app("prints", JSONObject().put("paths", JSONArray(listOf("same.mp3", "../x.mp3", "no.mp3")))).getJSONObject("prints")
        assertEquals(listOf("same.mp3"), prints.keys().asSequence().toList())
        assertEquals(32, prints.getString("same.mp3").length)
        assertEquals(503, call("POST", "/v1/app/manifest", "not json".toByteArray()).status)
    }

    @Test
    fun aSyncReadsTheNewFilesAndChangesPlaylists() {
        start()
        app("manifest")
        put("New/Deep/One (web).flac", "from the web".toByteArray()).let { assertEquals(it.body.toString(Charsets.UTF_8), 200, it.status) }
        assertEquals(409, put("Album/Song.flac", "other".toByteArray()).status)
        assertEquals(1, session.state.value.received)
        assertEquals(1, session.unread)
        assertFalse(session.state.value.done)
        val ops = JSONArray()
            .put(JSONObject().put("op", "create").put("name", "Web list").put("songs", JSONArray(listOf("New/Deep/One (web).flac"))))
            .put(JSONObject().put("op", "create").put("name", "drive").put("songs", JSONArray(listOf("same.mp3")))) // there already
            .put(JSONObject().put("op", "add").put("name", "Drive").put("songs", JSONArray(listOf("new/deep/one (web).flac"))))
            .put(JSONObject().put("op", "add").put("name", LIKED).put("songs", JSONArray(listOf("Album/Song.flac"))))
        app("apply", JSONObject().put("ops", ops).put("rescan", true))
        assertTrue(session.state.value.done)
        assertEquals(0, session.unread)
        assertEquals("", session.state.value.working)
        val names = library.playlists.value.associate { p -> p.name to p.songIds.map { library.song(it)!!.fileName } }
        assertEquals(mapOf("Drive" to listOf("Song.flac", "One (web).flac"), LIKED to listOf("same.mp3", "Song.flac"), "Web list" to listOf("One (web).flac")), names)
        assertEquals("Music/New/Deep", library.songs.value.first { it.fileName == "One (web).flac" }.dir)
        assertEquals("from the web", File(music, "New/Deep/One (web).flac").readText())
        assertEquals("the phone's song", String(call("GET", "/v1/file?path=Album/Song.flac").body))
    }

    @Test
    fun aFolderThatMayOnlyBeReadTakesNothing() {
        start(writable = false)
        assertFalse(session.state.value.writable)
        assertFalse(app("manifest").getBoolean("writable"))
        assertEquals(403, put("x.mp3", "x".toByteArray()).status)
        assertFalse(File(music, "x.mp3").exists())
    }

    /** Songs added one by one are copied from the phone only: no request of the computer changes a file or drops a song. */
    @Test
    fun songsAddedOneByOneCanOnlyBeRead() {
        val loose = Files.createTempDirectory("dreepy-singles").toFile()
        try {
            val first = File(loose, "a/Loose.flac").apply { parentFile!!.mkdirs(); writeText("the first") }
            val second = File(loose, "b/loose.flac").apply { parentFile!!.mkdirs(); writeText("the second one") }
            library.addSongs(listOf(Uri.fromFile(first), Uri.fromFile(second)))
            runBlocking { library.awaitIdle() }
            val singles = library.folders.value.single { it.single }
            val own = { library.songs.value.filter { it.folderId == singles.id } }
            val tree = SinglesTree(own, { uri -> File(uri.path!!).takeIf { it.isFile }?.let { FileNow(it.length(), it.lastModified()) } }) {
                File(it.path!!).inputStream()
            }
            session.start(tree, PhoneApp(library, singles.id, "phone-1", tree))
            assertFalse(session.state.value.writable)
            val m = app("manifest")
            assertFalse(m.getBoolean("writable"))
            val files = m.getJSONArray("files").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
                .associate { it.getString("path") to it.getLong("size") }
            assertEquals(mapOf("Loose.flac" to 9L, "loose (2).flac" to 14L), files)
            assertEquals("the second one", String(call("GET", "/v1/file?path=loose%20%282%29.flac").body))
            assertEquals(1, app("prints", JSONObject().put("paths", JSONArray(listOf("Loose.flac")))).getJSONObject("prints").length())
            assertEquals(403, put("Loose.flac", "over it".toByteArray(), replace = true).status)
            assertEquals(403, put("new.flac", "new".toByteArray()).status)
            second.delete()
            app("apply", JSONObject().put("rescan", true).put("ops", JSONArray().put(
                JSONObject().put("op", "create").put("name", "Loose ones").put("songs", JSONArray(listOf("Loose.flac"))),
            )))
            assertEquals(2, own().size) // one whose file is gone stays listed: the computer's request drops nothing
            assertEquals("the first", first.readText())
            assertEquals(1, library.playlists.value.single { it.name == "Loose ones" }.songIds.size)
            val root = tree.root()
            val file = tree.list(root)[0]
            for (change in listOf<() -> Unit>(
                { tree.delete(file) }, { tree.write(file) }, { tree.rename(root, file, "x.flac") }, { tree.create(root, "x.flac") }, { tree.mkdir(root, "x") },
            )) assertThrows(java.io.IOException::class.java) { change() }
        } finally {
            loose.deleteRecursively()
        }
    }

    @Test
    fun theCodeAndStopping() {
        start()
        val code = session.state.value.code
        assertEquals(401, call("GET", "/v1/hello", code = if (code == "000000") "000001" else "000000").status)
        session.stop()
        assertEquals("", session.state.value.address)
        start()
        assertEquals(200, call("GET", "/v1/hello").status)
    }

    @Test
    fun noWifi() {
        val none = SyncSession({ null })
        none.start(DiskTree(music), PhoneApp(library, folderId, "d", DiskTree(music)))
        assertEquals("This phone is not connected to Wi-Fi.", none.state.value.error)
        assertEquals("", none.state.value.address)
    }

    /** The website's own client and planning code against this phone (needs bun; skipped without). */
    @Test
    fun theWebsiteCanTalkToIt() {
        val bun = listOf(System.getProperty("user.home") + "/.bun/bin/bun", "/usr/local/bin/bun", "/usr/bin/bun").firstOrNull { File(it).canExecute() }
        assumeTrue(bun != null)
        val web = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "web/core/sync") }.first { it.isDirectory }
        start()
        val script = File.createTempFile("website-sync", ".ts")
        try {
            script.writeText(javaClass.getResource("/website-sync.ts")!!.readText())
            val p = ProcessBuilder(bun, script.path, web.path, session.state.value.address, session.state.value.code).redirectErrorStream(true).start()
            val out = p.inputStream.readBytes().toString(Charsets.UTF_8)
            assertTrue(out, p.waitFor(90, TimeUnit.SECONDS) && p.exitValue() == 0)
        } finally {
            script.delete()
        }
        assertEquals("from the web side", File(music, "New/web.mp3").readText())
        assertEquals("web's version!!!", File(music, "Album/Song (web).flac").readText())
        assertEquals("the phone's song", File(music, "Album/Song.flac").readText())
        val names = library.playlists.value.associate { p -> p.name to p.songIds.map { library.song(it)!!.fileName } }
        assertEquals(listOf("web.mp3"), names["Web list"])
        assertTrue(names.getValue(LIKED).containsAll(listOf("same.mp3", "web.mp3")))
    }
}
