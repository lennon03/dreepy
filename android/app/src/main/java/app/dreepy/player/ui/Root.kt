package app.dreepy.player.ui

import app.dreepy.player.ui.player.LocalDac
import app.dreepy.player.ui.library.LocalWishlist
import app.dreepy.player.ui.theme.LocalSongSize
import androidx.compose.ui.graphics.luminance
import app.dreepy.player.ui.theme.accented
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.core.view.WindowCompat
import androidx.compose.ui.platform.LocalView
import android.app.Activity
import app.dreepy.player.ui.library.pageArt
import app.dreepy.player.ui.common.rememberCoverPalette
import app.dreepy.player.ui.sound.ThemeMode
import app.dreepy.player.ui.theme.DreepyTheme
import app.dreepy.player.ui.theme.Recolour
import app.dreepy.player.ui.theme.LocalPalette
import app.dreepy.player.ui.theme.LightPalette
import app.dreepy.player.ui.theme.DarkPalette
import app.dreepy.player.ui.common.LocalCompute
import androidx.compose.foundation.layout.height
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.draw.drawBehind
import androidx.compose.animation.core.Animatable
import app.dreepy.player.ui.common.EaseOut
import androidx.compose.runtime.mutableFloatStateOf
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.peekBack
import app.dreepy.player.ui.common.LocalDepth
import app.dreepy.player.ui.common.LocalHero
import app.dreepy.player.ui.common.LocalArtistArt
import app.dreepy.player.ui.common.HeroCover
import app.dreepy.player.ui.common.Hero
import app.dreepy.player.ui.player.LocalTurns
import app.dreepy.player.ui.player.Turns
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
import app.dreepy.player.ui.common.LocalGround
import app.dreepy.player.ui.common.ground
import app.dreepy.player.ui.common.rememberGround
import app.dreepy.player.ui.common.rememberMotion
import app.dreepy.player.ui.common.Tiles
import app.dreepy.player.ui.common.LocalTiles
import app.dreepy.player.ui.common.LocalSpotLayer
import app.dreepy.player.ui.common.LocalMotion
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.SideEffect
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
import app.dreepy.player.ui.common.rememberBehind
import app.dreepy.player.ui.common.keptAs
import app.dreepy.player.ui.common.canFrost
import app.dreepy.player.ui.common.LocalBehind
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
import app.dreepy.player.ui.player.DockLayout
import app.dreepy.player.ui.player.SearchButton
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import app.dreepy.player.ui.player.Flight
import app.dreepy.player.ui.player.MiniSlot
import app.dreepy.player.ui.player.Way
import app.dreepy.player.ui.player.NowPlaying
import app.dreepy.player.ui.player.NowSheet
import app.dreepy.player.ui.player.PlayerVolume
import app.dreepy.player.ui.player.rememberAppVolume
import app.dreepy.player.ui.sound.SettingsPage
import app.dreepy.player.ui.sound.SettingsScreen
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.sound.addToAb
import app.dreepy.player.ui.theme.Dreepy
import kotlin.coroutines.CoroutineContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import androidx.compose.foundation.layout.Row
import app.dreepy.player.ui.common.TextButton
import androidx.compose.ui.platform.LocalAccessibilityManager
import app.dreepy.player.ui.common.sideInsets
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.text.style.TextOverflow

