package app.dreepy.player.playback

import android.media.VolumeProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class SessionVolumeTest {
    private class Dac(var at: Int, override val max: Int = 100) : RemoteVolume {
        override fun current() = at
        override fun set(index: Int) { at = index }
        override fun step(direction: Int) { at += direction }
    }

    private val given = ArrayList<VolumeProvider>()
    private var local = 0
    private val volume = SessionVolume({ local++ }, { given.add(it) })

    @Test
    fun aNewLevelGoesToTheSessionsProviderAtOnce() {
        val dac = Dac(40)
        volume.route(dac)
        val first = given.single()
        assertEquals(40, first.currentVolume)
        dac.at = 37 // a volume key in the app
        volume.route(Dac(37))
        assertSame(first, volume.provider)
        assertEquals(1, given.size)
        assertEquals(37, first.currentVolume)
    }

    @Test
    fun theSystemsKeysMoveTheNewestDacAndItsDepartureGoesBackToThePhone() {
        volume.route(Dac(40))
        val later = Dac(10)
        volume.route(later)
        val p = given.single()
        p.onAdjustVolume(-1)
        assertEquals(9, later.at)
        assertEquals(9, p.currentVolume)
        p.onSetVolumeTo(5)
        assertEquals(5, later.at)
        volume.route(null)
        assertEquals(1, local)
        p.onAdjustVolume(1) // a late key does nothing
        assertEquals(5, later.at)
    }
}
