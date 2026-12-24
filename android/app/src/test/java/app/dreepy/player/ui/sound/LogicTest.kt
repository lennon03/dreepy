package app.dreepy.player.ui.sound

import app.dreepy.core.LevelRange
import app.dreepy.core.Marker
import app.dreepy.core.Settings
import app.dreepy.core.VolumeGroup
import app.dreepy.core.defaultSettings
import app.dreepy.core.fullAtDb
import app.dreepy.core.levelPercent
import kotlin.math.abs
import kotlin.math.roundToInt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ported from web/eq/fullAt.test.ts and graphScale.test.ts. */
class FullAtTest {
    private val s: Settings = defaultSettings(100.0).let {
        it.copy(
            markers = listOf(Marker("lo", "Lo", 50.0), Marker("mid", "Mid", 68.0), Marker("hi", "Hi", 80.0)),
            gear = it.gear.copy(flatAtMarker = null, flatAtDb = 80.0),
        )
    }

    private fun group(change: VolumeGroup.() -> VolumeGroup = { this }) = s.groups[0].copy(fullAtDb = 18.0, fullAtMarker = null, fullAtLevelDb = null).change()

    @Test
    fun everySavedKindReadsAsTheSameLevel() {
        val cases = listOf(
            Triple(group { copy(fullAtMarker = "mid") }, 68.0, "mid"),
            Triple(group { copy(fullAtMarker = "hi") }, 62.0, null), // no longer below flat: the distance
            Triple(group { copy(fullAtMarker = "gone") }, 62.0, null),
            Triple(group { copy(fullAtLevelDb = 41.25) }, 41.25, null),
            Triple(group { copy(fullAtLevelDb = 90.0) }, 62.0, null),
            Triple(group { copy(fullAtDb = 30.0) }, 50.0, null),
        )
        for ((g, level, mark) in cases) {
            assertEquals(level, fullLevelOf(g, s), 1e-9)
            assertEquals(mark, fullMarkOf(g, s)?.id)
        }
    }

    @Test
    fun pickingAValueWritesTheSameOneBack() {
        for (level in listOf(41.25, 62.0, 66.5, 51.07)) {
            val g = setFullLevel(group { copy(fullAtMarker = "mid") }, level)
            assertEquals(level, g.fullAtLevelDb!!, 1e-9)
            assertNull(g.fullAtMarker)
            assertEquals(level, fullLevelOf(g, s), 1e-9)
        }
        val g = setFullMark(group { copy(fullAtLevelDb = 55.0) }, "mid", s)
        assertEquals("mid", g.fullAtMarker)
        assertNull(g.fullAtLevelDb)
        assertEquals(12.0, g.fullAtDb, 1e-9)
        assertEquals(12.0, fullAtDb(g, s), 1e-9)
        // tied to the marker: it follows it
        val moved = s.copy(markers = s.markers.map { if (it.id == "mid") it.copy(db = 70.0) else it })
        assertEquals(70.0, fullLevelOf(g, moved), 1e-9)
    }

    @Test
    fun everyWholePercentShowsAgainAsItself() {
        val range = LevelRange(68.0, 80.0)
        for (p in -50 until 100) {
            val g = setFullLevel(group(), range.minDb + (p / 100.0) * (range.maxDb - range.minDb))
            assertEquals(p, levelPercent(fullLevelOf(g, s), range).roundToInt())
        }
    }

    @Test
    fun aDragSnapsLightlyAKeyStepsOnAndOff() {
        val marks = listOf(MarkAt("a", 0.0), MarkAt("b", 33.3), MarkAt("c", 60.0))
        assertEquals("c", snapMark(50.0, 58.5, marks, false))
        assertNull(snapMark(50.0, 57.0, marks, false))
        assertNull(snapMark(32.0, 33.0, marks, true))
        assertEquals("b", snapMark(33.0, 34.0, marks, true))
        assertNull(snapMark(33.3, 34.0, marks, true))
        assertEquals("b", snapMark(34.0, 33.0, marks, true))
        assertNull(snapMark(60.0, 61.0, marks, true))
        assertNull(snapMark(60.0, 59.0, marks, true))
        assertEquals("c", snapMark(61.0, 60.0, marks, true))
        assertEquals("c", snapMark(70.0, 20.0, marks, true))
    }

