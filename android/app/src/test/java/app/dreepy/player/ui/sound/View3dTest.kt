package app.dreepy.player.ui.sound

import app.dreepy.core.SongView
import app.dreepy.core.SpatialView
import app.dreepy.core.spatialCamera
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class View3dTest {
    private fun floats(vararg v: Float) =
        ByteBuffer.allocate(v.size * 4).order(ByteOrder.LITTLE_ENDIAN).apply { v.forEach { putFloat(it) } }.array()

    @Test
    fun monoAndSurroundBecomeTwo() {
        assertArrayEquals(floats(1f, 1f, 2f, 2f), firstTwo(floats(1f, 2f), 1))
        assertArrayEquals(floats(1f, 2f), firstTwo(floats(1f, 2f, 3f, 4f, 5f, 6f), 6))
    }

    @Test
    fun theCoreDrawsASongThroughTheBindings() {
        SongView().use { song ->
            song.pushStereo(floats(*FloatArray(96_000) { if (it % 96 < 48) 0.3f else -0.3f }), 48_000u)
            assertTrue(song.knownSeconds() > 0.9)
            SpatialView().use { view ->
                for (living in listOf(false, true)) {
                    val rgba = view.draw(song, 0.5, living, spatialCamera(false), 160u, 120u)
                    assertEquals(160 * 120 * 4, rgba.size)
                }
            }
        }
    }
}