@Composable
fun Root(graph: AppGraph, nav: Nav, onBackground: () -> Unit) {
    val context = LocalContext.current
    val volume = rememberAppVolume(graph)
    Shell(
        graph.library, graph.player, nav, volume, UiPrefs.of(context), onBackground,
        compare = { added -> graph.sound.update { it.copy(abIds = addToAb(it.abIds, added.map { s -> s.id })) } },
        art = graph.art,
        wishlist = graph.wishlist,
        dac = graph.usb.ui,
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
    compare: ((List<app.dreepy.player.library.Song>) -> Unit)? = null,
    art: app.dreepy.player.art.ArtistArt? = null,
    wishlist: app.dreepy.player.wishlist.Wishlist? = null,
    dac: kotlinx.coroutines.flow.StateFlow<app.dreepy.player.usb.UsbUi>? = null,
    settingsScreen: @Composable (SettingsPage, () -> Unit) -> Unit,
) {
    val dark = when (prefs.theme) {
        ThemeMode.DARK -> true
        ThemeMode.LIGHT -> false
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
    }
    DreepyTheme((if (dark) DarkPalette else LightPalette).accented(prefs.accent), prefs.fineType) {
    val scope = rememberCoroutineScope()
    val data = rememberViews(library, compute)
    val current = rememberUpdatedState(data)
    val act = remember(nav, library, player) { Actions(nav, library, player, scope, { current.value }, compare) }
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
    LaunchedEffect(hasSong) {
        if (!hasSong) nav.noSong()
    }
    // long enough to read, and longer where the phone asks for more time
    val access = LocalAccessibilityManager.current
    fun stay(ms: Long, action: Boolean) = access?.calculateRecommendedTimeoutMillis(ms, containsText = true, containsControls = action) ?: ms
    nav.message?.let { m -> LaunchedEffect(m) { delay(stay(4000, false)); nav.message = null } }
    nav.undo?.let { u -> LaunchedEffect(u) { delay(stay(6000, true)); nav.undo = null } }
    // nothing open: the app goes to the background, it does not finish. The screens over this one register later and go first
    BackHandler { if (!nav.back()) onBackground() }

    // scrolling a list down folds the tabs away beside the mini player; scrolling back up brings them back
    var folded by remember { mutableStateOf(false) }
    val fold = remember { Animatable(0f) }
    val threshold = with(LocalDensity.current) { 48.dp.toPx() }
    val scrolls = remember(threshold) {
        object : NestedScrollConnection {
            private var run = 0f
            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                val dy = consumed.y
                if (dy != 0f) {
                    run = if ((dy < 0) != (run < 0)) dy else run + dy
                    if (run < -threshold) folded = true else if (run > threshold) folded = false
                }
                return Offset.Zero
            }
        }
    }
    val foldMs = if (rememberMotion(prefs)[Anim.TABS]) 280 else 0
    LaunchedEffect(folded) { fold.animateTo(if (folded) 1f else 0f, tween(foldMs, easing = EaseOut)) }
    LaunchedEffect(nav.list, nav.inside, nav.pages.size, nav.settings, nav.searchOpen, nav.home, nav.now) { folded = false }
    val motion = rememberMotion(prefs)
    val hero = remember { Hero() }
    val turns = remember { Turns() }
    turns.see(state)
    val tiles = remember { Tiles() }
    val pace = if (prefs.fastAnimations) .5f else 1f
    // what lay under Now Playing while it was open: it can only go back into a tile of that
    val under = Triple(nav.settings, nav.pages.size, nav.searchOpen)
    val opened = remember { arrayOfNulls<Any>(1) }
    val isOpen = nav.now // read here, so that this scope runs the effect when it changes
    SideEffect { if (isOpen) opened[0] = under }
    tiles.layer = if (nav.searchOpen) 2 else if (nav.settings != null) -1 else if (nav.page != null) 1 else 0
    // also at the very ends of its way, where the travelling copies still lie over it
    tiles.hidden = { spot -> sheet.flight.spot === spot && (sheet.held || sheet.running || sheet.p > 0f) }
    sheet.pace = pace
    sheet.plan = plan@{ closing ->
        if (!motion.flight) return@plan Flight(closing = closing)
        // no big cover to fly while the queue or the words are in its place
        val spot = if (nav.queue || nav.lyrics || (closing && opened[0] != Triple(nav.settings, nav.pages.size, nav.searchOpen))) null else tiles.find()
        val art = spot?.let { tiles.rect(it.art) }
        val screen = tiles.anchor?.size
        when {
            closing && prefs.closeFade -> Flight(Way.FADE, closing)
            closing && !motion.intoTile -> Flight(Way.MINI, closing)
            art != null && screen != null -> Flight(
                Way.TILE, closing, spot, art, tiles.rect(spot.title), tiles.rect(spot.artist),
                // closing, the library grows back into place; opening, it comes forward around the tile, past the screen
                libraryScale = if (closing) .88f else 1.5f,
                pivotX = art.center.x / screen.width, pivotY = art.center.y / screen.height,
            )
            else -> Flight(Way.MINI, closing)
        }
    }

    CompositionLocalProvider(
        LocalLibrary provides library,
        LocalCompute provides compute,
        LocalSolid provides prefs.solid,
        LocalPace provides pace,
        LocalMotion provides motion,
        LocalTiles provides tiles,
        LocalTurns provides turns,
        LocalHero provides hero,
        LocalArtistArt provides art,
        LocalWishlist provides wishlist,
        LocalDac provides dac,
        LocalSongSize provides prefs.songSize,
    ) {
        CompositionLocalProvider(LocalGround provides rememberGround(state.current, prefs.tint)) {
            LaunchedEffect(nav.now && hasSong) { sheet.settle(nav.now && hasSong) }
            val playerThere by remember { derivedStateOf { sheet.held || sheet.running || sheet.p > 0f } }
            // closing into a tile, the mini player waits until the cover has landed there
            val leaving by remember {
                derivedStateOf { sheet.flight.closing && sheet.flight.way == Way.TILE && sheet.p > .02f }
            }
            // a turned phone is low: the mini player and the tabs share one line
            val screen = LocalConfiguration.current
            val low = screen.screenWidthDp > screen.screenHeightDp && screen.screenHeightDp < 500
            Surface(Modifier.fillMaxSize().ground(), color = Color.Transparent, contentColor = Dreepy.text) {
                // what the floating parts and the sheets see, blurred, behind them
                val frost = canFrost && !prefs.solid
                val underSheets = rememberBehind()
                val underDock = rememberBehind()
                Box(Modifier.fillMaxSize()) {
                    // kept for the sheets only while one is up
                    val sheeted = nav.menu != null || nav.addTo != null || nav.nameBox != null || nav.confirm != null
                    Box(Modifier.fillMaxSize().keptAs(underSheets, frost && sheeted)) {
                    var dockPx by remember { mutableStateOf(0) }
                    tiles.floor = dockPx.toFloat()
                    val dock = with(LocalDensity.current) { dockPx.toDp() }
                    val typing = WindowInsets.isImeVisible
                    CompositionLocalProvider(LocalDock provides if (typing) 0.dp else dock) {
                        // behind Now Playing the library grows or shrinks about the tile and fades
                        Box(
                            Modifier.fillMaxSize().keptAs(underDock, frost).graphicsLayer {
                                val f = sheet.flight
                                val q = sheet.p
                                if (f.way == Way.TILE && q != 0f) {
                                    transformOrigin = TransformOrigin(f.pivotX, f.pivotY)
                                    scaleX = 1f + (f.libraryScale - 1f) * q
                                    scaleY = scaleX
                                    alpha = (1f - q * 1.6f).coerceIn(0f, 1f)
                                    compositingStrategy = CompositingStrategy.ModulateAlpha
                                }
                            },
                        ) {
                            Box(Modifier.fillMaxSize().nestedScroll(scrolls).onPlaced { tiles.anchor = it }) {
                                Box(Modifier.fillMaxSize().sideInsets()) {
                                    Main(env, nav, scan, folders.isEmpty(), currentId, state.playing, hasSong, settingsScreen)
                                }
                                HeroCover(hero)
                            }
                        }
                        val plain = LocalPalette.current
                        val onPage = nav.page.takeIf { nav.settings == null && !nav.searchOpen }
                        val covered = rememberCoverPalette(pageArt(env, onPage))
                        val floating = if (onPage is Page.Artist) DarkPalette.accented(prefs.accent) else covered ?: plain
                        // the status bar's icons read on what is under them
                        val view = LocalView.current
                        val barsLight = floating.light && !nav.now
                        SideEffect {
                            (view.context as? Activity)?.window?.let { WindowCompat.getInsetsController(it, view).isAppearanceLightStatusBars = barsLight }
                        }
                        val under = rememberUpdatedState(floating.frame)
                        if (!typing) Recolour(floating) { CompositionLocalProvider(LocalGround provides if (floating === plain) LocalGround.current else under) {
                            // the list thins out towards the foot, so that nothing shows between and beside the floating parts
                            val ground = LocalGround.current
                            Box(
                                Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(dock + 20.dp).drawBehind {
                                    val c = ground.value
                                    // on light the fade stays thin, so that what is under the glass shows through it
                                    val (mid, foot) = if (c.luminance() > .7f) .3f to .55f else .78f to .96f
                                    drawRect(Brush.verticalGradient(0f to c.copy(alpha = 0f), .45f to c.copy(alpha = mid), 1f to c.copy(alpha = foot)))
                                },
                            )
                            CompositionLocalProvider(LocalBehind provides underDock) { Column(
                                Modifier.align(Alignment.BottomCenter).onSizeChanged { dockPx = it.height }.navigationBarsPadding().sideInsets().padding(top = 6.dp, bottom = 8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                // over Now Playing they are drawn there instead
                                if (!nav.now) Notices(nav)
                                val mini: (@Composable () -> Unit)? = if (!hasSong) null else ({
                                    MiniSlot(env, state, sheet, !leaving, motion.miniSlide, { position.value }, Modifier.fillMaxWidth())
                                })
                                if (low) Row(Modifier.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    mini?.let { Box(Modifier.weight(1f)) { it() } }
                                    BottomBar(env, hasSong, Modifier.weight(1f))
                                    SearchButton(env)
                                } else DockLayout(
                                    { fold.value }, mini,
                                    { BottomBar(env, hasSong, Modifier.fillMaxWidth(), { fold.value }) { folded = false } },
                                    { SearchButton(env) },
                                )
                            } }
                        } }
                    }
                    if (hasSong && (nav.now || playerThere)) NowPlaying(env, sheet, state, { position.value }, history, volume, prefs)
                    AddSongs(env)
                    if (nav.now) Box(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().sideInsets().padding(bottom = 8.dp)) { Notices(nav) }
                    }
                    CompositionLocalProvider(LocalBehind provides underSheets) { Sheets(nav, act, data) }
                }
            }
        }
    }
    }
}

/** A removal that can be taken back, and a failure. */
@Composable
private fun Notices(nav: Nav) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        nav.undo?.let { u ->
            Row(
                Modifier.padding(horizontal = 12.dp).fillMaxWidth().glass(androidx.compose.foundation.shape.RoundedCornerShape(16.dp)).padding(start = 14.dp, end = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(u.message, Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }, fontSize = 14.sp, lineHeight = 20.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                TextButton({ nav.undo = null; u.run() }) { Text("Undo") }
            }
        }
        MessageBox(nav.message)
    }
}

