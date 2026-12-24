package app.dreepy.player.library

import app.dreepy.player.media.Source
import app.dreepy.player.media.Tags
import org.junit.AfterClass
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.BeforeClass
import org.junit.Test
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.file.Files

/**
 * media/Tags.java and the library's own readers on files made with ffmpeg: what web/android/tags.java.test.ts checks, against
 * the values the files were made with (there is no web reader on the JVM).
 */
class TagsTest {
    companion object {
        private lateinit var dir: File
        private val files = listOf("a.flac", "picture.flac", "ref.flac", "v23.mp3", "v24.mp3", "vbr.mp3", "cbr-headerless.mp3", "picture.mp3", "fast.m4a", "plain.m4a", "picture.m4a", "a.ogg", "a.opus", "a.wav", "bare.flac")

        @BeforeClass
        @JvmStatic
        fun make() {
            if (!Fixtures.able) return
            dir = Files.createTempDirectory("dreepy-tags").toFile()
            val pic = Fixtures.picture(dir)
            fun song(name: String, vararg args: String, picture: File? = null) = Fixtures.song(dir, name, *args, picture = picture)
            song("a.flac", *Fixtures.meta())
            song("picture.flac", *Fixtures.meta(), picture = pic)
            song("ref.flac", *Fixtures.meta(mapOf("REPLAYGAIN_REFERENCE_LOUDNESS" to "-23 LUFS")))
            song("v23.mp3", "-id3v2_version", "3", *Fixtures.meta())
            song("v24.mp3", "-id3v2_version", "4", *Fixtures.meta())
            song("vbr.mp3", "-q:a", "6", *Fixtures.meta())
            song("cbr-headerless.mp3", "-b:a", "128k", "-write_xing", "0", *Fixtures.meta())
            song("picture.mp3", *Fixtures.meta(), picture = pic)
            song("fast.m4a", "-movflags", "+faststart", *Fixtures.meta())
            song("plain.m4a", *Fixtures.meta())
            song("picture.m4a", *Fixtures.meta(), picture = pic)
            song("a.ogg", *Fixtures.meta())
            song("a.opus", *Fixtures.meta(mapOf("R128_TRACK_GAIN" to "-2304")))
            song("a.wav", *Fixtures.meta())
            song("bare.flac")
            Fixtures.freeform(File(dir, "plain.m4a"), "replaygain_track_gain", "-9.12 dB")
        }

        @AfterClass
        @JvmStatic
        fun clean() {
            if (Fixtures.able) dir.deleteRecursively()
        }
    }

    private fun <T> with(name: String, block: (Source) -> T): T = RandomAccessFile(File(dir, name), "r").use { block(Source(it.channel)) }

    private fun read(name: String, picture: Boolean = false): Tags? = with(name) { Tags.read(it, extensionOf(name), picture) }

    @Test
    fun theTagReaderReadsWhatWasWritten() {
        assumeTrue(Fixtures.able)
        for (name in files) {
            val ext = extensionOf(name)
            val t = read(name)
            assertNotNull(name, t)
            assertEquals("$name length", 12.0, t!!.duration, 0.1)
            assertEquals("$name channels", 2, t.channels)
            if (name == "bare.flac" || name == "a.wav") continue
            val tags = tagsOf(RawTags(t.title, t.artist, t.albumArtist, t.album, t.track, t.disc, t.date, t.genre, t.composer, t.duration, t.channels, t.codec, t.picture, gains = t.extra.map { it[0] to it[1] }), "title", ext)
            assertEquals("$name title", "Żółć – 漢字 title", tags.title)
            assertEquals("$name artist", "AC Someone", tags.artist)
            assertEquals("$name album artist", "Various", tags.albumArtist)
            assertEquals("$name album", "An Album", tags.album)
            assertEquals("$name track", 3, tags.trackNo)
            assertEquals("$name disc", 2, tags.discNo)
            assertEquals("$name year", 2019, tags.year)
            assertEquals("$name genre", "Rock", tags.genre)
            assertEquals("$name composer", "Some Writer", tags.composer)
            assertEquals("$name picture", name.startsWith("picture"), tags.hasPicture)
        }
    }

    @Test
    fun replayGainAndR128() {
        assumeTrue(Fixtures.able)
        fun tags(name: String) = read(name)!!.let { t -> tagsOf(RawTags(codec = t.codec, gains = t.extra.map { it[0] to it[1] }), "x", extensionOf(name)) }
        for (name in listOf("a.flac", "v23.mp3", "v24.mp3", "a.ogg")) {
            assertEquals(name, -9.12, tags(name).trackGainDb!!, 1e-9)
            assertEquals(name, -8.5, tags(name).albumGainDb!!, 1e-9)
            assertEquals(name, 0.987, tags(name).trackPeak!!, 1e-9)
        }
        assertEquals(-4.12, tags("ref.flac").trackGainDb!!, 1e-9)
        assertEquals(-9.12, tags("plain.m4a").trackGainDb!!, 1e-9)
        assertNull(tags("bare.flac").trackGainDb)
    }

