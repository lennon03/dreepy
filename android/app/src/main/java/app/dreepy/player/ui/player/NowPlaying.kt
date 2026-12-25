package app.dreepy.player.ui.player

import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.usb.UsbUi
import kotlinx.coroutines.flow.StateFlow
import androidx.compose.runtime.staticCompositionLocalOf
import app.dreepy.player.ui.common.softShadow
import kotlinx.coroutines.delay
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.ui.input.pointer.PointerEventPass
import app.dreepy.player.ui.theme.accented
import app.dreepy.player.ui.theme.Recolour
import app.dreepy.player.ui.theme.DarkPalette
import app.dreepy.player.ui.sound.BackStyle
import androidx.compose.foundation.layout.Spacer
import androidx.compose.ui.draw.drawWithContent
import app.dreepy.player.ui.common.fadedEnd
import androidx.compose.foundation.basicMarquee
import androidx.compose.animation.core.spring
import app.dreepy.player.ui.common.LocalPace
import kotlin.coroutines.cancellation.CancellationException
import androidx.activity.compose.PredictiveBackHandler
import kotlin.math.abs
import kotlin.math.roundToInt
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.foundation.layout.offset
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.fadeOut
import androidx.compose.animation.fadeIn
import androidx.compose.animation.togetherWith
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.AnimatedContent
import app.dreepy.player.ui.common.EaseOut
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.readCover
import app.dreepy.player.ui.common.LocalLibrary
import androidx.compose.foundation.LocalIndication
import app.dreepy.player.ui.common.LikeStar
import app.dreepy.player.ui.common.LikeRing
import app.dreepy.player.ui.common.rememberLike
import app.dreepy.player.ui.common.popFill
import app.dreepy.player.ui.common.press
import app.dreepy.player.ui.common.pressSource
import androidx.activity.compose.BackHandler
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import kotlinx.coroutines.launch
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.toSize
import androidx.compose.ui.zIndex
import app.dreepy.player.library.Song
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.playback.Position
import app.dreepy.player.ui.common.Badge
import app.dreepy.player.ui.common.Cover
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.khz
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.sound.SettingsPage
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.theme.Dreepy
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.stateDescription
import app.dreepy.player.ui.common.sideInsets

private const val HANDLE_MS = 1000L

private fun spatialText(binaural: Boolean) = if (binaural) "Atmos binaural" else "Atmos"

/** What the DAC is driven at while Dreepy drives one; null otherwise. */
val LocalDac = staticCompositionLocalOf<StateFlow<UsbUi>?> { null }

/** The file's bit depth and rate against the DAC's: "File 24/96 → DAC 32/96 kHz". A lossy file has no bit depth. */
fun dacText(song: Song, dacRate: Int, dacBits: Int): String {
    val file = listOfNotNull(song.bits?.toString(), song.sampleRate?.let(::khz)).joinToString("/").ifEmpty { "?" }
    return "File $file → DAC $dacBits/${khz(dacRate)}\u00a0kHz"
}

/** The file's kind, as a badge: "FLAC 24/96". */
fun formatText(song: Song, pure: Boolean, binaural: Boolean, atmos: Boolean = true): String = listOfNotNull(
    buildString {
        append(song.format.uppercase())
        val rate = song.sampleRate
        if (rate != null) append(if (song.bits != null) " ${song.bits}/${khz(rate)}" else " ${khz(rate)}\u00a0kHz")
    }.ifBlank { null },
    if (song.spatial && atmos) spatialText(binaural) else null,
    if (pure) "Pure" else null,
    if (song.capped) "capped" else null,
).joinToString(" · ")

/**
 * Now Playing, a sheet over the whole screen: cover, song, seek, transport, volume, and at the foot lyrics, sound output and
 * queue, which take the cover's place in the same page. It follows the finger both ways.
 */
@Composable
fun NowPlaying(env: Env, sheet: NowSheet, state: PlayerState, position: () -> Position, history: List<Song>, volume: PlayerVolume, prefs: UiPrefs) =
    Recolour(DarkPalette.accented(prefs.accent)) { PlayerSheet(env, sheet, state, position, history, volume, prefs) }