    @Test
    fun removingAMarkerKeepsTheSound() {
        val start = s.copy(groups = s.groups.map { it.copy(fullAtMarker = "mid", fullAtLevelDb = null) })
        val next = setMarkers(start, start.markers.filter { it.id != "mid" })
        assertTrue(next.groups.all { it.fullAtMarker == null && abs(it.fullAtLevelDb!! - 68.0) < 1e-9 })
    }
}

class GraphScaleTest {
    @Test
    fun zeroToTwelveWhateverTheBoostUpToTwelve() {
        for (v in listOf(listOf(), listOf(0.0), listOf(0.3), listOf(6.0, 9.7), listOf(12.0), listOf(12.04))) {
            assertEquals(DbScale(0.0, 12.0, 3.0), dbScale(v))
        }
    }

    @Test
    fun stepsUpOnlyWhenNeeded() {
        assertEquals(15.0, dbScale(listOf(12.1)).top, 0.0)
        assertEquals(20.0, dbScale(listOf(15.1)).top, 0.0)
        assertEquals(30.0, dbScale(listOf(20.1)).top, 0.0)
        assertEquals(40.0, dbScale(listOf(30.1)).top, 0.0)
        assertEquals(listOf(5.0, 5.0, 10.0), listOf(14.0, 20.0, 25.0).map { dbScale(listOf(it)).step })
    }

    @Test
    fun belowZeroOnlyForCuts() {
        assertEquals(0.0, dbScale(listOf(6.0, -0.01)).low, 0.0)
        assertEquals(-3.0, dbScale(listOf(6.0, -2.0)).low, 0.0)
        assertEquals(-3.0, dbScale(listOf(6.0, -3.0)).low, 0.0)
        assertEquals(-6.0, dbScale(listOf(6.0, -3.5)).low, 0.0)
        assertEquals(-5.0, dbScale(listOf(14.0, -1.0)).low, 0.0)
    }

    private fun marks(at: List<Int>, name: String = "Name") = at.mapIndexed { i, a -> NameMark("$name $i", a.toFloat()) }

    @Test
    fun namesOnOneRowWhenApart() {
        val n = fitNames(marks(listOf(34, 300, 600, 950)), 0, 26f, 974f, 24)
        assertEquals(listOf(0 to 0, 1 to 0, 2 to 0, 3 to 0), n.map { it.i to it.row })
    }

    @Test
    fun twoRowsAtMostAndTheCurrentAlwaysShows() {
        val at = listOf(40, 60, 80, 100, 120, 140, 160, 180)
        for (cur in at.indices) {
            val n = fitNames(marks(at, "A rather long name"), cur, 26f, 260f, 16)
            assertTrue(n.any { it.i == cur })
            assertTrue(n.size < at.size)
            assertTrue(n.maxOf { it.row } <= 1)
        }
    }

    @Test
    fun namesOnOneRowDoNotTouchAndStayInside() {
        val n = fitNames(marks(listOf(34, 50, 130, 210, 270, 280), "Somewhere quiet"), 2, 26f, 296f, 16)
        fun half(t: String) = t.length * 3.35f + 2
        for (a in n) {
            assertTrue(a.x - half(a.text) >= 25.99f)
            assertTrue(a.x + half(a.text) <= 296.01f)
            for (b in n) if (a.i < b.i && a.row == b.row) assertTrue(b.x - a.x > half(a.text) + half(b.text))
        }
    }

    @Test
    fun longNamesAreCutAndNoneIsFine() {
        assertEquals("Train with the …", fitNames(listOf(NameMark("Train with the noise cancelling on", 100f)), 0, 0f, 500f, 16)[0].text)
        assertTrue(fitNames(emptyList(), -1, 0f, 100f, 16).isEmpty())
    }

    @Test
    fun passedAndSigned() {
        assertEquals(listOf(-1, 0, 0, 2), listOf(40.0, 50.0, 60.0, 95.0).map { passedMark(listOf(50.0, 70.0, 90.0), it) })
        assertEquals(listOf("+9.7", "−2.0", "0", "0", "+6.0"), listOf(9.7, -2.0, 0.01, -0.01, 6.0).map(::signed))
        assertEquals("916", withWide("binaural-dreepy", true).takeLast(3))
        assertEquals("stereo", withWide("stereo", true))
    }
}
