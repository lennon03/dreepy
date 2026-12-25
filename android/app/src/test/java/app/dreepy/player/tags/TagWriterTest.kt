package app.dreepy.player.tags

import android.content.Context
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import app.dreepy.player.library.DiskSource
import app.dreepy.player.library.Entry
import app.dreepy.player.library.FakeIndex
import app.dreepy.player.library.Fixtures
import app.dreepy.player.library.LibraryImpl
import app.dreepy.player.library.Measurement
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The files on disk, with the ways a storage provider can fail. */
private class DiskFiles(private val source: DiskSource) : TagFiles {
    var writable = true
    /** A rename to this name throws. */
    var refuse: String? = null
    var garble = false
    private fun file(uri: String) = File(Uri.parse(uri).path!!)
    override fun canWrite(tree: String) = writable
    override fun list(tree: String, dir: String): List<Entry> = source.list(Uri.parse(tree), dir)
    override fun open(uri: String): InputStream = file(uri).inputStream()
    override fun create(tree: String, dir: String, name: String) =
        File(File(source.root, dir), name).also { check(it.createNewFile()) }.let { Uri.fromFile(it).toString() }
    override fun write(uri: String, from: File) {
        file(uri).writeBytes(if (garble) from.readBytes().copyOf(100) else from.readBytes())
    }
    override fun rename(uri: String, name: String): String {
        val to = File(file(uri).parentFile, name)
        if (name == refuse) throw IOException("no").also { refuse = null }
        check(!to.exists() && file(uri).renameTo(to))
        return Uri.fromFile(to).toString()
    }
    override fun delete(uri: String) = check(file(uri).delete())
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class TagWriterTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val tree = Uri.parse("content://test/tree/music")
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private lateinit var music: File
    private lateinit var source: DiskSource
    private lateinit var files: DiskFiles

    @Before
    fun setUp() {
        assumeTrue(Fixtures.able)
        music = Files.createTempDirectory("dreepy-tags").toFile()
        source = DiskSource(music)
        files = DiskFiles(source)
    }

    @After
    fun tearDown() {
        scope.cancel()
        if (::music.isInitialized) music.deleteRecursively()
    }

    private fun library() = LibraryImpl(context, scope, source, FakeIndex(), { 404 to "" }, "tags.db") { 1L }

    /** A library with one measured song. */
    private fun measured(vararg extra: String, name: String = "a.flac", channels: Int = 2): Pair<LibraryImpl, File> {
        val file = Fixtures.song(music, name, "-metadata", "title=Alpha", *extra, seconds = 2)
        val lib = library()
        lib.addFolder(tree)
        runBlocking {
            lib.awaitIdle()
            lib.saveMeasurement(lib.songs.value.single().id, Measurement(trackGainDb = -7.25, loudnessLufs = -10.75, peakDb = -0.5, channels = channels))
        }
        return lib to file
    }

    private fun writer(lib: LibraryImpl, on: Boolean = true) = TagWriter(context, scope, lib, files).also { it.setEnabled(on) }

    private fun names() = music.list()!!.sorted()

    @Test
    fun writesOnceAndTheSongPlaysAsBefore() = runBlocking {
        val (lib, file) = measured()
        val before = file.readBytes()
        val song = lib.songs.value.single()
        lib.saveWaveform(song.id, byteArrayOf(1, 2))

        val off = writer(lib, on = false)
        off.run()
        assertArrayEquals(before, file.readBytes())

        val w = writer(lib)
        w.run { setOf(song.id) } // it plays
        assertArrayEquals(before, file.readBytes())
        w.run()
        assertEquals(1, w.state.value.written)
        assertEquals(emptyList<String>(), w.state.value.left)
        assertFalse(before.contentEquals(file.readBytes()))
        assertEquals(listOf("a.flac"), names())
        val now = lib.songs.value.single()
        assertEquals(song.copy(size = file.length(), modified = file.lastModified()), now)
        assertEquals(emptyList<Any>(), lib.tagTargets())

        // a scan takes it for the same file: level, peak and waveform stay
        lib.rescan()
        lib.awaitIdle()
        assertEquals(now, lib.songs.value.single())
        assertEquals(2, lib.waveform(song.id)!!.size)

        // and read afresh, the file says the same
        lib.removeFolder(lib.folders.value.single().id)
        lib.addFolder(tree)
        lib.awaitIdle()
        val read = lib.songs.value.single()
        assertEquals(-7.25, read.trackGainDb!!, 0.01)
        assertEquals(-10.75, read.loudnessLufs!!, 0.01)
        assertEquals(-0.5, read.peakDb!!, 0.01)
    }

    @Test
    fun filesWithTagsMonoOrNoRightAreLeft() = runBlocking {
        val (lib, file) = measured("-metadata", "REPLAYGAIN_TRACK_PEAK=0.5")
        val before = file.readBytes()
        files.writable = false
        val w = writer(lib)
        w.run()
        assertArrayEquals(before, file.readBytes())
        assertEquals(listOf(tree.toString()), w.state.value.locked.map { it.uri })
        files.writable = true
        w.retry()
        w.run()
        assertArrayEquals(before, file.readBytes())
        assertTrue(w.state.value.left.single(), "already has ReplayGain" in w.state.value.left.single())
        assertEquals(emptyList<Any>(), lib.tagTargets())
    }

    @Test
    fun monoIsLeft() = runBlocking {
        val (lib, file) = measured(channels = 1)
        val before = file.readBytes()
        val w = writer(lib)
        w.run()
        assertArrayEquals(before, file.readBytes())
        assertTrue("stereo" in w.state.value.left.single())
    }

    @Test
    fun aFailureAnywhereLeavesTheSongAsItWas() = runBlocking {
        val (lib, file) = measured()
        val before = file.readBytes()
        val w = writer(lib)
        files.garble = true
        w.run()
        assertArrayEquals(before, file.readBytes())
        assertEquals(listOf("a.flac"), names())
        files.garble = false
        files.refuse = "a.flac" // the new file does not get the name: the old one takes it back
        w.retry()
        w.run()
        assertArrayEquals(before, file.readBytes())
        assertEquals(listOf("a.flac"), names())
        assertEquals(0, w.state.value.written)
        w.retry()
        w.run()
        assertEquals(1, w.state.value.written)
    }

    @Test
    fun aSwapCutShortIsUndoneAtTheNextStart() {
        val (lib, file) = measured()
        val before = file.readBytes()
        check(file.renameTo(File(music, "a.flac.dreepy-old")))
        File(music, "a.flac.dreepy-new").writeText("half")
        context.getSharedPreferences("tags", Context.MODE_PRIVATE).edit().putString("swap", "$tree\n\na.flac").commit()
        writer(lib).recover()
        assertArrayEquals(before, file.readBytes())
        assertEquals(listOf("a.flac"), names())
    }
}
