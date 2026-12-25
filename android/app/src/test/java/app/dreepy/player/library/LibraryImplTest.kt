package app.dreepy.player.library

import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException
import java.nio.file.Files

/** A folder on disk standing in for a picked tree; document ids are paths inside it ("" for the root). */
internal class DiskSource(val root: File) : MusicSource {
    var granted = false
    var released = false
    val opened = ArrayList<String>()
    val held = HashSet<String>()
    var room = 100
    override fun takeFile(uri: Uri) = held.size < room && held.add(uri.toString()).let { true }
    override fun releaseFile(uri: Uri) { held.remove(uri.toString()) }
    override fun stat(uri: Uri): Entry? = File(uri.path!!).takeIf { it.exists() }?.let { Entry("", uri.toString(), it.name, false, it.length(), it.lastModified()) }
    override fun take(tree: Uri): PickedFolder { granted = true; return PickedFolder("", "Music") }
    override fun release(tree: Uri) { released = true }
    override fun allowed(tree: Uri) = granted
    override fun uriOf(tree: Uri, id: String): Uri = Uri.fromFile(File(root, id))
    override fun list(tree: Uri, id: String): List<Entry> = (File(root, id).listFiles() ?: throw IOException("no folder")).sortedBy { it.name }.map {
        Entry(if (id.isEmpty()) it.name else "$id/${it.name}", Uri.fromFile(it).toString(), it.name, it.isDirectory, it.length(), it.lastModified())
    }
    override fun open(uri: Uri): ParcelFileDescriptor {
        synchronized(opened) { opened.add(uri.lastPathSegment!!) }
        return ParcelFileDescriptor.open(File(uri.path!!), ParcelFileDescriptor.MODE_READ_ONLY)
    }
}

internal class FakeIndex : SongIndex {
    var rows: List<IndexRow> = emptyList()
    var missing: String? = null
    override fun missingPermission() = missing
    override fun songs(tree: Uri, id: String, asked: Boolean) = IndexAnswer(rows, if (missing == null) "granted" else "denied")
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class LibraryImplTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val tree = Uri.parse("content://test/tree/music")
    private lateinit var music: File
    private lateinit var source: DiskSource
    private val index = FakeIndex()
    private var web: (String) -> Pair<Int, String> = { 404 to "" }
    private val asked = ArrayList<String>()
    private var clock = 1_000_000_000_000L
    private val scopes = ArrayList<CoroutineScope>()

    @Before
    fun setUp() {
        music = Files.createTempDirectory("dreepy-lib").toFile()
        source = DiskSource(music)
    }

    @After
    fun tearDown() {
        scopes.forEach { it.cancel() }
        music.deleteRecursively()
    }

