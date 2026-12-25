package app.dreepy.player.usb

import java.util.Locale

private const val WINDOW_MS = 10_000L

/**
 * The DAC's asking rate and the packets going out, watched while Diagnostics is open: the rate now, its lowest and highest
 * of the last ten seconds, how often it moved, and the packets sent a second (8000 at high speed).
 */
class LiveMeter {
    private class At(val ms: Long, val hz: Long, val packets: Long)

    private val seen = ArrayDeque<At>()

    fun add(ms: Long, hz: Long, packets: Long): String {
        // a new stream counts from nothing again
        if (seen.isNotEmpty() && packets < seen.last().packets) seen.clear()
        seen.addLast(At(ms, hz, packets))
        while (ms - seen.first().ms > WINDOW_MS) seen.removeFirst()
        val asked = seen.map { it.hz }.filter { it > 0 }
        val rate = if (asked.isEmpty()) "DAC asks: no feedback" else {
            val moves = seen.zipWithNext().count { (a, b) -> a.hz != b.hz }
            "DAC asks now: $hz\u00a0Hz, ${asked.min()} to ${asked.max()} over ${(ms - seen.first().ms) / 1000}\u00a0s, moved $moves times"
        }
        // over the last second or so
        val from = seen.lastOrNull { ms - it.ms >= 1000 }
        val packetRate = if (from == null) "measuring" else String.format(Locale.US, "%.0f", (packets - from.packets) * 1000.0 / (ms - from.ms))
        return "$rate\npackets a second: $packetRate"
    }
}
