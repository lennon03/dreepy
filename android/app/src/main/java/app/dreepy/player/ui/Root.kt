package app.dreepy.player.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.AppGraph
import app.dreepy.player.library.Library
import app.dreepy.player.library.LibraryViews
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.combine
import app.dreepy.player.library.warmNames
import app.dreepy.player.playback.Player
import app.dreepy.player.ui.common.Actions
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.LocalDock
import app.dreepy.player.ui.common.LocalLibrary
import app.dreepy.player.ui.common.LocalPace
import app.dreepy.player.ui.common.LocalSolid
import app.dreepy.player.ui.common.Nav
import app.dreepy.player.ui.common.Page
import app.dreepy.player.ui.common.Sheets
import app.dreepy.player.ui.common.glass
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.common.opaque
import app.dreepy.player.ui.library.DetailPage
import app.dreepy.player.ui.library.LibraryScreen
import app.dreepy.player.ui.library.SearchPage
import app.dreepy.player.ui.player.AddSongs
import app.dreepy.player.ui.player.BottomBar
import app.dreepy.player.ui.player.MiniPlayer
import app.dreepy.player.ui.player.NowPlaying
import app.dreepy.player.ui.player.NowSheet
import app.dreepy.player.ui.player.PlayerVolume
import app.dreepy.player.ui.sound.SettingsPage
import app.dreepy.player.ui.sound.SettingsScreen
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.theme.Dreepy
import kotlin.coroutines.CoroutineContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

@Composable
fun Root(graph: AppGraph, nav: Nav, onBackground: () -> Unit) {
    val context = LocalContext.current
    val settings by graph.sound.settings.collectAsStateWithLifecycle()
    val volume = remember(graph) {
        object : PlayerVolume {
            override val db: Double get() = settings.playerVolumeDb
            override fun set(db: Double) = graph.sound.update { it.copy(playerVolumeDb = db) }
        }
    }
    Shell(
        graph.library, graph.player, nav, volume, UiPrefs.of(context), onBackground,
        settingsScreen = { page, onBack -> SettingsScreen(graph, page, onBack) },
    )
}

/** The library's albums and artists, built away from the main thread when the songs or playlists change. */
@Composable
private fun rememberViews(library: Library, compute: CoroutineContext): LibraryViews {
    var views by remember { mutableStateOf(LibraryViews(emptyList())) }
    LaunchedEffect(library) {
        // one build at a time, always of the newest: changes that come meanwhile do not pile up or cancel it
        combine(library.songs, library.playlists, ::Pair).conflate().collect { (songs, playlists) ->
            views = withContext(compute) {
                LibraryViews(songs, playlists).also {
                    warmNames(it.songs)
                    it.artists
                    it.albumByKey
                    it.songById
                    it.liked
                }
            }
            // a scan changes the library all the time; the lists need not follow each step
            if (library.scan.value.running) delay(1000)
        }
    }
    return views
}

