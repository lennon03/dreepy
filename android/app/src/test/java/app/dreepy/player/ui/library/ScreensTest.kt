package app.dreepy.player.ui.library

import androidx.compose.material3.Text
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.swipeUp
import androidx.test.core.app.ApplicationProvider
import app.dreepy.player.playback.Position
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.ui.Shell
import app.dreepy.player.ui.common.Nav
import app.dreepy.player.ui.common.Page
import app.dreepy.player.ui.player.PlayerVolume
import app.dreepy.player.ui.sound.SettingsPage
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.theme.DreepyTheme
import com.github.takahirom.roborazzi.captureRoboImage
import kotlin.coroutines.EmptyCoroutineContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Pictures of the main screens with invented songs, and the main taps. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi", application = android.app.Application::class)
class ScreensTest {
    @get:Rule
    val compose = createComposeRule()

    private val library = FakeLibrary()
    private val player = FakePlayer()
    private val nav = Nav()
    private var background = 0

    private val volume = object : PlayerVolume {
        override var db = -12.0
        override fun set(db: Double) { this.db = db }
    }

    private fun show(songs: FakeLibrary = library) {
        val prefs = UiPrefs.of(ApplicationProvider.getApplicationContext())
        prefs.seekBars = true
        prefs.backdrop = true
        compose.setContent {
            dispatcher = androidx.activity.compose.LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher
            DreepyTheme {
                Shell(songs, player, nav, volume, prefs, { background++ }, EmptyCoroutineContext) { page, _ -> Text("Settings: $page") }
            }
        }
        compose.waitForIdle()
    }

    private fun playing() {
        val queue = library.songs.value.take(12)
        player.state.value = PlayerState(queue = queue, index = 2, playing = false, output = "Phone speaker")
        player.position.value = Position(64.0, queue[2].durationSec)
        player.history.value = queue.take(2)
    }

    private fun shot(name: String) {
        compose.mainClock.advanceTimeBy(1500)
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("build/screenshots/main/$name.png")
    }

    private fun act(run: () -> Unit) {
        compose.runOnUiThread(run)
        compose.mainClock.advanceTimeBy(1500)
        compose.waitForIdle()
    }

    @Test
    fun emptyLibrary() {
        show(FakeLibrary(emptyList()))
        compose.mainClock.advanceTimeBy(1000)
        compose.onNodeWithText("No music yet.").assertExists()
        shot("empty")
    }

    @Test
    fun frontPageAndMiniPlayer() {
        playing()
        show()
        shot("front")
        compose.onNodeWithText("All songs").performClick()
        shot("songs")
        assertEquals(ListId.TRACKS, nav.list)
    }

    @Test
    fun densities() {
        playing()
        show()
        act { nav.openList(ListId.TRACKS) }
        for (level in listOf(0, 1, 3, 4)) {
            act { nav.setZoom("tracks", level) }
            shot("songs-level$level")
        }
    }

    @Test
    fun albumsAndGroups() {
        show()
        act { nav.openList(ListId.ALBUMS) }
        shot("albums")
        act { nav.openList(ListId.ARTISTS) }
        shot("artists")
        act { nav.openList(ListId.PLAYLISTS) }
        shot("playlists")
        act { nav.openList(ListId.TREE) }
        shot("tree")
    }

    @Test
    fun aTapPlaysAndAHoldOpensTheMenu() {
        show()
        act { nav.openList(ListId.TRACKS) }
        compose.onAllNodesWithText("Bright Kettle")[0].performClick()
        compose.waitForIdle()
        assertTrue(player.calls.single().startsWith("play 60 at"))
        compose.onAllNodesWithText("Bright Kettle")[0].performTouchInput { longClick() }
        shot("menu")
        compose.onNodeWithText("Select").performClick()
        compose.waitForIdle()
        shot("selecting")
        assertEquals(1, nav.selected!!.size)
    }

    @Test
    fun pages() {
        playing()
        show()
        act { nav.go(Page.Album(app.dreepy.player.library.albumKeyOf(library.songs.value[0]))) }
        shot("album")
        act { nav.go(Page.Artist("Mira Solen")) }
        shot("artist")
        act { nav.go(Page.Playlist(2)) }
        shot("playlist")
        act { nav.editing = true }
        shot("playlist-edit")
    }

    @Test
    fun theatreMode() {
        playing()
        show()
        act { nav.openNow() }
        compose.onAllNodesWithContentDescription("More")[1].performClick() // the library's is under it
        compose.waitForIdle()
        compose.onNodeWithText("Theatre mode").performClick()
        compose.mainClock.advanceTimeBy(1500)
        compose.onNodeWithContentDescription("Exit theatre mode").assertExists()
        shot("theatre-lyrics")
        compose.onNodeWithContentDescription("Theatre queue").performClick()
        shot("theatre-queue")
        compose.onNodeWithContentDescription("Album art").performClick()
        shot("theatre-art")
        act { dispatcher!!.onBackPressed() }
        compose.onNodeWithContentDescription("Exit theatre mode").assertDoesNotExist()
        assertTrue(nav.now) // Now Playing stays under it
    }

    @Test
    fun search() {
        show()
        act { nav.openSearch() }
        act { nav.query = "harbor" }
        shot("search")
    }

    @Test
    fun nowPlayingQueueAndLyrics() {
        playing()
        show()
        compose.onNodeWithContentDescription("Open Now Playing").performClick()
        shot("now")
        compose.onNodeWithContentDescription("Like").performClick()
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Unlike").assertExists()
        compose.onNodeWithContentDescription("Lyrics").performClick()
        act { player.position.value = Position(20.0, 200.0) }
        shot("lyrics")
        compose.onAllNodesWithContentDescription("Queue")[1].performClick()
        shot("queue")
        // a short queue, so that the row under it is on screen
        act { player.state.value = player.state.value.copy(queue = library.songs.value.take(5)) }
        compose.onNodeWithText("Add songs to queue").performClick()
        shot("add-songs")
    }

    @Test
    fun backLeavesNowPlayingThenGoesToTheBackground() {
        playing()
        show()
        act { nav.openNow() }
        val back = { compose.runOnUiThread { dispatcher!!.onBackPressed() }; compose.mainClock.advanceTimeBy(1500); compose.waitForIdle() }
        back()
        assertTrue(!nav.now)
        back()
        assertEquals(1, background)
    }

    private var dispatcher: androidx.activity.OnBackPressedDispatcher? = null

    @Test
    fun settingsOverTheLibrary() {
        playing()
        show()
        act { nav.openSettings(SettingsPage.LOUDNESS) }
        compose.onNodeWithText("Settings: LOUDNESS").assertExists()
        act { nav.back() }
        assertNull(nav.settings)
    }

    @Test
    @Config(qualifiers = "w360dp-h640dp-xhdpi")
    fun smallPhone() {
        playing()
        show()
        shot("small-front")
        act { nav.openNow() }
        shot("small-now")
        act { nav.queue = true }
        shot("small-queue")
    }

    @Test
    @Config(qualifiers = "w891dp-h411dp-xhdpi")
    fun turned() {
        playing()
        show()
        act { nav.openNow() }
        shot("turned-now")
    }

    @Test
    fun handfuls() {
        show(FakeLibrary(Invented.songs(3000), emptyList()))
        act { nav.openList(ListId.TRACKS) }
        compose.onRoot().performTouchInput { swipeUp() }
        compose.waitForIdle()
        shot("songs-long")
    }
}
