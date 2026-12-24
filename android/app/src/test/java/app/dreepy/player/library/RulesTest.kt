package app.dreepy.player.library

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** shared/lyrics.test.ts, the play counting part of shared/library.test.ts, and the tag rules. */
class RulesTest {
    @Test
    fun lrcTagsRepeatedLinesWordTimesAndOffset() {
        val l = parseLyrics("[ar:Someone]\r\n[offset:500]\r\n[00:10.50][01:00.5]Chorus\r\n[00:05]<00:05.10>First <00:05.90>line\r\n[00:20.250]\r\nno time here", "file")!!
        assertTrue(l.synced)
        assertEquals(listOf(LyricLine(4.5, "First line"), LyricLine(10.0, "Chorus"), LyricLine(19.75, ""), LyricLine(60.0, "Chorus")), l.lines)
    }

    @Test
    fun plainTextKeepsBlankLinesAndEmptyIsNothing() {
        assertEquals(
            Lyrics(listOf(LyricLine(null, "One"), LyricLine(null, ""), LyricLine(null, "Two")), false, "web"),
            parseLyrics("\nOne\n\nTwo\n", "web"),
        )
        assertNull(parseLyrics(" \n", "file"))
    }

    @Test
    fun lineAtFindsTheLastStarted() {
        val lines = parseLyrics("[00:01]a\n[00:02]b", "file")!!.lines
        assertEquals(listOf(-1, 0, 0, 1, 1), listOf(0.0, 1.0, 1.9, 2.0, 99.0).map { lineAt(lines, it) })
    }

    @Test
    fun embeddedTimesWinOverPlainText() {
        assertEquals(
            Lyrics(listOf(LyricLine(1.5, "Hi")), true, "file"),
            embeddedLyrics(listOf(EmbeddedText("Plain"), EmbeddedText(synced = listOf(1500L to "Hi")))),
        )
        assertEquals(true, embeddedLyrics(listOf(EmbeddedText("[00:01.00]Hi")))?.synced)
        assertNull(embeddedLyrics(emptyList()))
    }

    @Test
    fun aPlayCountsAfterHalfASongHeardNotAfterASeek() {
        var s: PlayCounting.Listen? = null
        var plays = 0
        var at = 0L
        fun look(pos: Int, step: Long = 1000, id: Long = 1) {
            at += step
            val r = PlayCounting.listen(s, PlayCounting.Sample(id, pos.toDouble(), at, true, 100.0))
            s = r.state
            if (r.played) plays++
        }
        look(0); look(1); look(90) // the jump is not heard
        for (p in 91..99) look(p)
        assertEquals(0, plays)
        for (p in 10..60) look(p)
        assertEquals(1, plays)
        look(99); look(0) // repeat one
        for (p in 1..55) look(p)
        assertEquals(2, plays)
        assertEquals(50.0, PlayCounting.playAfter(100.0), 0.0)
        assertEquals(240.0, PlayCounting.playAfter(3600.0), 0.0)
    }

    @Test
    fun aCompressedCopyBringsItsMeasuredLoudness() {
        val both = tagsOf(RawTags(gains = listOf("DREEPY_LOUDNESS_LUFS" to "-9.5", "DREEPY_PEAK_DB" to "-0.2")), "f", "opus")
        assertEquals(-9.5, both.loudnessLufs!!, 0.0)
        assertEquals(-0.2, both.truePeakDb!!, 0.0)
        val one = tagsOf(RawTags(gains = listOf("DREEPY_LOUDNESS_LUFS" to "-9.5")), "f", "opus")
        assertEquals(null, one.loudnessLufs)
    }

    @Test
    fun tagGainsMoveToTheReferenceAndR128Converts() {
        val t = tagsOf(RawTags(gains = listOf("REPLAYGAIN_TRACK_GAIN" to "-9.12 dB", "REPLAYGAIN_REFERENCE_LOUDNESS" to "-23 LUFS")), "file", "flac")
        assertEquals(-4.12, t.trackGainDb!!, 1e-9)
        assertEquals("file", t.title)
        assertEquals("Unknown Artist", t.albumArtist)
        assertEquals("Unknown Album", t.album)
        val r = tagsOf(RawTags(albumArtist = "Band", track = "3/12", date = "2019-05-04", gains = listOf("R128_TRACK_GAIN" to "-2304")), "f", "opus")
        assertEquals(-4.0, r.trackGainDb!!, 1e-9)
        assertEquals("Band", r.artist)
        assertEquals(3, r.trackNo)
        assertEquals(2019, r.year)
        assertTrue(tagsOf(RawTags(), "f", "ec3").spatial)
        assertTrue(tagsOf(RawTags(codec = "E-AC-3"), "f", "m4a").spatial)
    }

    @Test
    fun cappedGainAndKnownPeak() {
        assertTrue(isGainCapped(6.02, 0.5))
        assertEquals(false, isGainCapped(3.0, 0.5))
        // the tags' peak with the margin, only while the gain is the tags' and the song has at most two channels
        assertEquals(-3.02, knownPeakDb(null, null, false, 2, false, -1.0, 0.5)!!, 1e-9)
        assertNull(knownPeakDb(null, null, false, 6, false, -1.0, 0.5))
        assertNull(knownPeakDb(null, null, false, 2, true, -1.0, 0.5))
        assertEquals(-1.0, knownPeakDb(-1.0, null, true, 6, true, -1.0, 0.5)!!, 0.0)
        assertEquals(-0.95, knownPeakDb(null, -1.0, false, 2, true, null, null)!!, 1e-9)
    }

    @Test
    fun coversAreRanked() {
        assertEquals(0, coverRank("Cover.JPG"))
        assertTrue(coverRank("cover.png") < coverRank("folder.jpg"))
        assertEquals(-1, coverRank("photo.jpg"))
        assertEquals(listOf(96, 256, 512, 1024, 1024), listOf(96, 256, 600, 900, 4000).map { coverSize(it) })
    }
}