/** The short line at the foot. It rises in and fades out, keeping its words while it goes. */
@Composable
private fun MessageBox(message: String?) {
    val box: @Composable (String) -> Unit = {
        Text(it, Modifier.padding(horizontal = 12.dp).fillMaxWidth().glass(androidx.compose.foundation.shape.RoundedCornerShape(16.dp)).padding(14.dp).semantics { liveRegion = LiveRegionMode.Polite }, color = Dreepy.error, fontSize = 14.sp, lineHeight = 20.sp)
    }
    if (!LocalMotion.current[Anim.MESSAGES]) {
        message?.let { box(it) }
        return
    }
    val last = remember { arrayOf("") }
    if (message != null) last[0] = message
    val rise = ms(200)
    val fall = ms(140)
    val from = with(LocalDensity.current) { 12.dp.roundToPx() }
    AnimatedVisibility(
        message != null,
        enter = fadeIn(tween(rise, easing = EaseOut)) + slideInVertically(tween(rise, easing = EaseOut)) { from },
        exit = fadeOut(tween(fall)),
    ) { box(last[0]) }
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
    val length = ms(260, Anim.SLIDES)
    val hero = LocalHero.current!!
    val tiles = LocalTiles.current!!
    val pages = LocalMotion.current[Anim.PAGES]
    // how far a Back gesture has drawn the first page off the library
    val drawn = remember { mutableFloatStateOf(0f) }
    // a page that slides over it draws the library a little way along
    val slides = LocalMotion.current[Anim.SLIDES]
    val covered = remember { Animatable(0f) }
    Box(Modifier.fillMaxSize()) {
        Box(
            Modifier.graphicsLayer {
                val v = drawn.floatValue
                val m = hero.move
                // gone before the page is there, back after it has left: the two are never read through each other
                alpha = if (m != null && m.depth == 1) (1f - 2f * hero.t.value).coerceAtLeast(0f) else if (v > 0f && v < 1f) .6f + .4f * v else 1f - .5f * covered.value
                if (m == null) translationX = -.22f * size.width * covered.value * (1f - v)
            },
        ) { LibraryScreen(env, scan, noFolders, currentId, hasSong) }
        val settings = nav.settings
        val page = nav.page
        val over: Over? = when {
            settings != null -> Over.Settings(settings, nav.settingsTimes)
            page != null -> Over.Detail(page, nav.pages.size)
            else -> null
        }
        val depth = if (over is Over.Settings) -1 else if (over == null) 0 else nav.pages.size
        val before = remember { intArrayOf(depth) }
        val move = remember(depth) {
            val from = before[0]
            before[0] = depth
            // an artist's page is a picture of its own: nothing flies into it
            if (pages && from >= 0 && depth >= 0 && nav.page !is Page.Artist) hero.decide(from, depth, tiles) else null
        }
        val forth = ms(320)
        val back = ms(260)
        LaunchedEffect(move) { if (move != null) hero.run(move, if (move.forward) forth else back) }
        LaunchedEffect(over != null, slides) {
            val to = if (over != null && slides && move == null) 1f else 0f
            if (slides && covered.value != to) covered.animateTo(to, tween(length, easing = EaseOut)) else covered.snapTo(to)
        }
        // deeper comes in from the right, shallower goes out to it; around a flying cover, they fade
        AnimatedContent(
            over,
            Modifier.fillMaxSize(),
            transitionSpec = {
                val deeper = (targetState?.level ?: 0) >= (initialState?.level ?: 0)
                if (move != null) fadeIn(tween(forth / 2, forth / 4)) togetherWith fadeOut(tween(back / 3))
                else if (deeper) slideInHorizontally(tween(length, easing = EaseOut)) { it } togetherWith fadeOut(tween(length))
                else (fadeIn(tween(length)) togetherWith slideOutHorizontally(tween(length, easing = EaseOut)) { it })
            },
            label = "page",
        ) { o ->
            when (o) {
                null -> Box(Modifier)
                is Over.Settings -> Box(
                    Modifier.fillMaxSize().background(Dreepy.frame).opaque().padding(bottom = LocalDock.current)
                        .consumeWindowInsets(WindowInsets.navigationBars),
                ) { key(o.times) { settingsScreen(o.page) { nav.closeSettings() } } }
                is Over.Detail -> {
                    // the page on top follows the finger; only the first one has the library to show under it
                    val top = o.depth == nav.pages.size && !nav.searchOpen && !nav.now && nav.settings == null &&
                        nav.menu == null && nav.addTo == null && nav.nameBox == null && nav.confirm == null && nav.selected == null && !nav.editing
                    val peek = peekBack(top, { if (o.depth == 1) drawn.floatValue = it }) { nav.back() }
                    Box(
                        Modifier.graphicsLayer {
                            val v = peek.value
                            translationX = v * .2f * size.width
                            scaleX = 1f - .08f * v
                            scaleY = scaleX
                        },
                    ) {
                        states.SaveableStateProvider("${o.depth}:${o.page}") {
                            CompositionLocalProvider(LocalSpotLayer provides 1, LocalDepth provides o.depth) { DetailPage(env, o.page, currentId, playing) }
                        }
                    }
                }
            }
        }
        AnimatedVisibility(
            nav.searchOpen,
            enter = fadeIn(tween(length)) + slideInVertically(tween(length)) { it / 10 },
            exit = fadeOut(tween(length)),
        ) { CompositionLocalProvider(LocalSpotLayer provides 2) { SearchPage(env, currentId) } }
    }
}
