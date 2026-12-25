package app.dreepy.player.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import app.dreepy.player.AppGraph
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.playback.Position
import app.dreepy.player.ui.common.Nav
import app.dreepy.player.ui.common.Segments
import app.dreepy.player.ui.common.Slider
import app.dreepy.player.ui.common.Switch
import app.dreepy.player.ui.library.FakeLibrary
import app.dreepy.player.ui.library.FakePlayer
import app.dreepy.player.ui.library.ListId
import app.dreepy.player.ui.player.PlayerVolume
import app.dreepy.player.ui.sound.SettingsScreen
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.theme.DreepyTheme
import com.github.takahirom.roborazzi.captureRoboImage
import kotlin.coroutines.EmptyCoroutineContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The sheets, the settings pages, the controls and the resting cover: what they do, and pictures of them on their way. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi", application = android.app.Application::class)
class MotionTest {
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

    private fun show() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        val queue = library.songs.value.take(12)
        player.state.value = PlayerState(queue = queue, index = 2, playing = true, output = "Phone speaker")
        player.position.value = Position(64.0, queue[2].durationSec)
        val graph by lazy { AppGraph(context) }
        compose.setContent {
            DreepyTheme { Shell(library, player, nav, volume, UiPrefs.of(context), {}, EmptyCoroutineContext) { page, back -> SettingsScreen(graph, page, back) } }
        }
        settle()
    }

    private fun settle() {
        compose.mainClock.advanceTimeBy(1500)
        compose.waitForIdle()
    }

    private fun shot(name: String) = compose.onRoot().captureRoboImage("build/screenshots/motion/$name.png")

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
    fun aSheetRisesAndIsDraggedAwayFromAnywhere() {
        show()
        compose.runOnUiThread { nav.openList(ListId.TRACKS) }
        settle()
        val song = library.songs.value[1]
        frames("sheet", 64, 128, 240) { compose.runOnUiThread { nav.menu = List(6) { app.dreepy.player.ui.common.MenuItem("Item $it") {} } } }
        assertNotNull(nav.menu)
        // a short pull on an item goes back
        compose.onNodeWithText("Item 2").performTouchInput {
            down(center)
            repeat(4) { moveBy(Offset(0f, 8.dp.toPx()), 100) }
            up()
        }
        settle()
        assertNotNull(nav.menu)
        // a long one takes the sheet along, and away
        compose.onNodeWithText("Item 2").performTouchInput {
            down(center)
            repeat(8) { moveBy(Offset(0f, 20.dp.toPx())) }
        }
        compose.waitForIdle()
        shot("sheet-dragged")
        compose.onNodeWithText("Item 2").performTouchInput { up() }
        settle()
        assertNull(nav.menu)
        assertTrue(song.title.isNotEmpty())
    }

    @Test
    fun settingsPagesComeInFromTheirSide() {
        show()
        compose.runOnUiThread { nav.openSettings(app.dreepy.player.ui.sound.SettingsPage.SOUND) }
        settle()
        compose.onAllNodesWithText("Appearance")[0].performScrollTo()
        frames("settings-in", 48, 96, 160) { compose.onAllNodesWithText("Appearance")[0].performClick() }
        frames("switch", 48, 80, 128) { compose.onNodeWithText("Reduce glass effects").performClick() }
        compose.onNodeWithText("Reduce glass effects").performClick()
        frames("settings-out", 48, 96) { compose.onNodeWithContentDescription("Back").performClick() }
    }

    @Test
    fun aPageDrawsTheLibraryAlong() {
        show()
        frames("page", 48, 96, 160) { compose.runOnUiThread { nav.go(app.dreepy.player.ui.common.Page.Artist("Halden")) } }
        frames("page-back", 48, 96, 160) { compose.runOnUiThread { nav.back() } }
    }

    /** Every switch of the Animations page off: the same screens, there at once. */
    @Test
    fun withEverythingOffItAllIsThereAtOnce() {
        val prefs = UiPrefs.of(ApplicationProvider.getApplicationContext())
        val was = app.dreepy.player.ui.common.Anim.entries.associateWith { prefs.on(it) }
        was.keys.forEach { prefs.set(it, false) }
        try {
            show()
            compose.mainClock.autoAdvance = false
            compose.runOnUiThread { nav.go(app.dreepy.player.ui.common.Page.Artist("Halden")) }
            compose.mainClock.advanceTimeBy(64)
            shot("off-page")
            compose.runOnUiThread { nav.menu = listOf(app.dreepy.player.ui.common.MenuItem("Item") {}) }
            compose.mainClock.advanceTimeBy(64)
            compose.onNodeWithText("Item").assertExists()
            shot("off-sheet")
            compose.mainClock.autoAdvance = true
            compose.runOnUiThread { nav.menu = null; nav.back(); nav.openNow() }
            settle()
            compose.runOnUiThread { nav.back() }
            settle()
        } finally {
            was.forEach { (a, on) -> prefs.set(a, on) }
        }
    }

    @Test
    fun theCoverRestsWhilePaused() {
        show()
        compose.runOnUiThread { nav.openNow() }
        settle()
        shot("plays")
        frames("rest", 80, 160, 320) { compose.runOnUiThread { player.pause() } }
        shot("rests")
        frames("wake", 80, 160, 240) { compose.runOnUiThread { player.resume() } }
    }

    @Test
    fun seekingMovesNothingButTheBars() {
        show()
        compose.runOnUiThread { nav.openNow() }
        settle()
        compose.onNodeWithContentDescription("Position").performTouchInput {
            down(center)
            repeat(6) { moveBy(Offset(-20f, 0f)) }
        }
        settle()
        shot("seeking")
        compose.onNodeWithContentDescription("Position").performTouchInput { up() }
        settle()
        assertEquals(listOf("seek"), player.calls)
    }

    @Test
    fun theControlsAnswer() {
        var on by mutableStateOf(false)
        var at by mutableFloatStateOf(.2f)
        var picked by mutableStateOf("a")
        var ends = 0
        compose.setContent {
            DreepyTheme {
                Surface(Modifier.fillMaxSize()) {
                    Column(Modifier.padding(20.dp)) {
                        Switch(on, { on = it }, Modifier.semantics { contentDescription = "switch" })
                        Slider(at, { at = it }, Modifier.semantics { contentDescription = "slider" }, onValueChangeFinished = { ends++ })
                        Slider(.5f, { at = 9f }, Modifier.semantics { contentDescription = "off" }, enabled = false)
                        Segments(listOf("a" to "First", "b" to "Second"), picked, { picked = it })
                        Text("x")
                    }
                }
            }
        }
        compose.onNodeWithContentDescription("switch").performClick()
        assertTrue(on)
        compose.onNodeWithContentDescription("slider").performTouchInput { click(Offset(width - 1f, centerY)) }
        assertEquals(1f, at, 0f)
        compose.onNodeWithContentDescription("slider").performTouchInput {
            down(Offset(width - 1f, centerY))
            repeat(10) { moveBy(Offset(-width / 20f, 0f)) }
            up()
        }
        assertEquals(.5f, at, .06f)
        assertEquals(2, ends)
        // a swipe that goes up and down is the page's
        compose.onNodeWithContentDescription("slider").performTouchInput {
            down(Offset(10f, centerY))
            repeat(5) { moveBy(Offset(0f, 20f)) }
            up()
        }
        assertEquals(.5f, at, .06f)
        compose.onNodeWithContentDescription("off").performTouchInput { click() }
        assertEquals(.5f, at, .06f)
        compose.onNodeWithText("Second").performClick()
        assertEquals("b", picked)
        shot("controls")
    }
}
