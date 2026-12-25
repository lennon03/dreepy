package app.dreepy.player.ui.library

import androidx.compose.material3.Text
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.TouchInjectionScope
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeUp
import androidx.test.core.app.ApplicationProvider
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.playback.Position
import app.dreepy.player.ui.Shell
import app.dreepy.player.ui.common.Nav
import app.dreepy.player.ui.common.Page
import app.dreepy.player.ui.player.PlayerVolume
import app.dreepy.player.ui.player.barsOf
import app.dreepy.player.ui.player.comingUp
import app.dreepy.player.ui.sound.SettingsPage
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.theme.DreepyTheme
import kotlin.coroutines.EmptyCoroutineContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The fingers: pinch, the letters, seeking, the sheet's swipes, reordering. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi", application = android.app.Application::class)
class GesturesTest {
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

    private fun show(queued: Int = 0) {
        val prefs = UiPrefs.of(ApplicationProvider.getApplicationContext())
        prefs.seekBars = true
        if (queued > 0) {
            val queue = library.songs.value.take(queued)
            player.state.value = PlayerState(queue = queue, index = 0)
            player.position.value = Position(60.0, queue[0].durationSec)
        }
        compose.setContent {
            DreepyTheme { Shell(library, player, nav, volume, prefs, {}, EmptyCoroutineContext) { _, _ -> Text("Settings") } }
        }
        compose.waitForIdle()
    }

    private fun act(run: () -> Unit) {
        compose.runOnUiThread(run)
        settle()
    }

    private fun settle() {
        compose.mainClock.advanceTimeBy(1500)
        compose.waitForIdle()
    }

    private fun pinch(from: Float, to: Float): TouchInjectionScope.() -> Unit = {
        val c = center
        down(0, Offset(c.x - from, c.y))
        down(1, Offset(c.x + from, c.y))
        for (k in 1..10) {
            val d = from + (to - from) * k / 10
            updatePointerTo(0, Offset(c.x - d, c.y))
            updatePointerTo(1, Offset(c.x + d, c.y))
            move()
        }
        up(0)
        up(1)
    }

    @Test
    fun pinchingChangesTheDensity() {
        show()
        act { nav.openList(ListId.TRACKS) }
        compose.onRoot().performTouchInput(pinch(100f, 140f)) // apart: bigger
        settle()
        assertEquals(1, nav.zoom["tracks"])
        compose.onRoot().performTouchInput(pinch(200f, 150f)) // together: denser
        settle()
        assertEquals(2, nav.zoom["tracks"])
        assertTrue("a pinch is no tap", player.calls.isEmpty())
    }

    @Test
    fun aShortPinchGoesBackAndTheStepsAreTheWebs() {
        assertEquals(Pinch(1, .8f), pinchStep(1.4f, 2).let { it.copy(p = Math.round(it.p * 100) / 100f) })
        assertEquals(Pinch(3, 1f), pinchStep(.5f, 2))
        assertEquals(Pinch(0, 0f), pinchStep(1.4f, 0))
        show()
        act { nav.openList(ListId.TRACKS) }
        compose.onRoot().performTouchInput(pinch(100f, 108f)) // hardly apart
        settle()
        assertEquals(2, nav.zoom["tracks"] ?: 2)
        assertTrue(player.calls.isEmpty())
    }

    @Test
    fun theLettersJump() {
        show()
        act { nav.openList(ListId.TRACKS) }
        compose.onNodeWithText("Willow Windows 8").assertExists()
        compose.onNodeWithContentDescription("Letters").performTouchInput { click(Offset(center.x, height - 2f)) }
        settle()
        compose.onNodeWithText("Willow Windows 8").assertDoesNotExist()
    }

    @Test
    fun theSheetFollowsTheFinger() {
        show(queued = 5)
        compose.onNodeWithContentDescription("Open Now Playing").performTouchInput { swipeUp(startY = centerY, endY = centerY - 1500f) }
        settle()
        assertTrue(nav.now)
        // up in Now Playing: the queue
        compose.onNodeWithContentDescription("Now Playing").performTouchInput { swipeUp() }
        settle()
        assertTrue(nav.queue)
        act { nav.queue = false }
        compose.onNodeWithContentDescription("Now Playing").performTouchInput { swipeDown() }
        settle()
        assertFalse(nav.now)
    }

    @Test
    fun aDragOnTheBarsSeeks() {
        show(queued = 5)
        act { nav.openNow() }
        compose.onNodeWithContentDescription("Position").performTouchInput { swipeLeft() }
        settle()
        assertEquals(listOf("seek"), player.calls)
        // the bars went left with the finger: later in the song
        assertTrue(player.position.value.timeSec > 60)
    }

