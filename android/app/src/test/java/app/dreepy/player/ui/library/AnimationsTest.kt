package app.dreepy.player.ui.library

import androidx.compose.material3.Text
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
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
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The smaller animations: that what they are on still does its job, with pictures part way. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi", application = android.app.Application::class)
class AnimationsTest {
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

    private fun show(playing: String = "Drift Salt 6") {
        prefs.animMiniSlide = true
        prefs.tint = false
        prefs.backdrop = true
        nav.openList(ListId.TRACKS)
        nav.setZoom("tracks", 2)
        val queue = library.songs.value
        val at = queue.indexOfFirst { it.title == playing }
        player.state.value = PlayerState(queue = queue, index = at)
        player.position.value = Position(60.0, queue[at].durationSec)
        compose.setContent {
            DreepyTheme { Shell(library, player, nav, volume, prefs, {}, EmptyCoroutineContext) { _, _ -> Text("Settings") } }
        }
        settle()
    }

    private fun settle() {
        compose.mainClock.advanceTimeBy(2000)
        compose.waitForIdle()
    }

    private fun act(run: () -> Unit) {
        compose.runOnUiThread(run)
        settle()
    }

    private fun shot(name: String) = compose.onRoot().captureRoboImage("build/screenshots/anim/$name.png")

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

    private fun swipe(on: String, by: Float, name: String) {
        compose.onNodeWithContentDescription(on).performTouchInput {
            down(Offset(centerX, centerY))
            repeat(10) { moveBy(Offset(width * by / 10, 0f)) }
        }
        compose.waitForIdle()
        shot(name)
        compose.onNodeWithContentDescription(on).performTouchInput { up() }
        settle()
    }

    @Test
    fun swipingTheMiniPlayerChangesSong() {
        show()
        swipe("Open Now Playing", -.6f, "mini-swiped")
        swipe("Open Now Playing", .6f, "mini-swiped-back")
        swipe("Open Now Playing", .1f, "mini-short")
        assertEquals(listOf("skip", "prev"), player.calls)
    }

    @Test
    fun aSongChangesWithADirection() {
        show()
        act { nav.openNow() }
        val next = player.state.value.queue[player.state.value.index + 1].title
        frames("song", 48, 120, 200) { compose.runOnUiThread { player.state.value = player.state.value.copy(index = player.state.value.index + 1) } }
        // the leaving copy is gone, and was never there for a screen reader
        compose.onAllNodes(hasText(next) and hasAnyAncestor(hasContentDescription("Now Playing"))).assertCountEquals(1)
        shot("song-done")
    }

    @Test
    fun theStarAndTheTabs() {
        show()
        frames("tab", 64, 128, 400) { compose.onNodeWithContentDescription("Settings").performClick() }
        act { nav.openLibrary() }
        act { nav.openNow() }
        frames("like", 80, 160, 260) { compose.onAllNodesWithContentDescription("Like")[0].performClick() }
        assertTrue(compose.onAllNodesWithContentDescription("Unlike").fetchSemanticsNodes().isNotEmpty())
        shot("liked")
    }

    @Test
    fun lyricsAndWaveform() {
        show()
        act { nav.openNow() }
        shot("wave")
        act { nav.lyrics = true }
        frames("lyrics", 100, 300) { compose.runOnUiThread { player.position.value = player.position.value.copy(timeSec = 67.0) } }
        shot("lyrics-done")
        compose.onAllNodesWithText("salt on every window")[0].performClick()
        settle()
        assertTrue(player.calls.contains("seek"))
    }

    @Test
    fun thePanelsTradePlaces() {
        show()
        act { nav.openNow() }
        frames("to-lyrics", 40, 120, 200) { compose.onNodeWithContentDescription("Lyrics").performClick() }
        shot("in-lyrics")
        frames("to-queue", 120) { compose.runOnUiThread { nav.queue = true; nav.lyrics = false } }
        frames("to-cover", 40, 120) { compose.onNodeWithContentDescription("Show cover").performClick() }
        shot("on-cover")
        compose.onAllNodesWithContentDescription("Show cover").assertCountEquals(0)
        compose.onAllNodesWithContentDescription("Like").assertCountEquals(1)
    }