/** The arrangement: the library, the pages over it, search, the floating player and bar, Now Playing and the sheets. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Shell(
    library: Library,
    player: Player,
    nav: Nav,
    volume: PlayerVolume,
    prefs: UiPrefs,
    onBackground: () -> Unit,
    compute: CoroutineContext = Dispatchers.Default,
    settingsScreen: @Composable (SettingsPage, () -> Unit) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val data = rememberViews(library, compute)
    val current = rememberUpdatedState(data)
    val act = remember(nav, library, player) { Actions(nav, library, player, scope) { current.value } }
    val env = remember(act, data) { Env(nav, act, data) }
    val state by player.state.collectAsStateWithLifecycle()
    val history by player.history.collectAsStateWithLifecycle()
    val position = player.position.collectAsStateWithLifecycle()
    val scan by library.scan.collectAsStateWithLifecycle()
    val folders by library.folders.collectAsStateWithLifecycle()
    val sheet = remember { NowSheet(scope) }
    val hasSong = state.current != null
    val currentId = state.current?.id

    // a menu kept over a turn of the phone would act through the screen that is gone
    LaunchedEffect(Unit) { nav.menu = null }
    LaunchedEffect(hasSong) { if (!hasSong) nav.noSong() }
    nav.message?.let { m -> LaunchedEffect(m) { delay(4000); nav.message = null } }
    // nothing open: the app goes to the background, it does not finish. The screens over this one register later and go first
    BackHandler { if (!nav.back()) onBackground() }

    CompositionLocalProvider(
        LocalLibrary provides library,
        LocalSolid provides prefs.solid,
        LocalPace provides if (prefs.fastAnimations) .5f else 1f,
    ) {
        val length = ms(350)
        LaunchedEffect(nav.now && hasSong) { sheet.settle(nav.now && hasSong, length) }
        Surface(Modifier.fillMaxSize(), color = Color.Black, contentColor = Dreepy.text) {
            Box(Modifier.fillMaxSize()) {
                var dockPx by remember { mutableStateOf(0) }
                val dock = with(LocalDensity.current) { dockPx.toDp() }
                val typing = WindowInsets.isImeVisible
                CompositionLocalProvider(LocalDock provides if (typing) 0.dp else dock) {
                    Main(env, nav, scan, folders.isEmpty(), currentId, state.playing, hasSong, settingsScreen)
                    if (!typing) Column(
                        Modifier.align(Alignment.BottomCenter).onSizeChanged { dockPx = it.height }.navigationBarsPadding().padding(top = 6.dp, bottom = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        nav.message?.let { Text(it, Modifier.padding(horizontal = 12.dp).fillMaxWidth().glass(androidx.compose.foundation.shape.RoundedCornerShape(16.dp)).padding(14.dp), color = Dreepy.error, fontSize = 13.sp) }
                        MiniPlayer(env, state, sheet)
                        BottomBar(env, hasSong)
                    }
                }
                if (hasSong && (nav.now || sheet.held || sheet.p > 0f)) NowPlaying(env, sheet, state, { position.value }, history, volume, prefs)
                AddSongs(env)
                Sheets(nav, act, data)
            }
        }
    }
}

/** What lies over the library: the settings or a detail page, and the search over those. */
private sealed class Over {
    data class Settings(val page: SettingsPage, val times: Int) : Over()
    data class Detail(val page: Page, val depth: Int) : Over()

    val level get() = when (this) { is Settings -> 1001; is Detail -> depth }
}

@Composable
private fun Main(
    env: Env,
    nav: Nav,
    scan: app.dreepy.player.library.ScanState,
    noFolders: Boolean,
    currentId: Long?,
    playing: Boolean,
    hasSong: Boolean,
    settingsScreen: @Composable (SettingsPage, () -> Unit) -> Unit,
) {
    val states = rememberSaveableStateHolder()
    val length = ms(260)
    Box(Modifier.fillMaxSize()) {
        LibraryScreen(env, scan, noFolders, currentId, hasSong)
        val settings = nav.settings
        val page = nav.page
        val over: Over? = when {
            settings != null -> Over.Settings(settings, nav.settingsTimes)
            page != null -> Over.Detail(page, nav.pages.size)
            else -> null
        }
        // deeper comes in from the right, shallower goes out to it
        AnimatedContent(
            over,
            Modifier.fillMaxSize(),
            transitionSpec = {
                val deeper = (targetState?.level ?: 0) >= (initialState?.level ?: 0)
                if (deeper) slideInHorizontally(tween(length)) { it } togetherWith fadeOut(tween(length))
                else (fadeIn(tween(length)) togetherWith slideOutHorizontally(tween(length)) { it })
            },
            label = "page",
        ) { o ->
            when (o) {
                null -> Box(Modifier)
                is Over.Settings -> Box(
                    Modifier.fillMaxSize().background(Dreepy.frame).opaque().padding(bottom = LocalDock.current)
                        .consumeWindowInsets(WindowInsets.navigationBars),
                ) { key(o.times) { settingsScreen(o.page) { nav.closeSettings() } } }
                is Over.Detail -> states.SaveableStateProvider("${o.depth}:${o.page}") { DetailPage(env, o.page, currentId, playing) }
            }
        }
        AnimatedVisibility(
            nav.searchOpen,
            enter = fadeIn(tween(length)) + slideInVertically(tween(length)) { it / 10 },
            exit = fadeOut(tween(length)),
        ) { SearchPage(env, currentId) }
    }
}
