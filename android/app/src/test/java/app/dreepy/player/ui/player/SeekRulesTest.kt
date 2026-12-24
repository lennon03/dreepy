package app.dreepy.player.ui.player

import org.junit.Assert.assertEquals
import org.junit.Test

class SeekRulesTest {
    private val second = 1_000_000_000L

    @Test
    fun aReportFromBeforeTheSeekDoesNotPullTheBarsBack() {
        val sought = Sought(120.0, 0)
        assertEquals(Reported(120.0, false), reported(60.0, 120.0, sought, second / 10))
        // the player is there: the bars go on from where they are
        assertEquals(Reported(120.2, true), reported(120.0, 120.2, sought, second / 2))
        // it never came: the report counts again
        assertEquals(Reported(60.0, true), reported(60.0, 120.0, sought, 2 * second))
    }

    @Test
    fun aSmallStepBackIsNotDrawn() {
        assertEquals(Reported(10.25, false), reported(10.1, 10.25, null, 0))
        assertEquals(Reported(10.3, false), reported(10.3, 10.25, null, 0))
        // a real jump back (repeat, previous) is
        assertEquals(Reported(0.0, false), reported(0.0, 10.25, null, 0))
    }
}