@Composable
private fun PlayerSheet(env: Env, sheet: NowSheet, state: PlayerState, position: () -> Position, history: List<Song>, volume: PlayerVolume, prefs: UiPrefs) {
    val t = state.current ?: return
    val nav = env.nav
    val mode = if (nav.queue) "queue" else if (nav.lyrics) "lyrics" else "art"
    var root by remember { mutableStateOf(Offset.Zero) }
    var cover by remember { mutableStateOf(Rect.Zero) }
    var titleAt by remember { mutableStateOf(Rect.Zero) }
    var artistAt by remember { mutableStateOf(Rect.Zero) }
    val screen = LocalConfiguration.current
    val still = LocalMotion.current.still
    // a turned phone: the cover beside the controls
    val wide = screen.screenWidthDp > screen.screenHeightDp
    val short = screen.screenHeightDp < 700
    // how much of the controls shows: they come in after the cover has started to grow. Read in layer blocks only
    val shown = { ((sheet.p - .3f) / .6f).coerceIn(0f, 1f) }
    // controls fade, and out of a tile they also settle from slightly smaller
    val fading = Modifier.graphicsLayer {
        val s = shown()
        alpha = s
        if (sheet.flight.way == Way.TILE) {
            scaleX = .92f + .08f * s
            scaleY = scaleX
        }
    }
    // a title or artist that travels from the tile's to its own place; without one in the tile, it fades with the rest
    fun traveller(place: () -> Rect, origin: (Flight) -> Rect?) = Modifier.graphicsLayer {
        val f = sheet.flight
        val from = origin(f)
        val to = place()
        if (f.way == Way.TILE && from != null) {
            val q = sheet.p
            if (to.height <= 0f) {
                alpha = 0f
            } else {
                transformOrigin = TransformOrigin(0f, 0f)
                translationX = (1 - q) * (from.left - to.left)
                translationY = (1 - q) * (from.top - to.top)
                val k = from.height / to.height
                scaleX = k + (1 - k) * q
                scaleY = scaleX
            }
        } else alpha = shown()
    }
    val words = Words(
        Modifier.onGloballyPositioned { titleAt = Rect(it.positionInRoot() - root, it.size.toSize()) }.then(traveller({ titleAt }) { it.title }),
        Modifier.onGloballyPositioned { artistAt = Rect(it.positionInRoot() - root, it.size.toSize()) }.then(traveller({ artistAt }) { it.artist }),
        Modifier.graphicsLayer { alpha = shown() },
    )
    if (nav.now) NowBack(env, sheet)

    val queueOpen by rememberUpdatedState(nav.queue)
    val swipe = remember { Swipe() }
    var touches by remember { mutableIntStateOf(0) }
    val library = LocalLibrary.current
    val turns = LocalTurns.current
    // cover, lyrics and queue trade places: 0 the cover, 1 a panel. The big cover is what becomes the header's small one
    val motion = LocalMotion.current
    val trade = motion[Anim.PANELS] && nav.now
    val want = if (mode == "art") 0f else 1f
    val k = remember { Animatable(want) }
    val opening = ms(300)
    val closing = ms(240)
    // a swipe up from the cover draws the queue in with it, over 240 dp; let go too early, it goes back
    var pulled by remember { mutableStateOf(false) }
    val pulling = rememberUpdatedState(trade && mode == "art")
    val scope = rememberCoroutineScope()
    LaunchedEffect(want, trade, pulled) {
        if (pulled) return@LaunchedEffect
        if (!trade) k.snapTo(want) else k.animateTo(want, tween(if (want == 1f) opening else closing, easing = EaseOut))
    }
    val traded = { if (trade) k.value else want }
    val coming = { ((traded() - .3f) / .7f).coerceIn(0f, 1f) }
    val artShows by remember(mode, trade) { derivedStateOf { mode == "art" || (trade && k.value < 1f) } }
    val panelShows by remember(mode, trade) { derivedStateOf { mode != "art" || (trade && k.value > 0f) } }
    // the panel that was last open, for while it leaves
    val last = remember { arrayOf("lyrics") }
    if (mode != "art") last[0] = mode
    var stageAt by remember { mutableStateOf(Rect.Zero) }
    var whoAt by remember { mutableStateOf(Rect.Zero) }
    var headAt by remember { mutableStateOf(Rect.Zero) }
    val toHead = Modifier.graphicsLayer {
        val q = traded()
        if (q > 0f && cover.width > 0 && headAt.width > 0) {
            transformOrigin = TransformOrigin(0f, 0f)
            translationX = q * (headAt.left - cover.left)
            translationY = q * (headAt.top - cover.top)
            scaleX = 1f + (headAt.width / cover.width - 1f) * q
            scaleY = scaleX
        }
    }
    // paused, the cover draws back a little; it comes forward again with the music
    val rests = motion[Anim.REST]
    val rest = remember { Animatable(if (rests && !state.playing) 1f else 0f) }
    val pace = LocalPace.current
    LaunchedEffect(state.playing, rests) { rest.animateTo(if (rests && !state.playing) 1f else 0f, if (state.playing) spring(.7f, 260f / (pace * pace), .002f) else spring(1f, 200f / (pace * pace), .002f)) }
    // the cover as the whole ground: only upright, and only once the sheet is up and the cover has its own place; until then
    // the square one travels, and the two trade places
    val fullCover = prefs.backStyle == BackStyle.COVER && !wide
    val whole = { if (!fullCover) 0f else ((sheet.p - .8f) / .2f).coerceIn(0f, 1f) * (1f - traded() * 3f).coerceIn(0f, 1f) }
    val bigCover: @Composable (Dp) -> Unit = { side ->
        Box(
            Modifier.fillMaxSize().graphicsLayer {
                alpha = 1f - whole()
                val f = sheet.flight
                // the mini player's cover, where the sheet's own movement leaves it; or the tile's
                val from = when (f.way) {
                    Way.MINI -> sheet.miniArt.translate(0f, -sheet.mini.top)
                    Way.TILE -> f.art
                    else -> return@graphicsLayer
                }
                val q = sheet.p
                if (cover.width <= 0) {
                    if (f.way == Way.TILE) alpha = 0f
                } else if (q != 1f && from.width > 0) {
                    transformOrigin = TransformOrigin(0f, 0f)
                    translationX = (1 - q) * (from.left - cover.left)
                    translationY = (1 - q) * (from.top - cover.top)
                    val grown = from.width / cover.width + (1 - from.width / cover.width) * q
                    scaleX = grown
                    scaleY = grown
                }
            },
        ) {
            SongTurn(
                t, Modifier.fillMaxSize(), shift = { size.width * .24f }, small = .08f, swipe = swipe,
                prepare = { readCover(library, it, 1024) },
            ) { s ->
                Cover(
                    s, 1024,
                    Modifier.fillMaxSize().graphicsLayer { if (!still && s.id == t.id && swipe.id == s.id) swiped(swipe.x) }.graphicsLayer {
                        val f = sheet.flight
                        val q = sheet.p.coerceIn(0f, 1f)
                        val there = traded()
                        // paused, it rests: only in its place, on its way to a tile or the header it is whole
                        val small = 1f - .16f * rest.value * q * (1f - there)
                        scaleX = small
                        scaleY = small
                        shadowElevation = 30.dp.toPx()
                        clip = true
                        // drawn smaller, its corners would shrink with it: they stay those of what it comes from or goes to
                        shape = when {
                            cover.width <= 0f -> Round
                            q < 1f -> {
                                val from = if (f.way == Way.TILE) f.art.width else if (f.way == Way.MINI) sheet.miniArt.width else cover.width
                                cornerAt(if (f.way == Way.TILE) 10f else if (f.way == Way.MINI) 6f else 12f, from / cover.width, q)
                            }
                            there > 0f -> cornerAt(8f, headAt.width / cover.width, 1f - there)
                            else -> Round
                        }
                    }.drawWithContent {
                        drawContent()
                        // and it dims into the playing tile's shade as it lands
                        val f = sheet.flight
                        if (f.way == Way.TILE && f.closing) {
                            val dim = (1f - sheet.p * 5f).coerceIn(0f, 1f)
                            if (dim > 0f) drawRect(Color.Black, alpha = .54f * dim)
                        }
                    },
                    0.dp, fallbackSize = side / 3, standIn = true,
                )
            }
        }
    }
    val stage: @Composable (Modifier) -> Unit = { modifier ->
        Box(modifier.padding(vertical = 4.dp).onGloballyPositioned { stageAt = it.boundsInRoot().translate(-root) }) {
            if (panelShows) Column(Modifier.fillMaxSize().graphicsLayer { alpha = shown() }) {
                val arriving = Modifier.graphicsLayer { alpha = coming() }
                Who(
                    env, t, state, compact = true,
                    Words(
                        title = arriving, artist = arriving, rest = arriving,
                        cover = Modifier.onGloballyPositioned { headAt = it.boundsInRoot().translate(-root) }
                            // the big cover stands for it until it has arrived
                            .graphicsLayer { alpha = if (traded() >= 1f) 1f else 0f },
                    ),
                )
                Box(
                    Modifier.weight(1f).graphicsLayer {
                        val a = coming()
                        alpha = a
                        translationY = (1 - a) * 24.dp.toPx()
                    },
                ) {
                    val slide = ms(260)
                    val dx = with(LocalDensity.current) { 16.dp.roundToPx() }
                    AnimatedContent(
                        last[0], Modifier.fillMaxSize(),
                        transitionSpec = {
                            if (!trade) EnterTransition.None togetherWith ExitTransition.None
                            else (fadeIn(tween(slide)) + slideInHorizontally(tween(slide)) { if (targetState == "queue") dx else -dx }) togetherWith fadeOut(tween(slide))
                        },
                        label = "panel",
                    ) { panel ->
                        if (panel == "queue") Queue(env, state, history, Modifier.fillMaxSize())
                        else Box(Modifier.fillMaxSize().padding(top = 8.dp)) {
                            LyricsPanel(env.act.library, t, prefs.lyricsWeb, state.playing, { position().timeSec }) { env.act.player.seek(it) }
                        }
                    }
                }
            }
            if (artShows) {
                if (mode == "art") BoxWithConstraints(Modifier.fillMaxSize().padding(start = 28.dp, end = 28.dp, bottom = if (wide) 12.dp else 20.dp), contentAlignment = Alignment.Center) {
                    val side = min(maxWidth, maxHeight)
                    Box(
                        Modifier.size(side).onGloballyPositioned { cover = it.boundsInRoot().translate(-root) }.then(toHead)
                            .swipeSongs(swipe, t.id, { env.act.player.next() }, { env.act.player.prev() }),
                    ) {
                        // what lifts the cover off a backdrop of its own colours; it rests with it, and is not there in flight
                        Box(
                            Modifier.fillMaxSize().graphicsLayer {
                                alpha = ((sheet.p - .85f) / .15f).coerceIn(0f, 1f) * (1f - whole()) * (1f - traded())
                                val small = 1f - .16f * rest.value
                                scaleX = small
                                scaleY = small
                            }.softShadow(RoundedCornerShape(12.dp), strength = .55f, spread = 34.dp, drop = 16.dp),
                        )
                        bigCover(side)
                    }
                } else {
                    // leaving for the header: drawn where it was, over the panel that comes in
                    val side = with(LocalDensity.current) { cover.width.toDp() }
                    Box(
                        Modifier.offset { IntOffset((cover.left - stageAt.left).roundToInt(), (cover.top - stageAt.top).roundToInt()) }
                            .size(side).then(toHead).clearAndSetSemantics {},
                    ) { bigCover(side) }
                    // and the big title and artist go out where they stood
                    Box(
                        Modifier.offset { IntOffset((whoAt.left - stageAt.left).roundToInt(), (whoAt.top - stageAt.top).roundToInt()) }
                            .width(with(LocalDensity.current) { whoAt.width.toDp() })
                            .graphicsLayer { alpha = (1f - traded() * 2.5f).coerceIn(0f, 1f) }.clearAndSetSemantics {},
                    ) { Who(env, t, state, compact = false) }
                }
            }
        }
    }
    // the controls keep to the foot: when the volume row leaves or comes back, they glide to their new place
    var volumePx by remember { mutableIntStateOf(0) }
    val hasVolume = true
    val had = remember { booleanArrayOf(hasVolume) }
    val glide = remember(hasVolume) {
        val changed = had[0] != hasVolume
        had[0] = hasVolume
        Animatable(if (changed && trade) (if (hasVolume) volumePx else -volumePx).toFloat() else 0f)
    }
    LaunchedEffect(glide) { glide.animateTo(0f, tween(opening, easing = EaseOut)) }
    val moved = Modifier.graphicsLayer { translationY = glide.value }
    val controls: @Composable ColumnScope.() -> Unit = {
            if (mode == "art") Box(
                Modifier.heightIn(min = if (short) 46.dp else 60.dp).onGloballyPositioned { whoAt = it.boundsInRoot().translate(-root) }
                    .graphicsLayer { alpha = 1f - traded() },
            ) { Who(env, t, state, compact = false, words) }

            Box(Modifier.fillMaxWidth().then(moved).then(fading).padding(top = if (short) 2.dp else 8.dp).zIndex(1f)) {
                SeekBar(
                    env.act.library, t, position, state.playing, prefs.seekBars, state.measuring == null, short,
                    loose = prefs.seekLoose,
                    onSeek = { env.act.player.seek(it) },
                ) {
                    // what is being worked out takes the place of what the file is, so that nothing moves
                    val measuring = state.measuring
                    // a tap trades what the file is for where the sound goes, and back
                    val toOutput = prefs.badgeOutput && state.output.isNotBlank()
                    val dac = LocalDac.current?.collectAsStateWithLifecycle()?.value?.takeIf { it.active }?.status
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Row(
                            Modifier.clip(RoundedCornerShape(5.dp)).background(Color.White.copy(alpha = .10f))
                                .clickable(onClickLabel = if (toOutput) "Show the file type" else "Show the sound output", role = Role.Button, enabled = measuring == null) { prefs.badgeOutput = !toOutput }
                                .padding(horizontal = 7.dp, vertical = 2.dp),
                            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            if (measuring == null) Icon(if (toOutput) Ic.Headphones else Ic.WaveLow, size = 11.dp, color = Color.White.copy(alpha = .62f))
                            Text(
                                if (measuring != null) "Measuring loudness… ${(measuring * 100).toInt()}%" else if (toOutput) dac?.let { dacText(t, it.rate, it.bits) } ?: state.output else formatText(t, state.pure, state.binaural, atmos = false),
                                fontSize = 11.sp, lineHeight = 15.sp, fontWeight = FontWeight.SemiBold, color = Color.White.copy(alpha = .62f), maxLines = 1,
                            )
                        }
                        // how an Atmos song is rendered is a tap away
                        if (measuring == null && t.spatial) Row(
                            Modifier.clip(RoundedCornerShape(5.dp)).background(Color.White.copy(alpha = .18f))
                                .clickable(onClickLabel = "Spatial audio renderer", role = Role.Button) { nav.openSettings(SettingsPage.SPATIAL) }
                                .padding(horizontal = 7.dp, vertical = 2.dp),
                            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(Ic.Cube, size = 11.dp, color = Color.White.copy(alpha = .85f))
                            Text(spatialText(state.binaural), fontSize = 11.sp, lineHeight = 15.sp, fontWeight = FontWeight.SemiBold, color = Color.White.copy(alpha = .85f), maxLines = 1)
                        }
                    }
                }
            }
            state.loop?.let { loop ->
                Row(Modifier.align(Alignment.CenterHorizontally).then(moved).then(fading), verticalAlignment = Alignment.CenterVertically) {
                    Text("A–B loop", fontSize = 12.sp, color = Color.White.copy(alpha = .75f))
                    IconBtn(Ic.X, "End the A-B loop", { env.act.player.setLoop(null) }, iconSize = 14.dp)
                }
            }
            Row(
                Modifier.fillMaxWidth().height(if (short) 62.dp else 84.dp).then(moved).then(fading),
                horizontalArrangement = Arrangement.spacedBy(46.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val h = if (short) 56.dp else 76.dp
                IconBtn(Ic.PlayerTrackPrev, "Previous track", { turns.ask(-1); env.act.player.prev() }, size = h, iconSize = 42.dp, nudge = -1)
                IconBtn(if (state.playing) Ic.PlayerPause else Ic.PlayerPlay, if (state.playing) "Pause" else "Play", { env.act.player.toggle() }, size = h, iconSize = 54.dp)
                IconBtn(Ic.PlayerTrackNext, "Next track", { turns.ask(1); env.act.player.next() }, size = h, iconSize = 42.dp, nudge = 1)
            }
            // back from the queue it shows as the controls above it make room
            val room = Modifier.graphicsLayer { alpha = if (volumePx > 0) (1f - abs(glide.value) / volumePx).coerceIn(0f, 1f) else 1f }
            Box(Modifier.onSizeChanged { volumePx = it.height }.then(room)) {
                if (state.pure) Text(
                    "Pure: set the volume on the DAC", Modifier.fillMaxWidth().then(fading).padding(12.dp),
                    fontSize = 12.sp, color = Color.White.copy(alpha = .75f), textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
                else VolumeRow(volume, fading)
            }
            Row(Modifier.fillMaxWidth().then(fading).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceAround) {
                Foot(Ic.Microphone2, "Lyrics", short, on = mode == "lyrics") {
                    nav.lyrics = nav.queue || !nav.lyrics
                    nav.queue = false
                }
                Foot(Ic.Headphones, "Sound output", short, text = state.output) {
                    nav.menu = listOf(
                        app.dreepy.player.ui.common.MenuItem("Sound settings", Ic.Adjustments) { nav.openSettings(SettingsPage.SOUND) },
                        app.dreepy.player.ui.common.MenuItem("Loudness and volume limit", Ic.Volume) { nav.openSettings(SettingsPage.LOUDNESS) },
                        app.dreepy.player.ui.common.MenuItem("USB DAC output", Ic.Plug) { nav.openSettings(SettingsPage.USB) },
                    )
                }
                Foot(Ic.Queue, "Queue", short, on = mode == "queue") {
                    if (nav.queue) nav.closeQueue() else nav.queue = true
                }
            }
            Spacer(Modifier.height(if (short) 8.dp else 14.dp))
    }
    Box(
        Modifier.fillMaxSize().onSizeChanged { sheet.height = it.height.toFloat() }
            .graphicsLayer {
                val q = sheet.p
                when (sheet.flight.way) {
                    // the sheet shrinks to the mini player itself, so the bars under it are never covered
                    Way.MINI -> {
                        translationY = (1 - q) * sheet.travel
                        if (q < 1f) {
                            shape = IntoMini(q.coerceAtLeast(0f), sheet.mini)
                            clip = true
                            alpha = (q * 5f).coerceIn(0f, 1f)
                        }
                    }
                    Way.FADE -> {
                        translationY = (1 - q) * sheet.travel
                        alpha = q.coerceIn(0f, 1f)
                    }
                    Way.TILE -> {}
                }
            }
            .onGloballyPositioned { root = it.positionInRoot() }
            .pointerInput(sheet) {
                // down closes (the queue first); up opens the queue
                val velocity = VelocityTracker()
                var total = 0f
                var moving = false
                var pull = false
                detectVerticalDragGestures(
                    onDragStart = { velocity.resetTracking(); total = 0f; moving = false; pull = false },
                    onDragEnd = {
                        val vy = velocity.calculateVelocity().y
                        if (pull) {
                            if (!(total < -60.dp.toPx() || vy < -500.dp.toPx())) nav.queue = false
                            pulled = false
                        } else if (moving) {
                            if (!sheet.release(vy)) nav.closeNow()
                        } else if (queueOpen) {
                            if (total > 60.dp.toPx() || vy > 500.dp.toPx()) nav.closeQueue()
                        } else if (total < -60.dp.toPx() || vy < -500.dp.toPx()) nav.queue = true
                    },
                    onDragCancel = {
                        if (moving) sheet.release(0f)
                        if (pull) {
                            nav.queue = false
                            pulled = false
                        }
                    },
                ) { change, dy ->
                    velocity.addPosition(change.uptimeMillis, change.position)
                    change.consume()
                    if (!moving && total == 0f && dy > 0 && !queueOpen) {
                        moving = true
                        sheet.begin()
                    }
                    if (!moving && !pull && total == 0f && dy < 0 && !queueOpen && pulling.value) {
                        pull = true
                        pulled = true
                        nav.queue = true
                    }
                    total += dy
                    if (moving) sheet.drag(dy)
                    if (pull) {
                        val to = (-total / 240.dp.toPx()).coerceIn(0f, 1f)
                        scope.launch { k.snapTo(to) }
                    }
                }
            }
            .semantics { contentDescription = "Now Playing" }
            // any finger, whatever it is for, brings the handle back; it is only watched, never taken
            .pointerInput(Unit) { awaitEachGesture { awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial); touches++ } },
    ) {
        // out of a tile the background itself comes and goes; the sheet brings it along otherwise
        val behind = Modifier.graphicsLayer {
            alpha = if (sheet.flight.way == Way.TILE) (sheet.p * 1.5f).coerceIn(0f, 1f) else 1f
        }
        Box(Modifier.fillMaxSize().then(behind).background(Color(0xFF121213)))
        Backdrop(t, prefs.backStyle, prefs.backLight, Modifier.fillMaxSize().graphicsLayer {
            alpha = (sheet.p * if (sheet.flight.way == Way.TILE) 1.5f else 3f).coerceIn(0f, 1f)
        })
        if (fullCover) FullCover(t, Modifier.fillMaxSize().graphicsLayer { alpha = whole() })
        Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().sideInsets()) {
            Box(
                Modifier.align(Alignment.CenterHorizontally).width(96.dp).height(if (short) 18.dp else 28.dp).graphicsLayer { alpha = shown() }
                    .clickable(role = Role.Button) { nav.closeNow() }.semantics { contentDescription = "Collapse" },
                contentAlignment = Alignment.Center,
            ) {
                // the handle shows how to leave, then gets out of the way; where it was still closes
                val hint = remember { Animatable(1f) }
                LaunchedEffect(touches, nav.now) {
                    hint.animateTo(1f, tween(150))
                    delay(HANDLE_MS)
                    hint.animateTo(0f, tween(500))
                }
                Box(Modifier.size(40.dp, 5.dp).graphicsLayer { alpha = hint.value }.clip(RoundedCornerShape(3.dp)).background(Color.White.copy(alpha = .4f)))
            }

            if (wide) Row(Modifier.weight(1f)) {
                stage(Modifier.weight(1f).fillMaxHeight())
                Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.Center) { controls() }
            } else {
                stage(Modifier.weight(1f).fillMaxWidth())
                controls()
            }
        }
    }
}



