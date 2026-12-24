package app.dreepy.player.sound

import app.dreepy.core.ApplyOptions
import app.dreepy.core.LevelInput
import app.dreepy.core.Processor
import app.dreepy.core.bundledHrtf
import app.dreepy.core.computeLevel
import app.dreepy.core.defaultSettings
import app.dreepy.core.hrtfAssets
import app.dreepy.core.hrtfValid
import app.dreepy.core.settingsFromJson
import app.dreepy.core.settingsToJson
import app.dreepy.core.unreadSystemDb
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Kotlin bindings reach the real core (its host build, through JNA). */
class CoreLoadsTest {
    @Test
    fun settingsSurviveTheirJson() {
        val settings = defaultSettings(100.0)
        assertEquals(100.0, settings.volumeWarnPercent, 0.0)
        assertEquals(settings, settingsFromJson(settingsToJson(settings), 100.0))
    }

    @Test
    fun theLevelDrivesTheProcessor() {
        val settings = defaultSettings(100.0)
        val result = computeLevel(LevelInput(settings = settings, systemVolumeDb = unreadSystemDb(settings), sampleRate = 48000.0))
        assertTrue(result.levelDb.isFinite())
        val frames = 4800
        val pcm = ByteBuffer.allocate(frames * 2 * 4).order(ByteOrder.LITTLE_ENDIAN)
        repeat(frames) {
            val v = (0.25 * kotlin.math.sin(2 * Math.PI * 1000 * it / 48000)).toFloat()
            pcm.putFloat(v).putFloat(v)
        }
        Processor(48000u, 2u).use { processor ->
            processor.apply(result, ApplyOptions())
            val out = processor.process(pcm.array())
            assertEquals(pcm.array().size, out.size)
            val floats = ByteBuffer.wrap(out).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            var peak = 0f
            for (i in 0 until floats.limit()) peak = maxOf(peak, kotlin.math.abs(floats.get(i)))
            assertTrue("peak $peak", peak > 0f && peak <= 1f)
        }
    }

    @Test
    fun theBundledHeadIsTheListedOne() {
        val bytes = bundledHrtf("dreepy")!!
        assertEquals(hrtfAssets().first { it.id == "dreepy" }.bytes.toLong(), bytes.size.toLong())
        assertTrue(hrtfValid("dreepy", bytes))
    }
}
