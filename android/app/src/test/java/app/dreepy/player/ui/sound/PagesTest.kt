package app.dreepy.player.ui.sound

import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import app.dreepy.core.EarPoint
import app.dreepy.core.EarResult
import app.dreepy.core.builtinProfileId
import app.dreepy.player.AppGraph
import app.dreepy.player.ui.theme.DreepyTheme
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Pictures of the settings pages with real values from the core, and a few taps. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h2400dp-xhdpi", application = android.app.Application::class)
class PagesTest {
    @get:Rule
    val compose = createComposeRule()

    private lateinit var graph: AppGraph

    @Before
    fun setUp() {
        Preview.view = "volume"
        EarWay = "plot"
        Preview.follow = true
        Preview.earId = null
        EarSession.draft = null
        EarSession.activeId = null
        EarSession.attach(ApplicationProvider.getApplicationContext())
        Magic.last = null
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        context.getSystemService(android.media.AudioManager::class.java).setStreamVolume(android.media.AudioManager.STREAM_MUSIC, 10, 0)
        graph = AppGraph(context)
    }

    private fun show(start: SettingsPage = SettingsPage.SOUND, vararg taps: String) {
        compose.setContent { DreepyTheme { androidx.compose.runtime.CompositionLocalProvider(app.dreepy.player.ui.common.LocalCompute provides kotlin.coroutines.EmptyCoroutineContext) { SettingsScreen(graph, start) {} } } }
        for (t in taps) compose.onAllNodesWithText(t)[0].performScrollTo().performClick()
    }

    private fun shot(name: String) {
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("build/screenshots/sound/$name.png")
    }

    @Test
    fun theGuideOpensAPageAndGoesBack() {
        val pages = guidePages(androidx.test.core.app.ApplicationProvider.getApplicationContext<android.content.Context>().assets)
        assertEquals("Getting started", pages.first().first)
        show(SettingsPage.GUIDE, "USB DAC")
        compose.onNodeWithText("Volume safety").assertExists()
        compose.onNodeWithText("All pages").performClick()
        compose.onNodeWithText("Troubleshooting").assertExists()
    }

    /** The player's "USB DAC output" enters the settings here. */
    @Test
    fun theUsbOutputHasItsPage() {
        show(SettingsPage.USB)
        compose.onNodeWithText("USB DAC output").assertExists()
        shot("usb")
    }

    @Test
    fun sound() {
        show()
        compose.onNodeWithText("Listening on").assertExists()
        shot("sound")
    }

    @Test
    fun soundFrequencies() {
        show(taps = arrayOf("Frequencies"))
        shot("sound-open")
    }

    @Test
    fun loudness() {
        show(SettingsPage.LOUDNESS)
        shot("loudness")
    }

    @Test
    fun library() {
        show(SettingsPage.LIBRARY)
        shot("library")
    }

    @Test
    fun setByEarPlot() {
        val s = graph.sound.settings.value
        val ids = s.groups.map { it.id }
        EarSession.draft = EarDraft(
            plotted = listOf(
                EarPoint(60.0, null, "20%", ids.associateWith { 9.0 }),
                EarPoint(74.0, null, "70%", ids.associateWith { 3.0 }),
            ),
        )
        show(taps = arrayOf("Set by ear", "Continue editing"))
        shot("ear-start")
    }

    @Test
    fun setByEarSaved() {
        val ids = graph.sound.settings.value.groups.map { it.id }
        val r = EarResult(
            "e1", null, 1_700_000_000_000.0, "Artist - Song", ids.associateWith { it },
            listOf(EarPoint(60.0, null, "20%", ids.associateWith { 8.0 }), EarPoint(74.0, null, "70%", ids.associateWith { 3.0 })),
        )
        saveResult(graph, r)
        show(taps = arrayOf("Set by ear"))
        compose.onNodeWithText("Use this sound").performClick()
        compose.waitForIdle()
        // the built-in profile forked, the card says so and Undo goes back
        assertNotEquals(builtinProfileId(), graph.sound.settings.value.profileId)
        shot("ear-used")
        compose.onNodeWithText("Undo").performClick()
        compose.waitForIdle()
        assertEquals(builtinProfileId(), graph.sound.settings.value.profileId)
    }

    @Test
    fun compare() {
        show(taps = arrayOf("Set by ear", "Compare"))
        shot("ear-compare")
    }

    @Test
    fun magic() {
        val before = graph.sound.settings.value
        show(taps = arrayOf("Magic finder", "Max dB"))
        shot("magic")
        assertEquals(before.profileId, graph.sound.settings.value.profileId)
    }

    @Test
    fun equalizer() {
        graph.sound.update { it.copy(fixedEnabled = true) }
        show(taps = arrayOf("Equalizer"))
        shot("equalizer")
    }

    @Test
    fun volumeBoostOpenGroup() {
        show(taps = arrayOf("Volume boost"))
        compose.onNodeWithContentDescription("Edit Bass").performScrollTo().performClick()
        shot("boost")
    }

    @Test
    fun spatial() {
        show(taps = arrayOf("Spatial audio"))
        shot("spatial")
    }

    @Test
    fun exportLabAdvanced() {
        show(taps = arrayOf("Export and reset"))
        shot("export")
    }

    @Test
    fun lab() {
        show(taps = arrayOf("Loudness lab", "Hybrid"))
        shot("lab")
    }

    @Test
    fun advanced() {
        show(taps = arrayOf("Advanced", "Live math"))
        shot("advanced")
    }

    @Test
    fun look() {
        show(taps = arrayOf("Appearance"))
        shot("look")
    }

    @Test
    fun animations() {
        val prefs = UiPrefs.of(ApplicationProvider.getApplicationContext())
        prefs.animZoom = true
        show(taps = arrayOf("Appearance", "Animations", "Zoom between list sizes"))
        org.junit.Assert.assertFalse(prefs.animZoom)
        shot("animations")
        prefs.animZoom = true
    }
}