    private fun library(): LibraryImpl {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default).also(scopes::add)
        return LibraryImpl(context, scope, source, index, { url -> asked.add(url); web(url) }, "test.db") { clock++ }
    }

    private fun LibraryImpl.idle() = runBlocking { awaitIdle() }

    private fun added(): LibraryImpl = library().also { it.addFolder(tree); it.idle() }

    private fun LibraryImpl.titled(title: String) = songs.value.single { it.title == title }

    private fun flac(path: String, title: String, vararg extra: String, picture: File? = null) =
        Fixtures.song(music, path, "-metadata", "title=$title", "-metadata", "artist=Band", "-metadata", "album=Record", *extra, picture = picture, seconds = 2)

    @Test
    fun scansAFolderAndKeepsIt() {
        assumeTrue(Fixtures.able)
        flac("a.flac", "Alpha", "-metadata", "REPLAYGAIN_TRACK_GAIN=-6.00 dB")
        flac("Sub/b.flac", "Beta")
        File(music, "notes.txt").writeText("x")
        File(music, "broken.flac").writeText("nothing")
        val lib = added()
        assertEquals(listOf(Folder(1, "Music", tree.toString())), lib.folders.value)
        assertEquals(3, lib.songs.value.size)
        val a = lib.titled("Alpha")
        assertEquals("Music", a.dir)
        assertEquals("Music/Sub", lib.titled("Beta").dir)
        assertEquals(-6.0, a.trackGainDb!!, 1e-9)
        assertEquals(44100, a.sampleRate)
        assertEquals(16, a.bits)
        assertEquals(2, a.channels)
        assertEquals("flac", a.format)
        assertEquals(false, a.unread)
        assertEquals(a, lib.song(a.id))
        assertEquals(false, lib.scan.value.running)
        assertEquals(3, lib.scan.value.done)
        assertTrue(lib.scanReport.value.any { it == "Files found: 3 (3 new)" })

        // opened again: the same, without a file read
        source.opened.clear()
        val again = library()
        again.idle()
        assertEquals(lib.songs.value, again.songs.value)
        assertEquals(lib.scanReport.value, again.scanReport.value)
    }

    @Test
    fun rescanReadsOnlyWhatChanged() {
        assumeTrue(Fixtures.able)
        val a = flac("a.flac", "Alpha")
        flac("b.flac", "Beta")
        val lib = added()
        val alpha = lib.titled("Alpha")
        runBlocking {
            lib.recordPlay(alpha.id)
            lib.saveWaveform(alpha.id, byteArrayOf(1, 2))
        }
        source.opened.clear()
        lib.rescan()
        lib.idle()
        assertEquals(emptyList<String>(), source.opened)

        flac("a.flac", "Alpha again")
        a.setLastModified(a.lastModified() + 5000)
        File(music, "b.flac").delete()
        flac("c.flac", "Gamma")
        clock += 120_000
        lib.rescan()
        lib.idle()
        assertEquals(listOf("Alpha again", "Gamma"), lib.songs.value.map { it.title }.sorted())
        val changed = lib.titled("Alpha again")
        assertEquals(alpha.id, changed.id)
        assertEquals(1, changed.plays)
        assertEquals(alpha.addedAt, changed.addedAt)
        assertNull(runBlocking { lib.waveform(alpha.id) })
    }

    @Test
    fun theMediaIndexTitlesNewSongsBeforeTheyAreRead() {
        // nothing can read these: what the index said stays
        File(music, "one.mp3").writeText("x".repeat(100))
        File(music, "two.mp3").writeText("y".repeat(50))
        index.rows = listOf(
            IndexRow("ONE.mp3", 100, "Indexed", "<unknown>", "Band", "Disc", 2003, 1999, 61_000),
            IndexRow("two.mp3", 999, "Stale"),
        )
        val lib = added()
        val one = lib.songs.value.single { it.fileName == "one.mp3" }
        assertEquals("two", lib.songs.value.single { it.fileName == "two.mp3" }.title)
        assertTrue(lib.scanReport.value.any { it == "In Android's media index: 1 matched of 2 new (2 indexed in this folder)" })
        // (Robolectric's own retriever reads anything, so these files may count as read)
        if (one.unread) {
            assertEquals("Indexed", one.title)
            assertEquals("Band", one.artist)
            assertEquals(3, one.trackNo)
            assertEquals(2, one.discNo)
            assertEquals(61.0, one.durationSec, 0.0)
        }
    }

    @Test
    fun aScanCutShortIsFinishedAtTheNextStart() {
        assumeTrue(Fixtures.able)
        flac("a.flac", "Alpha")
        val lib = added()
        scopes.forEach { it.cancel() }
        // as a closed app would leave it: one song listed by name only
        LibraryDb(context, "test.db").use { db ->
            val row = db.songs().single()
            row.unread = true
            row.title = "a"
            row.size = 0
            db.put(row)
        }
        val again = library()
        again.idle()
        assertEquals(listOf("Alpha"), again.songs.value.map { it.title })
        assertEquals(lib.songs.value.single().id, again.songs.value.single().id)
    }

    @Test
    fun ensureReadReadsASongListedByName() = runBlocking {
        assumeTrue(Fixtures.able)
        flac("a.flac", "Alpha")
        val lib = added()
        lib.awaitIdle()
        scopes.forEach { it.cancel() }
        LibraryDb(context, "test.db").use { db -> db.put(db.songs().single().apply { unread = true; unreadable = true; title = "a" }) }
        val again = library()
        again.awaitIdle()
        val listed = again.songs.value.single()
        assertEquals(true, listed.unread)
        val read = again.ensureRead(listed.id)!!
        assertEquals("Alpha", read.title)
        assertEquals(false, read.unread)
        assertEquals(read, again.song(listed.id))
        assertNull(again.ensureRead(99))
    }

    @Test
    fun playlistsLikedPlaysAndMeasurements() = runBlocking {
        assumeTrue(Fixtures.able)
        flac("a.flac", "Alpha")
        flac("b.flac", "Beta")
        val lib = added()
        val (a, b) = lib.songs.value.map { it.id }
        val p = lib.createPlaylist("Mix")
        lib.setPlaylistSongs(p.id, listOf(b, a, 999))
        lib.renamePlaylist(p.id, "Mixed")
        assertEquals(listOf(Playlist(p.id, "Mixed", listOf(b, a))), lib.playlists.value)
        lib.toggleLiked(listOf(a))
        lib.toggleLiked(listOf(a, b))
        assertEquals(listOf(a, b), lib.playlists.value.single { it.name == LIKED }.songIds)
        lib.toggleLiked(listOf(a, b))
        assertEquals(emptyList<Long>(), lib.playlists.value.single { it.name == LIKED }.songIds)

        lib.recordPlay(a)
        lib.recordPlay(a)
        assertEquals(2, lib.song(a)!!.plays)
        assertNotNull(lib.song(a)!!.playedAt)

        lib.saveMeasurement(a, Measurement(trackGainDb = -5.0, loudnessLufs = -13.0, peakDb = -0.5))
        lib.saveMeasurement(a, Measurement(trackGainDb = 3.0, peakDb = -0.4))
        assertEquals(-5.0, lib.song(a)!!.trackGainDb!!, 0.0)
        assertEquals(-0.4, lib.song(a)!!.peakDb!!, 0.0)
        assertEquals(-13.0, lib.song(a)!!.loudnessLufs!!, 0.0)

        lib.saveLoudnessProfile(b, """{"maxTruePeakDb":-2.0}""")
        assertEquals("""{"maxTruePeakDb":-2.0}""", lib.loudnessProfile(b))
        assertEquals(-1.95, lib.song(b)!!.peakDb!!, 1e-9)
        lib.saveWaveform(b, byteArrayOf(4, 5))
        assertEquals(listOf<Byte>(4, 5), lib.waveform(b)!!.toList())

        lib.deletePlaylist(p.id)
        assertEquals(listOf(LIKED), lib.playlists.value.map { it.name })
        lib.toggleLiked(listOf(a))
        lib.removeFolder(1)
        lib.awaitIdle()
        assertEquals(emptyList<Song>(), lib.songs.value)
        assertEquals(emptyList<Folder>(), lib.folders.value)
        assertEquals(emptyList<Long>(), lib.playlists.value.single().songIds)
        assertNull(lib.song(a))
        assertTrue(source.released)
    }

    @Test
    fun coversComeFromTheSongElseItsFolder() = runBlocking {
        assumeTrue(Fixtures.able)
        val pics = Files.createTempDirectory("dreepy-pic").toFile()
        val pic = Fixtures.picture(pics)
        flac("a/inside.flac", "Inside", picture = pic)
        flac("b/beside.flac", "Beside")
        pic.copyTo(File(music, "b/folder.jpg"))
        flac("c/none.flac", "None")
        val lib = added()
        for (title in listOf("Inside", "Beside")) {
            val song = lib.titled(title)
            assertTrue(song.hasArt)
            assertEquals(title, 256, lib.cover(song, 256)!!.width)
            assertEquals(96, lib.cover(song, 90)!!.width)
        }
        val none = lib.titled("None")
        assertEquals(false, none.hasArt)
        assertNull(lib.cover(none, 96))
        pics.deleteRecursively()
        Unit
    }

    @Test
    fun lyricsFromTheFileBesideThenTheTagsThenTheWeb() = runBlocking {
        assumeTrue(Fixtures.able)
        flac("a.flac", "Alpha", "-metadata", "lyrics=inside")
        File(music, "a.lrc").writeText("[00:01.00]beside")
        flac("b.flac", "Beta", "-metadata", "lyrics=inside")
        flac("c.flac", "Gamma")
        val lib = added()
        assertEquals("beside", lib.lyrics(lib.titled("Alpha"), true)!!.lines.single().text)
        assertEquals("inside", lib.lyrics(lib.titled("Beta"), false)!!.lines.single().text)
        assertEquals(0, asked.size)

        val gamma = lib.titled("Gamma")
        assertNull(lib.lyrics(gamma, false))
        assertNull(lib.lyrics(gamma, true))
        assertEquals(2, asked.size) // the exact question, then the search
        assertNull(lib.lyrics(gamma, true)) // not asked again for a week
        assertEquals(2, asked.size)
        clock += 8 * 24 * 3600_000L
        web = { url -> if ("/api/get?" in url) 200 to """{"syncedLyrics":"[00:02.00]from the web","duration":2}""" else 404 to "" }
        val got = lib.lyrics(gamma, true)!!
        assertEquals("web", got.source)
        assertEquals("from the web", got.lines.single().text)
        assertEquals("https://lrclib.net/api/get?track_name=Gamma&artist_name=Band&album_name=Record&duration=2", asked[2])

        // an unreachable lrclib.net keeps the plain lyrics a file has
        web = { throw IOException("offline") }
        assertEquals("inside", lib.lyrics(lib.titled("Beta"), true)!!.lines.single().text)
    }

    @Test
    fun cachedRomajiGetsAnotherLookAndTheFilesOwnStay() = runBlocking {
        assumeTrue(Fixtures.able)
        flac("c.flac", "Gamma")
        flac("d.flac", "Delta", "-metadata", "lyrics=ファイルのなかのことば")
        val lib = added()
        val romaji = "[00:01.00]aoi tsukue no ue ni chiisana kagi wo oita"
        val japanese = "[00:01.00]あおいつくえのうえに"
        fun answer(text: String): (String) -> Pair<Int, String> =
            { url -> if ("/api/get?" in url) 200 to """{"syncedLyrics":"$text","duration":2}""" else 200 to "[]" }
        web = answer(romaji)
        assertTrue(lib.lyrics(lib.titled("Gamma"), true)!!.lines.single().text.startsWith("aoi"))
        // the file's Japanese is not replaced by romaji, timed or not
        assertEquals("file", lib.lyrics(lib.titled("Delta"), true)!!.source)

        // as an older version of the app kept it: without the mark
        LibraryDb(context, "test.db").use { it.deleteBlobs(lib.titled("Gamma").id) }
        web = answer(japanese)
        assertEquals("あおいつくえのうえに", lib.lyrics(lib.titled("Gamma"), true)!!.lines.single().text)
        val before = asked.size
        lib.lyrics(lib.titled("Gamma"), true)
        assertEquals(before, asked.size)
    }

    @Test
    fun songsAddedOneByOneAreListedKeptAndRemoved() {
        assumeTrue(Fixtures.able)
        val one = flac("loose/one.flac", "One")
        val two = flac("other/two.flac", "Two")
        val notes = File(music, "notes.pdf").also { it.writeText("x") }
        val library = library()
        library.addSongs(listOf(Uri.fromFile(one), Uri.fromFile(two), Uri.fromFile(notes)))
        library.idle()
        val folder = library.folders.value.single()
        assertTrue(folder.single)
        assertEquals("Added songs", folder.name)
        assertEquals(listOf("One", "Two"), library.songs.value.map { it.title }.sorted())
        assertEquals("Added songs", library.titled("One").dir)
        assertEquals("one.flac", library.titled("One").fileName)
        assertTrue(library.songs.value.none { it.unread })
        assertEquals(2, source.held.size)
        assertTrue(library.scan.value.error!!.contains("notes.pdf"))

        // again: nothing twice, and they are there after a restart
        library.addSongs(listOf(Uri.fromFile(one)))
        library.idle()
        assertEquals(2, library.songs.value.size)
        val again = library()
        again.idle()
        assertEquals(2, again.songs.value.size)
        assertTrue(again.folders.value.single().single)

        // a file that is gone leaves on a rescan, with its permission
        two.delete()
        again.rescan()
        again.idle()
        assertEquals(listOf("One"), again.songs.value.map { it.title })
        assertEquals(setOf(Uri.fromFile(one).toString()), source.held)

        again.removeFolder(again.folders.value.single().id)
        again.idle()
        assertTrue(again.songs.value.isEmpty())
        assertTrue(source.held.isEmpty())
        assertTrue(one.exists())
    }

    @Test
    fun noMoreSongsAreTakenThanAndroidAllows() {
        assumeTrue(Fixtures.able)
        val files = (1..3).map { Uri.fromFile(flac("s$it.flac", "S$it")) }
        source.room = 2
        val library = library()
        library.addSongs(files)
        library.idle()
        assertEquals(2, library.songs.value.size)
        assertTrue(library.scan.value.error!!.startsWith("1 not added"))
    }
}
