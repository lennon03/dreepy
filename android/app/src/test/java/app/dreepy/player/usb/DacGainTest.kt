package app.dreepy.player.usb

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DacGainTest {
    @Test
    fun leftAloneTheSamplesAreNotTouched() {
        assertEquals(1f, DacGain.factor(0.0, 100, dacMoves = false), 0f)
        assertEquals(1f, DacGain.factor(0.0, 50, dacMoves = true), 0f)
    }

    @Test
    fun neitherCanMakeAnythingLouder() {
        for (db in listOf(-90.0, -6.0, 0.0, 12.0, Double.NaN)) for (p in listOf(-5, 0, 50, 100, 900)) for (moves in listOf(true, false)) {
            assertTrue(DacGain.factor(db, p, moves) <= 1f)
        }
    }

    @Test
    fun theLimitIsInTheSamplesOnlyWhereTheDacCannotHoldIt() {
        assertEquals(-32.0, DacGain.ceilingDb(50), 1e-9)
        assertEquals(DacGain.factor(-6.0, 100, false), DacGain.factor(-6.0, 50, true), 1e-6f)
        assertTrue(DacGain.factor(-6.0, 50, false) < DacGain.factor(-6.0, 50, true))
    }
}
