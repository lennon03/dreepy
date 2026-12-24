package app.dreepy.player.ui.sound

import android.media.AudioManager
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import app.dreepy.core.EarPoint
import app.dreepy.core.builtinProfileId
import app.dreepy.player.AppGraph
import app.dreepy.player.library.Song
import app.dreepy.player.ui.theme.DreepyTheme
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The flows that need a song: set by ear (plot and compare) and measuring a marker. No audio is played. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h2400dp-xhdpi", application = android.app.Application::class)
class FlowTest {
    @get:Rule
    val compose = createComposeRule()

    private lateinit var graph: AppGraph

    @Before
    fun setUp() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        context.getSystemService(AudioManager::class.java).setStreamVolume(AudioManager.STREAM_MUSIC, 15, 0)
        Preview.view = "volume"
        EarWay = "plot"
        EarSession.draft = null
        EarSession.activeId = null
        EarSession.attach(context)
        graph = AppGraph(context)
        graph.player.play(
            listOf(Song(1, "content://none/1", 1, "Music", "a.flac", 1, 1, "Song", "Artist", "Artist", "Album", durationSec = 200.0, trackGainDb = -8.0)),
        )
        graph.player.pause()
    }

    private fun show(start: SettingsPage = SettingsPage.SOUND) =
        compose.setContent { DreepyTheme { androidx.compose.runtime.CompositionLocalProvider(app.dreepy.player.ui.common.LocalCompute provides kotlin.coroutines.EmptyCoroutineContext) { SettingsScreen(graph, start) {} } } }

    private fun tap(text: String) {
        compose.onAllNodesWithText(text)[0].performScrollTo().performClick()
        compose.waitForIdle()
    }

    private fun shot(name: String) = compose.onRoot().captureRoboImage("build/screenshots/sound/$name.png")

    @Test
    fun setByEarHasTheSongsToCompare() {
        assertEquals(listOf(1L, 2L), addToAb(listOf(1L), listOf(2L, 1L)))
        assertEquals(AB_MAX, addToAb(emptyList(), (1L..20L).toList()).size)
        show()
        tap("Set by ear")
        compose.onNodeWithText("Add songs to switch", substring = true).assertExists()
        tap("Add this song")
        assertEquals(listOf(1L), graph.sound.settings.value.abIds)
    }

    @Test
    fun plotAndUse() {
        val ids = graph.sound.settings.value.groups.map { it.id }
        EarSession.draft = EarDraft(
            songId = 1,
            plotted = listOf(EarPoint(62.0, null, "30%", ids.associateWith { 9.0 }), EarPoint(76.0, null, "70%", ids.associateWith { 3.0 })),
        )
        show()
        tap("Set by ear")
        tap("Continue editing")
        compose.waitForIdle()
        assertNotNull(graph.sound.boostOverride.value)
        shot("ear-flow")
        tap("Use this sound")
        assertNull(graph.sound.boostOverride.value)
        assertEquals(1, graph.sound.settings.value.earResults.size)
        assertNotEquals(builtinProfileId(), graph.sound.settings.value.profileId)
    }

    @Test
    fun compareToTheEnd() {
        show()
        tap("Set by ear")
        tap("Compare")
        compose.onAllNodesWithText("Play, up to", substring = true)[0].performScrollTo().performClick()
        compose.waitForIdle()
        shot("compare-asking")
        var asked = 0
        while (compose.onAllNodesWithText("Can’t tell").fetchSemanticsNodes().isNotEmpty() && asked < 40) {
            tap("Can’t tell")
            asked++
        }
        shot("compare-done")
        tap("Use this sound")
        assertNull(graph.sound.boostOverride.value)
        assertEquals(1, graph.sound.settings.value.earResults.size)
    }

    @Test
    fun measuringAMarkerGoesBack() {
        val before = graph.sound.settings.value.playerVolumeDb
        show(SettingsPage.LOUDNESS)
        tap("Measure")
        assertEquals(-50.0, graph.sound.settings.value.playerVolumeDb, 0.0)
        assertEquals(true, graph.sound.measuring.value)
        shot("measure")
        compose.onNodeWithText("Cancel").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(before, graph.sound.settings.value.playerVolumeDb, 0.0)
        assertEquals(false, graph.sound.measuring.value)
    }

    @Test
    fun magicFindsAndUndoes() {
        graph.sound.update { it.copy(gear = it.gear.copy(estimated = false, startingGainDb = 118.0)) }
        val before = graph.sound.settings.value
        show()
        tap("Magic finder")
        tap("Find my values")
        assertNotEquals(builtinProfileId(), graph.sound.settings.value.profileId)
        shot("magic-found")
        tap("Undo")
        assertEquals(builtinProfileId(), graph.sound.settings.value.profileId)
        assertEquals(before.groups, graph.sound.settings.value.groups)
        assertEquals(before.profiles.size, graph.sound.settings.value.profiles.size)
    }

    @Test
    fun exportImportAndReset() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        val curve = CurveStore(context).import("Mine", "iem", "20,60\n1000,62\n20000,55\n")
        graph.sound.update { it.copy(preampDb = -3.0, gear = it.gear.copy(iemCurveId = curve.id)) }
        val text = app.dreepy.core.exportJson(graph.sound.settings.value, CurveStore(context).imported())

        resetSettings(graph)
        assertEquals(0.0, graph.sound.settings.value.preampDb, 0.0)
        assertEquals(builtinProfileId(), graph.sound.settings.value.profileId)

        importSettings(context, graph, app.dreepy.core.readExport(text, 100.0)!!)
        val after = graph.sound.settings.value
        assertEquals(-3.0, after.preampDb, 0.0)
        assertEquals(curve.id, after.gear.iemCurveId)
        // a curve that is here already is used, not added again
        assertEquals(1, CurveStore(context).imported().size)
    }
}
