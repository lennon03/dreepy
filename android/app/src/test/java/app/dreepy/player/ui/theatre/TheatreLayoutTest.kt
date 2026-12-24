package app.dreepy.player.ui.theatre

import app.dreepy.player.ui.theatre.TheatreLayout.Body
import app.dreepy.player.ui.theatre.TheatreLayout.Mode
import app.dreepy.player.ui.theatre.TheatreLayout.Panel
import app.dreepy.player.ui.theatre.TheatreLayout.Panels
import app.dreepy.player.ui.theatre.TheatreLayout.Playback
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The figures of web/player/theatre/layout.test.ts and color.test.ts. */
class TheatreLayoutTest {
    private fun at(w: Int, h: Int, queue: Boolean, lyrics: Boolean) = TheatreLayout.compute(w - 12f, h - 12f, queue, lyrics)

    @Test
    fun columnsByShapeAndWidth() {
        assertEquals(Mode.SINGLE, TheatreLayout.mode(759f, 500f))
        assertEquals(Mode.SINGLE, TheatreLayout.mode(800f, 1100f))
        assertEquals(Mode.DOUBLE, TheatreLayout.mode(760f, 500f))
        assertEquals(Mode.DOUBLE, TheatreLayout.mode(1500f, 1000f))
        assertEquals(Mode.TRIPLE, TheatreLayout.mode(1501f, 1000f))
        assertEquals(Panel.LYRICS, TheatreLayout.singleView(true, true))
        assertNull(TheatreLayout.singleView(false, false))
    }

    @Test
    fun thePlacesOfTheWebVersion() {
        val both = at(1280, 800, true, true)
        val columns = both.body as Body.Columns
        assertEquals(1212 * .32f, columns.playbackWidth, .01f)
        assertEquals(1212 * .26f, (columns.panels as Panels.Side).queueWidth, .01f)
        assertEquals(Body.Alone(Playback.Large(466f)), at(1280, 800, false, false).body)
        assertEquals(560f, (at(1920, 1080, true, true).body as Body.Columns).playbackWidth, .01f)
        assertEquals(Body.Single(Panel.LYRICS), at(390, 844, false, true).body)
        assertEquals(Body.Alone(Playback.Large(338f)), at(390, 844, false, false).body)
        assertEquals(Playback.Compact(true), (at(844, 390, false, true).body as Body.Columns).playback)
        assertEquals(Body.Alone(Playback.Compact(false)), at(320, 240, true, true).body)
    }

    private fun pixels(vararg of: Pair<Int, Int>) = of.flatMap { (rgb, n) -> List(n) { rgb or (255 shl 24) } }.toIntArray()

    @Test
    fun theColourOfACover() {
        val c = dominantColor(pixels(0xC81E1E to 30, 0x808080 to 60, 0x1E1EC8 to 10))!!
        assertTrue(c[0] > .7f && c[1] < .2f && c[2] < .2f)
        val grey = dominantColor(pixels(0x646464 to 16))!!
        assertEquals(grey[0], grey[2], .01f)
        assertNull(dominantColor(intArrayOf(0x090909)))
        assertEquals(listOf(0f, .55f, .24f), toneOf(floatArrayOf(1f, 0f, 0f)).toList())
        assertEquals(listOf(0f, 0f, .13f), toneOf(floatArrayOf(0f, 0f, 0f)).toList())
    }
}
