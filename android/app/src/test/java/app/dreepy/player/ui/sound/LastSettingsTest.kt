package app.dreepy.player.ui.sound

import android.content.Context
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import app.dreepy.player.AppGraph
import app.dreepy.player.ui.common.LocalCompute
import app.dreepy.player.ui.theme.DreepyTheme
import kotlin.coroutines.EmptyCoroutineContext
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The settings reopen where one was. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h2400dp-xhdpi", application = android.app.Application::class)
class LastSettingsTest {
    @get:Rule
    val compose = createComposeRule()

    private val context get() = ApplicationProvider.getApplicationContext<Context>()

    /** Each opening is a new one, as from the shell. */
    private var opening by mutableStateOf(0 to SettingsPage.SOUND)
    private var closed = 0

    private fun show() {
        val graph = AppGraph(context)
        compose.setContent {
            DreepyTheme {
                CompositionLocalProvider(LocalCompute provides EmptyCoroutineContext) {
                    key(opening.first) { SettingsScreen(graph, opening.second) { closed++ } }
                }
            }
        }
    }

    private fun open(page: SettingsPage = SettingsPage.SOUND) {
        opening = opening.first + 1 to page
        compose.waitForIdle()
    }

    private fun tap(text: String) {
        compose.onAllNodesWithText(text)[0].performScrollTo().performClick()
        compose.waitForIdle()
    }

    private fun back() {
        compose.onNodeWithContentDescription("Back").performClick()
        compose.waitForIdle()
    }

    @Test
    fun theRootReopensOnTheLastPageAndBackLeadsToTheRootFirst() {
        show()
        tap("Appearance")
        open()
        assertEquals(listOf(Page.SOUND, Page.LOOK), LastSettings.restore(context))
        back()
        assertEquals(0, closed)
        assertEquals(listOf(Page.SOUND), LastSettings.restore(context))
        back()
        assertEquals(1, closed)
    }

    @Test
    fun aLinkToAPageOpensThatPageAndTheRootRemembersIt() {
        show()
        tap("Appearance")
        open(SettingsPage.LOUDNESS)
        assertEquals(listOf(Page.SOUND, Page.LOUDNESS), LastSettings.restore(context))
        // Back from a linked page leaves the settings, as before
        back()
        assertEquals(1, closed)
    }

    @Test
    fun aPageThatIsGoneIsLeftOut() {
        context.getSharedPreferences("settingsPage", Context.MODE_PRIVATE).edit().putString("stack", "SOUND,NOPE,LIBRARY").commit()
        assertEquals(listOf(Page.SOUND, Page.LIBRARY), LastSettings.restore(context))
    }
}