/** Back closes what is on top; drawn by the finger, Now Playing starts down with it. */
@Composable
private fun NowBack(env: Env, sheet: NowSheet) {
    val nav = env.nav
    if (!LocalMotion.current[Anim.BACK]) {
        BackHandler { nav.back() }
        return
    }
    PredictiveBackHandler { events ->
        val whole = { !nav.queue && !nav.adding && nav.menu == null && nav.addTo == null && nav.nameBox == null && nav.confirm == null }
        var taken = false
        try {
            events.collect {
                if (!taken && whole()) {
                    sheet.begin()
                    taken = true
                }
                if (taken) sheet.peek(1f - .2f * it.progress)
            }
            if (taken) sheet.done()
            nav.back()
        } catch (e: CancellationException) {
            if (taken) sheet.backUp()
            throw e
        }
    }
}

@Composable
private fun Foot(icon: Ic, label: String, small: Boolean, on: Boolean = false, text: String = "", onClick: () -> Unit) {
    val source = pressSource()
    Column(
        Modifier.width(116.dp).press(source, .94f).clip(RoundedCornerShape(10.dp)).clickable(source, LocalIndication.current, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label; selected = on; if (text.isNotEmpty()) stateDescription = text }.height(48.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        Box(Modifier.size(if (small) 34.dp else 38.dp).popFill(on, Color.White.copy(alpha = .85f), 19.dp), contentAlignment = Alignment.Center) {
            Icon(icon, size = 24.dp, color = if (on) Color(0xFF222222) else Color.White.copy(alpha = .62f))
        }
    }
}

private val Round = RoundedCornerShape(12.dp)

/** The sheet's outline on the way down: at `q` = 0 the mini player's (the sheet's top is moved there), at 1 the screen. */
private class IntoMini(private val q: Float, private val mini: Rect) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        if (mini.height <= 0f) return Outline.Rectangle(Rect(Offset.Zero, size))
        val r = with(density) { 28.dp.toPx() }
        return Outline.Rounded(
            RoundRect(
                left = mini.left * (1 - q), top = 0f,
                right = size.width - (size.width - mini.right) * (1 - q),
                bottom = mini.height + (size.height - mini.height) * q,
                cornerRadius = CornerRadius(r),
            ),
        )
    }
}