    @Test
    fun theVolumeBarSets() {
        show(queued = 5)
        act { nav.openNow() }
        compose.onNodeWithContentDescription("Volume").performTouchInput { click(Offset(width - 1f, centerY)) }
        settle()
        assertEquals(1f, volume.level, .05f)
    }

    @Test
    fun aHandleMovesAQueuedSong() {
        show(queued = 6)
        act { nav.openQueue(true) }
        compose.onAllNodesWithContentDescription("Move ${library.songs.value[1].title}")[0].performTouchInput {
            down(center)
            repeat(10) { moveBy(Offset(0f, 2 * 54f * density / 10)) }
            up()
        }
        settle()
        assertEquals(listOf("move 1 3"), player.calls)
    }

    @Test
    fun aHandleMovesAndARowLeavesAPlaylist() {
        show()
        act { nav.go(Page.Playlist(2)) }
        act { nav.editing = true }
        val titles = library.songs.value.associate { it.id to it.title }
        compose.onNodeWithContentDescription("Move ${titles[2]}").performTouchInput {
            down(center)
            repeat(10) { moveBy(Offset(0f, 64f * density / 10)) }
            up()
        }
        settle()
        assertEquals(listOf(3L, 2L, 5L, 8L, 13L), library.playlists.value.first { it.id == 2L }.songIds)
        compose.onNodeWithContentDescription("Remove ${titles[5]}").performClick()
        settle()
        assertEquals(listOf(3L, 2L, 8L, 13L), library.playlists.value.first { it.id == 2L }.songIds)
    }

    @Test
    fun selectedSongsGoToAPlaylist() {
        show()
        act { nav.openList(ListId.TRACKS) }
        compose.onNodeWithContentDescription("Select").performClick()
        compose.onNodeWithText("Willow Windows 8").performClick()
        compose.onNodeWithText("Drift Drift 16").performClick()
        compose.onNodeWithContentDescription("Add selected to playlist").performClick()
        settle()
        compose.onNodeWithText("Focus").performClick()
        settle()
        assertEquals(listOf(6L, 7L, 8L, 16L), library.playlists.value.first { it.id == 3L }.songIds)
    }

    @Test
    fun aNewPlaylistTakesAName() {
        show()
        compose.onNodeWithContentDescription("Add playlist").performClick()
        settle()
        compose.onNodeWithContentDescription("Playlist name").performTextInput("Road")
        compose.onNodeWithText("Create").performClick()
        settle()
        assertEquals("Road", library.playlists.value.last().name)
        assertEquals(Page.Playlist(library.playlists.value.last().id), nav.page)
    }

    @Test
    fun backOnASearchOverTheSettingsClosesTheSearchFirst() {
        var settingsBacks = 0
        val prefs = UiPrefs.of(ApplicationProvider.getApplicationContext())
        var dispatcher: androidx.activity.OnBackPressedDispatcher? = null
        compose.setContent {
            dispatcher = androidx.activity.compose.LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher
            DreepyTheme {
                Shell(library, player, nav, volume, prefs, {}, EmptyCoroutineContext) { _, onBack ->
                    androidx.activity.compose.BackHandler { settingsBacks++; onBack() }
                    Text("Settings")
                }
            }
        }
        act { nav.openSettings(SettingsPage.SOUND) }
        act { nav.openSearch() }
        act { dispatcher!!.onBackPressed() }
        assertFalse(nav.searchOpen)
        assertEquals(0, settingsBacks)
        act { dispatcher!!.onBackPressed() }
        assertEquals(1, settingsBacks)
        assertEquals(null, nav.settings)
    }

    @Test
    fun aTapOnAPageDoesNotReachTheLibraryUnderIt() {
        show()
        act { nav.go(Page.Playlist(99)) } // gone: a page that is mostly empty
        compose.onNodeWithText("This playlist is gone.").assertExists()
        compose.onRoot().performTouchInput { click(Offset(width / 2f, height * .2f)) } // over a row of the front page
        settle()
        assertEquals(null, nav.list)
        assertEquals(Page.Playlist(99), nav.page)
    }

    @Test
    fun queueRules() {
        val songs = library.songs.value.take(4)
        assertEquals(listOf(2, 3), comingUp(PlayerState(queue = songs, index = 1)).map { it.index })
        assertEquals(listOf(0, 3), comingUp(PlayerState(queue = songs, index = 1, shuffle = true, heard = setOf(1, 2))).map { it.index })
    }

    @Test
    fun barHeights() {
        val loud = (60 * 4).toByte() // 0 dB
        val bars = barsOf(byteArrayOf(loud, loud, 0, 0), 2)
        assertEquals(1f, bars[0], 1e-6f)
        assertEquals(.06f, bars[1], 1e-6f)
    }
}
