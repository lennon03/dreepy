package app.dreepy.player.playback

import android.app.Notification
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class MeasureServiceTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()

    @Test
    fun theNotificationCountsAndStops() {
        val n = MeasureService.measureNotification(context, MeasureStatus(missing = 5, running = true, done = 2, total = 5))
        assertEquals("3 of 5 songs", n.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
        assertEquals(2, n.extras.getInt(Notification.EXTRA_PROGRESS))
        assertEquals(listOf("Stop"), n.actions.map { it.title.toString() })
        assertEquals(MeasureService.STOP, shadowOf(n.actions[0].actionIntent).savedIntent.action)
    }

    @Test
    fun aRunThatIsOverAlreadyStillGoesForegroundThenStops() {
        val service = Robolectric.buildService(MeasureService::class.java, Intent()).create().startCommand(0, 1).get()
        // startForegroundService demands startForeground even then; it is taken down again at once
        assertTrue(shadowOf(service).isForegroundStopped)
        assertTrue(shadowOf(service).isStoppedBySelf)
    }
}
