package app.dreepy.player.ui

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.test.core.app.ApplicationProvider
import app.dreepy.player.AppGraph
import app.dreepy.player.head.HeadState
import app.dreepy.player.library.LIKED
import app.dreepy.player.library.Playlist
import app.dreepy.player.library.ScanState
import app.dreepy.player.library.Song
import app.dreepy.player.library.albumKeyOf
import app.dreepy.player.playback.Loop
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.playback.Position
import app.dreepy.player.playback.Repeat
import app.dreepy.player.ui.common.ConfirmBox
import app.dreepy.player.ui.common.NameBox
import app.dreepy.player.ui.common.Nav
import app.dreepy.player.ui.common.Page
import app.dreepy.player.ui.common.Undo
import app.dreepy.player.ui.head.HeadPage
import app.dreepy.player.ui.library.FakeLibrary
import app.dreepy.player.ui.library.FakePlayer
import app.dreepy.player.ui.library.Invented
import app.dreepy.player.ui.library.ListId
import app.dreepy.player.ui.player.PlayerVolume
import app.dreepy.player.ui.sound.EarSession
import app.dreepy.player.ui.sound.Preview
import app.dreepy.player.ui.sound.SettingsPage
import app.dreepy.player.ui.sound.SettingsScreen
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.theme.Dreepy
import app.dreepy.player.ui.theme.DreepyTheme
import com.github.takahirom.roborazzi.captureRoboImage
import kotlin.coroutines.EmptyCoroutineContext
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

private const val PHONE = "w411dp-h891dp-xhdpi"
private const val SMALL = "w360dp-h640dp-xhdpi"
private const val TURNED = "w891dp-h411dp-xhdpi"