/** The big cover's corners on its way from something with `corner`, drawn at `scale` of its size; `q`: 1, in its place. */
private fun cornerAt(corner: Float, scale: Float, q: Float) =
    if (scale <= 0f) Round else RoundedCornerShape((corner + (12f - corner) * q).dp / (scale + (1 - scale) * q))

/** What each part of `Who` does while Now Playing comes and goes. */
private class Words(
    val title: Modifier = Modifier,
    val artist: Modifier = Modifier,
    val rest: Modifier = Modifier,
    /** The header's small cover. */
    val cover: Modifier = Modifier,
)

/** The small round buttons beside the title: a faint glass disc, a finger-sized target around it. */
@Composable
private fun RoundBtn(label: String, onClick: () -> Unit, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val source = pressSource()
    Box(
        modifier.size(44.dp).press(source, .9f).clip(CircleShape).clickable(source, LocalIndication.current, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(32.dp).clip(CircleShape).background(Color.White.copy(alpha = .14f)), contentAlignment = Alignment.Center) { content() }
    }
}

/** Red that reads on the cover's colours too. */
private val Error = Color(0xFFFFB4AB)

/** Title, artist, a problem; like and more. */
@Composable
private fun Who(env: Env, t: Song, state: PlayerState, compact: Boolean, words: Words = Words()) {
    val nav = env.nav
    val motion = LocalMotion.current
    val liked = t.id in env.data.liked
    Row(Modifier.fillMaxWidth().padding(horizontal = if (compact) 22.dp else 28.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        val library = LocalLibrary.current
        if (compact) SongTurn(
            t, words.cover.size(56.dp).clickable(role = Role.Button) { nav.queue = false; nav.lyrics = false }.semantics { contentDescription = "Show cover" },
            shift = { size.width * .24f }, small = .08f, prepare = { readCover(library, it, 96) },
        ) { Cover(it, 96, Modifier.size(56.dp), 8.dp) }
        Column(Modifier.weight(1f)) {
            SongTurn(t, words.title, shift = { 16.dp.toPx() }, wait = 40, length = 200) {
                // a title too long for its place runs past twice, then rests
                val runs = motion[Anim.MARQUEE] && nav.now
                Text(it.title, Modifier.semantics { heading() }.then(if (runs) Modifier.fillMaxWidth().fadedEnd(18.dp).basicMarquee(iterations = 2, initialDelayMillis = 2000, repeatDelayMillis = 3000, velocity = 36.dp) else Modifier), fontSize = if (compact) 16.sp else 23.sp, letterSpacing = if (compact) 0.sp else (-.4).sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = if (runs) TextOverflow.Clip else TextOverflow.Ellipsis)
            }
            SongTurn(t, words.artist.clickable(onClickLabel = "Go to artist", role = Role.Button) { env.act.goArtist(t) }, shift = { 16.dp.toPx() }, wait = 40, length = 200) {
                Text(it.artist, fontSize = if (compact) 14.sp else 19.sp, color = Color.White.copy(alpha = .62f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            state.error?.let {
                Text(it, words.rest.semantics { liveRegion = LiveRegionMode.Polite }, fontSize = 13.sp, color = Error, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        val like = rememberLike(t.id)
        LikeRing(like, Dreepy.lit, words.rest) {
            RoundBtn(if (liked) "Unlike" else "Like", { like.tap(liked); env.act.toggleLike(listOf(t.id)) }) {
                LikeStar(like, liked, 18.dp, Dreepy.lit, Color.White)
            }
        }
        RoundBtn("More", { nav.menu = env.act.songMenu(t) }, words.rest) { Icon(Ic.Dots, size = 18.dp, color = Color.White) }
    }
}

