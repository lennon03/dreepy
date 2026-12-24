package app.dreepy.player.sync

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import app.dreepy.player.AppGraph
import app.dreepy.player.library.Folder
import app.dreepy.player.ui.sync.SyncPage
import app.dreepy.player.ui.sync.SyncScreen
import app.dreepy.player.ui.theme.Dreepy
import app.dreepy.player.ui.theme.DreepyTheme
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h900dp-xhdpi", application = android.app.Application::class)
class SyncScreenTest {
    @get:Rule
    val compose = createComposeRule()

    private val folder = Folder(1, "Music", "content://x")
    private var allowed = 0
    private var back = 0

    private fun show(state: SyncState, folders: List<Folder> = listOf(folder)) = compose.setContent {
        DreepyTheme { Framed { SyncPage(true, folders, folders.firstOrNull(), state, {}, {}, { allowed++ }, { back++ }) } }
    }

    /** As the settings screen puts it. */
    @Composable
    private fun Framed(page: @Composable () -> Unit) = Surface(Modifier.fillMaxSize(), color = Dreepy.frame, contentColor = Dreepy.text, content = page)

    /** The screen itself over the whole app, which has no folder yet. */
    @Test
    fun theScreenWaitsForTheLibrary() {
        val graph = AppGraph(ApplicationProvider.getApplicationContext())
        compose.setContent { DreepyTheme { Framed { SyncScreen(graph) {} } } }
        compose.waitUntil(5000) { compose.onAllNodesWithText("Add a music folder first", substring = true).fetchSemanticsNodes().isNotEmpty() }
    }

    private fun shot(name: String) {
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("build/screenshots/sync/$name.png")
    }

    @Test
    fun waiting() {
        show(SyncState(address = "192.168.1.20", code = "123456"))
        compose.onNodeWithText("123 456").assertIsDisplayed()
        compose.onNodeWithText("Waiting for the computer…").assertIsDisplayed()
        compose.onNodeWithText("Allow changes").performClick()
        compose.onNodeWithContentDescription("Back").performClick()
        shot("read-only")
        assertEquals(1 to 1, allowed to back)
    }

    @Test
    fun done() {
        show(SyncState(address = "192.168.1.20:47801", code = "004512", writable = true, received = 3, done = true))
        compose.onNodeWithText("Done. 3 files received.").assertIsDisplayed()
        shot("done")
    }

    @Test
    fun songsAddedOneByOneCannotBeAllowedToChange() {
        show(SyncState(address = "192.168.1.20", code = "123456"), listOf(Folder(2, "Added songs", "dreepy:single", single = true)))
        compose.onNodeWithText("Songs added one by one can only be copied", substring = true).assertExists()
        compose.onNodeWithText("Allow changes").assertDoesNotExist()
    }

    @Test
    fun noFolder() {
        show(SyncState(), emptyList())
        compose.onNodeWithText("Add a music folder first", substring = true).assertIsDisplayed()
    }

    @Test
    fun noWifi() {
        show(SyncState(error = "This phone is not connected to Wi-Fi."))
        compose.onNodeWithText("Try again").assertIsDisplayed()
    }
}