/** Pictures of the states and sizes the other tests do not show: small, turned, large text, long names, empty, errors, sheets. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = PHONE, application = android.app.Application::class)
class LooksTest {
    @get:Rule
    val compose = createComposeRule()

    private var library = FakeLibrary()
    private val player = FakePlayer()
    private val nav = Nav()
    private val volume = object : PlayerVolume {
        override var db = -12.0
        override fun set(db: Double) { this.db = db }
    }

    private fun show(playing: Boolean = true) {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        val prefs = UiPrefs.of(context)
        prefs.seekBars = true
        prefs.backdrop = true
        if (playing) {
            val queue = library.songs.value.take(12)
            player.state.value = PlayerState(queue = queue, index = 2, playing = true, output = "Phone speaker")
            player.position.value = Position(64.0, queue[2].durationSec)
            player.history.value = queue.take(2)
        }
        val graph by lazy { AppGraph(context) }
        compose.setContent {
            DreepyTheme { Shell(library, player, nav, volume, prefs, {}, EmptyCoroutineContext) { page, back -> SettingsScreen(graph, page, back) } }
        }
        compose.waitForIdle()
    }

    private fun shot(name: String) {
        compose.mainClock.advanceTimeBy(1500)
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("build/screenshots/looks/$name.png")
    }

    private fun act(name: String, run: () -> Unit) {
        compose.runOnUiThread(run)
        shot(name)
    }

    /** The main screens one after the other. */
    private fun tour(size: String) {
        show()
        shot("$size-front")
        act("$size-songs") { nav.openList(ListId.TRACKS) }
        act("$size-albums") { nav.openList(ListId.ALBUMS) }
        act("$size-tree") { nav.openList(ListId.TREE) }
        act("$size-album") { nav.go(Page.Album(albumKeyOf(library.songs.value[2]))) }
        act("$size-menu") { nav.menu = menuOf(library.songs.value[2]) }
        act("$size-search") { nav.menu = null; nav.openSearch(); nav.query = "harbor" }
        act("$size-settings") { nav.openSettings(SettingsPage.SOUND) }
        act("$size-loudness") { nav.openSettings(SettingsPage.LOUDNESS) }
        act("$size-now") { nav.openLibrary(); nav.openNow() }
        act("$size-lyrics") { nav.lyrics = true }
        act("$size-queue") { nav.lyrics = false; nav.queue = true }
        act("$size-theatre") { nav.queue = false; nav.theatre = true }
        act("$size-theatre-art") { nav.theatreLyrics = false }
    }

    private fun menuOf(song: Song) = app.dreepy.player.ui.common.Actions(
        nav, library, player, kotlinx.coroutines.MainScope(), { app.dreepy.player.library.LibraryViews(library.songs.value, library.playlists.value) }, {},
    ).run { selectable(songMenu(song, listOf(song), 0), "1") { listOf(song) } }

    @Test
    @Config(qualifiers = SMALL)
    fun small() = tour("small")

    @Test
    @Config(qualifiers = TURNED)
    fun turned() = tour("turned")

    @Test
    fun largeText() {
        RuntimeEnvironment.setFontScale(1.6f)
        try {
            tour("large")
        } finally {
            RuntimeEnvironment.setFontScale(1f)
        }
    }

    @Test
    fun longNames() {
        val songs = Invented.songs(24).map {
            it.copy(
                title = "${it.title} (Live at the Old Lighthouse, Extended Remastered Anniversary Version)",
                artist = "${it.artist} with the Philharmonic Orchestra of the Northern Coast feat. Somebody Else",
                albumArtist = "${it.artist} with the Philharmonic Orchestra of the Northern Coast",
                album = "${it.album}: The Complete Recordings, Volume Two, Deluxe Edition", spatial = it.id % 3 == 0L, format = "eac3",
            )
        }
        library = FakeLibrary(songs, listOf(Playlist(1, LIKED, listOf(1)), Playlist(2, "Songs for a very long drive along the coast in November rain", listOf(2, 3, 4))))
        show()
        act("long-songs") { nav.openList(ListId.TRACKS) }
        act("long-albums") { nav.openList(ListId.ALBUMS) }
        act("long-album") { nav.go(Page.Album(albumKeyOf(library.songs.value[2]))) }
        act("long-playlist") { nav.go(Page.Playlist(2)) }
        act("long-edit") { nav.editing = true }
        act("long-add-to") { nav.editing = false; nav.addTo = listOf(1) }
        act("long-now") { nav.addTo = null; nav.openNow() }
        act("long-queue") { nav.queue = true }
    }

    @Test
    fun scanningAndErrors() {
        library = FakeLibrary(emptyList())
        library.scan.value = ScanState(running = true, done = 12, total = 480)
        show(playing = false)
        shot("empty-scanning")
        act("empty-error") { library.scan.value = ScanState(error = "No access to “Music”. Remove it and add it again.") }
        act("empty-search") { nav.openSearch() }
    }

    @Test
    fun emptyLists() {
        library = FakeLibrary(Invented.songs(24).map { it.copy(genre = null, plays = 0, playedAt = null) }, listOf(Playlist(1, LIKED, emptyList()), Playlist(2, "Sunday", emptyList())))
        show(playing = false)
        act("none-genres") { nav.openList(ListId.GENRES) }
        act("none-most") { nav.openList(ListId.MOST) }
        act("none-playlist") { nav.go(Page.Playlist(2)) }
        act("none-liked") { nav.go(Page.Liked) }
        act("search-empty") { nav.openSearch() }
        act("search-none") { nav.query = "zzz" }
    }

    @Test
    fun sheetsAndMessages() {
        show()
        act("sheet-front-menu") { compose.onAllNodesWithContentDescription("More")[0]; nav.message = "Could not rename: try again" }
        act("sheet-undo") { nav.message = null; nav.undo = Undo("Removed from Sunday") {} }
        act("sheet-name") { nav.undo = null; nav.nameBox = NameBox(2, "Sunday") }
        act("sheet-confirm") { nav.nameBox = null; nav.confirm = ConfirmBox("Delete “Sunday”?", "Its songs stay in the library.", "Delete") {} }
        act("sheet-add-to") { nav.confirm = null; nav.addTo = listOf(1) }
        act("sheet-tracks") { nav.addTo = null; nav.openList(ListId.TRACKS) }
        compose.onAllNodesWithContentDescription("Sort")[0].performClick()
        shot("sheet-sort")
        act("grid-picked") { nav.menu = null; nav.setZoom("tracks", 1); nav.toggleSelected("10") { listOf(library.songs.value[9]) }; nav.toggleSelected("18") { listOf(library.songs.value[17]) } }
        act("filtered") { nav.selected = null; nav.openSearch(); nav.query = "mira"; nav.filter = app.dreepy.player.ui.common.Kind.ALBUMS }
    }

    @Test
    fun nowPlayingStates() {
        show()
        act("now-playing") { nav.openNow() }
        act("now-measuring") { player.state.value = player.state.value.copy(measuring = .4f, shuffle = true, repeat = Repeat.ONE, loop = Loop(10.0, 20.0)) }
        act("now-error") { player.state.value = player.state.value.copy(measuring = null, loop = null, error = "This file cannot be played: the decoder gave up on it.") }
        act("now-pure") { player.state.value = player.state.value.copy(error = null, pure = true, output = "Moondrop Dawn Pro 2, 96 kHz") }
        act("now-queue-on") { nav.queue = true }
        act("now-no-lyrics") { library.lyricsText = null; nav.queue = false; nav.lyrics = true; player.state.value = player.state.value.copy(index = 4) }
        act("now-line") { nav.lyrics = false; UiPrefs.of(ApplicationProvider.getApplicationContext()).seekBars = false }
        UiPrefs.of(ApplicationProvider.getApplicationContext()).seekBars = true
    }

    @Test
    fun scrolledPageAndArtist() {
        show()
        act("page-album") { nav.go(Page.Album(albumKeyOf(library.songs.value[2]))) }
        compose.onRoot().performTouchInput { swipeUp(startY = height * .7f, endY = height * .2f) }
        shot("page-scrolled")
        act("page-artist") { nav.go(Page.Artist("Mira Solen")) }
        act("page-liked") { nav.go(Page.Liked) }
    }

    @Test
    @Config(qualifiers = "w411dp-h1600dp-xhdpi")
    fun guideAboutHead() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        EarSession.attach(context)
        Preview.view = "volume"
        val graph = AppGraph(context)
        compose.setContent { DreepyTheme { androidx.compose.runtime.CompositionLocalProvider(app.dreepy.player.ui.common.LocalCompute provides kotlin.coroutines.EmptyCoroutineContext) { SettingsScreen(graph, SettingsPage.GUIDE) {} } } }
        shot("guide")
        compose.onAllNodesWithText("USB DAC")[0].performClick()
        shot("guide-page")
    }

    @Test
    fun dialogs() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        EarSession.attach(context)
        val graph = AppGraph(context)
        compose.setContent { DreepyTheme { androidx.compose.runtime.CompositionLocalProvider(app.dreepy.player.ui.common.LocalCompute provides kotlin.coroutines.EmptyCoroutineContext) { SettingsScreen(graph, SettingsPage.LOUDNESS) {} } } }
        compose.onAllNodesWithText("Reset markers")[0].performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(500)
        compose.waitForIdle()
        com.github.takahirom.roborazzi.captureScreenRoboImage("build/screenshots/looks/dialog-confirm.png")
        compose.onAllNodesWithText("Cancel")[0].performClick()
        compose.waitForIdle()
        compose.onAllNodesWithContentDescription("Listening on")[0].performScrollTo().performClick()
        compose.mainClock.advanceTimeBy(500)
        compose.waitForIdle()
        com.github.takahirom.roborazzi.captureScreenRoboImage("build/screenshots/looks/dialog-pick.png")
    }

    @Test
    fun headTracker() {
        compose.setContent {
            DreepyTheme {
                Surface(Modifier.fillMaxSize(), color = Dreepy.frame, contentColor = Dreepy.text) {
                    HeadPage(HeadState("192.168.1.20:47802", "4821", "Studio PC"), true, {}, {})
                }
            }
        }
        shot("head")
    }
}
