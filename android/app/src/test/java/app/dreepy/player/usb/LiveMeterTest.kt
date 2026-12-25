package app.dreepy.player.usb

import org.junit.Assert.assertTrue
import org.junit.Test

class LiveMeterTest {
    @Test
    fun jitterAndPacketRate() {
        val meter = LiveMeter()
        var said = ""
        for (i in 0..30) said = meter.add(i * 100L, if (i % 10 == 5) 44120 else 44090, i * 800L)
        assertTrue(said, "44090 to 44120" in said)
        assertTrue(said, "moved 6 times" in said)
        assertTrue(said, "packets a second: 8000" in said)
        // a new stream starts over
        said = meter.add(3100, 44100, 0)
        assertTrue(said, "44100 to 44100" in said)
    }
}