    @Test
    fun aCoverOpensItsPageAndGoesBack() {
        show()
        act { nav.openList(ListId.ALBUMS); nav.setZoom("albums", 1) }
        val title = library.songs.value.first().album
        frames("page-open", 48, 140) { compose.onAllNodesWithText(title)[0].performClick() }
        shot("page")
        assertEquals(1, nav.pages.size)
        frames("page-back", 48, 140) { compose.runOnUiThread { nav.back() } }
        assertEquals(0, nav.pages.size)
        shot("page-left")
    }

    @Test
    fun selectingAndQueueing() {
        show()
        frames("select", 80) { compose.onNodeWithContentDescription("Select").performClick() }
        compose.onAllNodesWithText("Willow Windows 8")[0].performClick()
        settle()
        shot("picked")
        frames("queued", 112, 400) { compose.onNodeWithContentDescription("Add selected to queue").performClick() }
        compose.onNodeWithContentDescription("Selection").assertDoesNotExist()
        assertEquals(1, nav.queuedTimes)
    }

    @Test
    fun searchSettles() {
        show()
        act { nav.openSearch() }
        frames("search", 130) { compose.runOnUiThread { nav.query = "wil" } }
        shot("found")
    }

    @Test
    fun aSwipeUpDrawsTheQueueInWithTheFinger() {
        show()
        act { nav.openNow() }
        fun up(by: Float, release: Boolean = true) = compose.onNodeWithContentDescription("Now Playing").performTouchInput {
            down(Offset(centerX, height * .6f))
            repeat(10) { moveBy(Offset(0f, -by / 10)) }
            advanceEventTime(500) // held still: no fling
            if (release) up()
        }
        up(30f) // too short: back to the cover
        settle()
        assertEquals(false, nav.queue)
        up(400f, release = false)
        compose.waitForIdle()
        assertEquals(true, nav.queue) // the queue is there under the finger before it is let go
        shot("queue-half-drawn")
        compose.onNodeWithContentDescription("Now Playing").performTouchInput { up() }
        settle()
        assertEquals(true, nav.queue)
    }

    @Test
    fun aRemovedQueueRowSlidesOut() {
        show()
        act { nav.openNow(); nav.queue = true }
        val at = player.state.value.index
        compose.mainClock.autoAdvance = false
        compose.runOnUiThread { player.removeAt(at + 1) }
        compose.mainClock.advanceTimeBy(48)
        compose.onNodeWithTag("leaving").assertExists()
        shot("row-leaving")
        compose.mainClock.autoAdvance = true
        settle()
        compose.onNodeWithTag("leaving").assertDoesNotExist()
    }

    private fun allSwitches(on: Boolean) = app.dreepy.player.ui.common.Anim.entries.forEach { prefs.set(it, on) }

    /** Everything off, then the phone's "Remove animations": the same things still get done. */
    @Test
    fun withoutTheAnimations() {
        allSwitches(false)
        try {
            show()
            swipe("Open Now Playing", -.6f, "off-swiped")
            assertTrue("no swipe while its switch is off", player.calls.isEmpty())
            act { nav.openNow() }
            act { nav.lyrics = true }
            act { nav.queue = true; nav.lyrics = false }
            shot("off-queue")
        } finally {
            allSwitches(true)
            prefs.set(app.dreepy.player.ui.common.Anim.COVERS, false)
        }
    }

    @Test
    fun withAnimationsRemovedASwipeStillChangesSong() {
        val context = ApplicationProvider.getApplicationContext<android.app.Application>()
        android.provider.Settings.Global.putFloat(context.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        try {
            show()
            swipe("Open Now Playing", -.6f, "still-swiped")
            assertEquals(listOf("skip"), player.calls)
        } finally {
            android.provider.Settings.Global.putFloat(context.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
        }
    }
}