    @Test
    fun theEmbeddedPictureIsFoundWhenAskedFor() {
        assumeTrue(Fixtures.able)
        val size = File(dir, "pic.jpg").length().toInt()
        for (name in listOf("picture.flac", "picture.mp3", "picture.m4a")) assertEquals(name, size, read(name, true)!!.pictureData!!.size)
        assertNull(read("a.flac", true)!!.pictureData)
    }

    @Test
    fun whatItCannotReadThrowsOrIsNull() {
        assumeTrue(Fixtures.able)
        File(dir, "junk.flac").writeText("fLaC not really")
        File(dir, "junk.m4a").writeBytes(ByteArray(200))
        File(dir, "raw.ec3").writeBytes(byteArrayOf(0x0b, 0x77, 0, 0))
        for (name in listOf("junk.flac", "junk.m4a", "raw.ec3")) {
            val got = try { read(name) } catch (e: IOException) { null } catch (e: RuntimeException) { null }
            assertNull(name, got)
        }
    }

    @Test
    fun rateAndBits() {
        assumeTrue(Fixtures.able)
        fun format(name: String) = with(name) { probeFormat(it, extensionOf(name)) }
        Fixtures.song(dir, "hi.flac", "-ar", "96000", "-sample_fmt", "s32", "-bits_per_raw_sample", "24", seconds = 1)
        Fixtures.song(dir, "alac.m4a", "-c:a", "alac", "-ar", "96000", "-sample_fmt", "s32p", seconds = 1)
        assertEquals(Format(96000, 24), format("hi.flac"))
        assertEquals(Format(96000, 24), format("alac.m4a"))
        assertEquals(Format(44100, 16), format("a.flac"))
        assertEquals(Format(44100, 16), format("a.wav"))
        assertEquals(Format(44100), format("v24.mp3"))
        assertEquals(Format(44100), format("a.ogg"))
        assertEquals(Format(48000), format("a.opus"))
        assertEquals(Format(44100), format("fast.m4a"))
    }

    @Test
    fun lyricsInsideTheFile() {
        assumeTrue(Fixtures.able)
        val text = "[00:01.00]Hi\n[00:02.00]There"
        for (name in listOf("l.flac", "l.ogg", "l.opus", "l.m4a")) {
            Fixtures.song(dir, name, "-metadata", "lyrics=$text", seconds = 1)
            val got = embeddedLyrics(with(name) { probeLyrics(it, extensionOf(name)) })
            assertEquals(name, listOf(LyricLine(1.0, "Hi"), LyricLine(2.0, "There")), got?.lines)
        }
        fun mp3(name: String, id: String, body: ByteArray): Lyrics? {
            Fixtures.id3(Fixtures.song(dir, name, "-id3v2_version", "0", seconds = 1), id, body)
            return embeddedLyrics(with(name) { probeLyrics(it, "mp3") })
        }
        // encoding, language, (SYLT: time format and kind,) an empty description, then the text
        val uslt = mp3("u.mp3", "USLT", byteArrayOf(0) + "eng".toByteArray() + byteArrayOf(0) + text.toByteArray())
        assertEquals(listOf(LyricLine(1.0, "Hi"), LyricLine(2.0, "There")), uslt?.lines)
        fun line(t: String, ms: Int) = t.toByteArray() + byteArrayOf(0, 0, 0, (ms shr 8).toByte(), ms.toByte())
        val sylt = mp3("s.mp3", "SYLT", byteArrayOf(0) + "eng".toByteArray() + byteArrayOf(2, 1, 0) + line("Hi", 1500) + line("There", 2500))
        assertEquals(listOf(LyricLine(1.5, "Hi"), LyricLine(2.5, "There")), sylt?.lines)
        assertNull(embeddedLyrics(with("a.flac") { probeLyrics(it, "flac") }))
    }

    @Test
    fun matroskaAndWebm() {
        assumeTrue(Fixtures.able)
        Fixtures.song(dir, "a.webm", "-c:a", "libopus", *Fixtures.meta(), seconds = 3)
        val r = with("a.webm") { Matroska.read(it, false) }!!
        val t = tagsOf(r.tags, "x", "webm")
        assertEquals("Żółć – 漢字 title", t.title)
        assertEquals("AC Someone", t.artist)
        assertEquals(3.0, t.durationSec, 0.1)
        assertEquals(2, t.channels)
        assertEquals(-9.12, t.trackGainDb!!, 1e-9)
        Fixtures.song(dir, "atmos.webm", "-c:a", "eac3", "-f", "matroska", seconds = 1)
        assertTrue(tagsOf(with("atmos.webm") { Matroska.read(it, false) }!!.tags, "x", "webm").spatial)
    }

    @Test
    fun rawEac3() {
        assumeTrue(Fixtures.able)
        Fixtures.song(dir, "a.ec3", "-c:a", "eac3", "-f", "eac3", seconds = 3)
        val t = with("a.ec3") { eac3Tags(it) }!!
        assertEquals(3.0, t.durationSec, 0.05)
        assertEquals(44100, t.sampleRate)
        assertNull(with("a.flac") { eac3Tags(it) })
    }
}
