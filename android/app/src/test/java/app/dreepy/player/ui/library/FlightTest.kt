package app.dreepy.player.ui.library

import android.provider.Settings
import androidx.compose.material3.Text
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeUp
import androidx.test.core.app.ApplicationProvider
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.playback.Position
import app.dreepy.player.ui.Shell
import app.dreepy.player.ui.common.Nav
import app.dreepy.player.ui.player.PlayerVolume
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.theme.DreepyTheme
import com.github.takahirom.roborazzi.captureRoboImage
import kotlin.coroutines.EmptyCoroutineContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Grid and Now Playing: out of the playing tile and back, and what takes its place without one. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi", application = android.app.Application::class)
class FlightTest {
    @get:Rule
    val compose = createComposeRule()

    private val library = FakeLibrary()
    private val player = FakePlayer()
    private val nav = Nav()
    private val volume = object : PlayerVolume {
        override var level = .7f
        override val steps = 15
        override fun set(level: Float) { this.level = level }
    }
    private val prefs = UiPrefs.of(ApplicationProvider.getApplicationContext())

    /** All songs, by default as covers with names, `playing` playing: "Ember Willow 24" is near the top of the list. */
    private fun show(playing: String = "Ember Willow 24", intoTile: Boolean = true, level: Int = 1) {
        prefs.animFlight = true
        prefs.animIntoTile = intoTile
        prefs.animMiniSlide = true
        prefs.animZoom = true
        prefs.tint = false
        prefs.backdrop = true
        nav.openList(ListId.TRACKS)
        nav.setZoom("tracks", level)
        val queue = library.songs.value
        val at = queue.indexOfFirst { it.title == playing }
        player.state.value = PlayerState(queue = queue, index = at)
        player.position.value = Position(60.0, queue[at].durationSec)
        compose.setContent {
            DreepyTheme { Shell(library, player, nav, volume, prefs, {}, EmptyCoroutineContext) { _, _ -> Text("Settings") } }
        }
        settle()
    }

    private val title get() = player.state.value.current!!.title
    private fun mini() = compose.onNodeWithContentDescription("Open Now Playing")
    private fun now() = compose.onNodeWithContentDescription("Now Playing")
    private fun tapTile() = compose.onAllNodesWithText(title)[0].performClick()

    private fun settle() {
        compose.mainClock.advanceTimeBy(2000)
        compose.waitForIdle()
    }

    private fun act(run: () -> Unit) {
        compose.runOnUiThread(run)
        settle()
    }

    private fun shot(name: String) = compose.onRoot().captureRoboImage("build/screenshots/flight/$name.png")

    /** Pictures part way. */
    private fun frames(name: String, vararg at: Long, start: () -> Unit) {
        compose.mainClock.autoAdvance = false
        start()
        var was = 0L
        for (t in at) {
            compose.mainClock.advanceTimeBy(t - was)
            was = t
            shot("$name-$t")
        }
        compose.mainClock.autoAdvance = true
        settle()
    }

    @Test
    fun outOfTheTileAndBack() {
        show()
        shot("grid")
        frames("open", 32, 80, 144, 208, 272) { tapTile() }
        assertTrue(nav.now)
        assertTrue("the playing tile opens, it does not start again", player.calls.isEmpty())
        shot("open")
        frames("close", 48, 112, 208, 320, 480) { compose.runOnUiThread { nav.back() } }
        now().assertDoesNotExist()
        // into the tile, and then the mini player is back: there is always something to pause with
        mini().assertExists()
        shot("closed")
    }

    @Test
    fun theCloseFollowsTheFinger() {
        show()
        tapTile()
        settle()
        now().performTouchInput {
            down(Offset(centerX, height * .2f))
            repeat(10) { moveBy(Offset(0f, height * .03f)) }
        }
        compose.waitForIdle()
        shot("dragged")
        assertTrue(nav.now)
        now().performTouchInput { repeat(10) { moveBy(Offset(0f, height * .03f)) }; up() }
        settle()
        assertFalse(nav.now)
        now().assertDoesNotExist()
    }

    @Test
    fun aShortDragStaysOpen() {
        show()
        tapTile()
        settle()
        now().performTouchInput {
            down(Offset(centerX, height * .2f))
            repeat(10) { moveBy(Offset(0f, height * .008f), delayMillis = 100) }
            up()
        }
        settle()
        assertTrue(nav.now)
        now().assertExists()
    }

    @Test
    fun withoutATileOnScreenTheMiniPlayerComesUp() {
        show(playing = "Drift Salt 6")
        mini().assertExists()
        frames("fallback", 80) { mini().performClick() }
        assertTrue(nav.now)
        frames("fallback-close", 80) { compose.runOnUiThread { nav.back() } }
        now().assertDoesNotExist()
        mini().assertExists()
        shot("mini")
    }

    @Test
    fun withTheCloseOffTheMiniPlayerStays() {
        show(intoTile = false)
        mini().assertExists()
        mini().performClick()
        settle()
        assertTrue(nav.now)
        frames("slide", 96, 240, 420) { compose.runOnUiThread { nav.back() } }
        now().assertDoesNotExist()
        mini().assertExists()
        shot("slid")
    }

    @Test
    fun rowsFlyToo() {
        show(level = 2)
        frames("rows", 112) { tapTile() }
        assertTrue(nav.now)
    }

    @Test
    fun aNewDensityZoomsIntoPlace() {
        show()
        frames("zoom-in", 32, 128) { compose.runOnUiThread { nav.setZoom("tracks", 0) } }
        shot("zoom-in-done")
        frames("zoom-out", 32, 128) { compose.runOnUiThread { nav.setZoom("tracks", 2) } }
        assertEquals(2, nav.zoom["tracks"])
    }

    @Test
    fun theMiniPlayerStaysWhateverIsOnScreen() {
        show()
        mini().assertExists()
        repeat(3) { compose.onRoot().performTouchInput { swipeUp() } }
        settle()
        mini().assertExists()
        repeat(6) { compose.onRoot().performTouchInput { swipeDown(startY = height * .3f, endY = height * .8f) } }
        settle()
        mini().assertExists()
    }

    @Test
    fun theGroundTakesTheAlbumsColour() {
        show(playing = "Drift Salt 6")
        act { prefs.tint = true }
        shot("tint-list")
        act { nav.openList(null) }
        shot("tint-front")
        act { prefs.tint = false }
    }

    @Test
    fun removedAnimationsLeaveThePlainWay() {
        val context = ApplicationProvider.getApplicationContext<android.app.Application>()
        Settings.Global.putFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        show()
        mini().assertExists()
        tapTile()
        settle()
        // the plain tap: the song starts, nothing flies
        assertFalse(nav.now)
        assertEquals(1, player.calls.size)
        Settings.Global.putFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
    }
}
