package app.dreepy.player.ui.player

import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.readCover
import app.dreepy.player.ui.common.LocalLibrary
import androidx.compose.foundation.LocalIndication
import app.dreepy.player.ui.common.Toggled
import app.dreepy.player.ui.common.LikeStar
import app.dreepy.player.ui.common.LikeRing
import app.dreepy.player.ui.common.rememberLike
import app.dreepy.player.ui.common.popFill
import app.dreepy.player.ui.common.press
import app.dreepy.player.ui.common.pressSource
import androidx.activity.compose.BackHandler
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.setProgress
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
import app.dreepy.core.dbToPos
import app.dreepy.core.posToDb
import app.dreepy.player.library.Song
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.playback.Position
import app.dreepy.player.ui.common.Badge
import app.dreepy.player.ui.common.CircBtn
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

private const val PLAYER_MIN_DB = -60.0

/** The player's own volume, as the sound settings keep it. */
interface PlayerVolume {
    val db: Double
    fun set(db: Double)
}

/** The file's kind, as a badge: "FLAC 24/96". */
fun formatText(song: Song, pure: Boolean, binaural: Boolean): String = listOfNotNull(
    buildString {
        append(song.format.uppercase())
        val rate = song.sampleRate
        if (rate != null) append(if (song.bits != null) " ${song.bits}/${khz(rate)}" else " ${khz(rate)} kHz")
    }.ifBlank { null },
    if (song.spatial) (if (binaural) "Atmos binaural" else "Atmos") else null,
    if (pure) "Pure" else null,
    if (song.capped) "capped" else null,
).joinToString(" · ")

/**
 * Now Playing, a sheet over the whole screen: cover, song, seek, transport, volume, and at the foot lyrics, sound output and
 * queue, which take the cover's place in the same page. It follows the finger both ways.
 */
@Composable
fun NowPlaying(env: Env, sheet: NowSheet, state: PlayerState, position: () -> Position, history: List<Song>, volume: PlayerVolume, prefs: UiPrefs) {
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
    if (nav.now) BackHandler { nav.back() }

    val queueOpen by rememberUpdatedState(nav.queue)
    val swipe = remember { Swipe() }
    val library = LocalLibrary.current
    val turns = LocalTurns.current
    val stage: @Composable (Modifier) -> Unit = { modifier ->
            Box(modifier.padding(vertical = 4.dp)) {
                if (mode == "art") {
                    BoxWithConstraints(Modifier.fillMaxSize().padding(horizontal = 24.dp), contentAlignment = Alignment.Center) {
                        val side = min(maxWidth, maxHeight)
                        Box(
                            Modifier.size(side).onGloballyPositioned { cover = it.boundsInRoot().translate(-root) }
                                .swipeSongs(swipe, t.id, { env.act.player.next() }, { env.act.player.prev() }),
                        ) {
                            Box(
                                Modifier.fillMaxSize().graphicsLayer {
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
                                        val k = from.width / cover.width + (1 - from.width / cover.width) * q
                                        scaleX = k
                                        scaleY = k
                                    }
                                },
                            ) {
                                SongTurn(
                                    t, Modifier.fillMaxSize(), shift = { size.width * .24f }, small = .08f, swipe = swipe,
                                    prepare = { readCover(library, it, 1024) },
                                ) { s ->
                                    Cover(
                                        s, 1024,
                                        Modifier.fillMaxSize().graphicsLayer { if (!still && s.id == t.id && swipe.id == s.id) swiped(swipe.x) }
                                            .shadow(16.dp, RoundedCornerShape(14.dp)),
                                        14.dp, fallbackSize = side / 3, standIn = true,
                                    )
                                }
                            }
                        }
                    }
                } else {
                    Column(Modifier.fillMaxSize().graphicsLayer { alpha = shown() }) {
                        Who(env, t, state, compact = true)
                        if (mode == "queue") Queue(env, state, history, Modifier.weight(1f))
                        else Box(Modifier.weight(1f).padding(top = 8.dp)) {
                            LyricsPanel(env.act.library, t, prefs.lyricsWeb, state.playing, { position().timeSec }) { env.act.player.seek(it) }
                        }
                    }
                }
            }
    }
    val controls: @Composable ColumnScope.() -> Unit = {
            if (mode == "art") Box(Modifier.heightIn(min = if (short) 46.dp else 60.dp)) { Who(env, t, state, compact = false, words) }

            Box(Modifier.fillMaxWidth().then(fading).padding(top = if (short) 2.dp else 8.dp).zIndex(1f)) {
                SeekBar(
                    env.act.library, t, position, state.playing, prefs.seekBars, state.measuring == null, short,
                    { env.act.player.seek(it) },
                ) {
                    Text(
                        formatText(t, state.pure, state.binaural), Modifier.clip(RoundedCornerShape(6.dp)).background(Color.White.copy(alpha = .12f)).padding(horizontal = 8.dp, vertical = 1.dp),
                        fontSize = 11.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
                    )
                }
            }
            state.loop?.let { loop ->
                Row(Modifier.align(Alignment.CenterHorizontally).then(fading), verticalAlignment = Alignment.CenterVertically) {
                    Text("A–B loop", fontSize = 12.sp, color = Color.White.copy(alpha = .66f))
                    IconBtn(Ic.X, "End the A-B loop", { env.act.player.setLoop(null) }, size = 30.dp, iconSize = 14.dp)
                }
            }
            Row(
                Modifier.fillMaxWidth().height(if (short) 62.dp else 84.dp).then(fading),
                horizontalArrangement = Arrangement.spacedBy(32.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val h = if (short) 56.dp else 72.dp
                IconBtn(Ic.PlayerTrackPrev, "Previous track", { turns.ask(-1); env.act.player.prev() }, size = h, iconSize = 38.dp, nudge = -1)
                IconBtn(if (state.playing) Ic.PlayerPause else Ic.PlayerPlay, if (state.playing) "Pause" else "Play", { env.act.player.toggle() }, size = h, iconSize = 48.dp)
                IconBtn(Ic.PlayerTrackNext, "Next track", { turns.ask(1); env.act.player.next() }, size = h, iconSize = 38.dp, nudge = 1)
            }
            if (mode != "queue") {
                if (state.pure) Text(
                    "Pure is on: Dreepy's volume is off. Set it on the DAC", Modifier.fillMaxWidth().then(fading).padding(12.dp),
                    fontSize = 12.sp, color = Color.White.copy(alpha = .66f), textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
                else VolumeRow(volume, fading)
            }
            Row(Modifier.fillMaxWidth().then(fading).height(if (short) 62.dp else 70.dp).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceAround) {
                Foot(Ic.Microphone2, "Lyrics", short, on = mode == "lyrics") {
                    nav.lyrics = nav.queue || !nav.lyrics
                    nav.queue = false
                }
                Foot(Ic.Headphones, "Sound output", short, text = state.output) {
                    nav.menu = listOf(
                        app.dreepy.player.ui.common.MenuItem("Sound settings", Ic.Adjustments) { nav.openSettings(SettingsPage.SOUND) },
                        app.dreepy.player.ui.common.MenuItem("Loudness and volume limit", Ic.Volume) { nav.openSettings(SettingsPage.LOUDNESS) },
                    )
                }
                Foot(Ic.Playlist, "Queue", short, on = mode == "queue") {
                    if (nav.queue) nav.closeQueue() else nav.queue = true
                }
            }
    }
    Box(
        Modifier.fillMaxSize().onSizeChanged { sheet.height = it.height.toFloat() }
            .graphicsLayer {
                val q = sheet.p
                when (sheet.flight.way) {
                    Way.MINI, Way.SLIDE -> {
                        translationY = (1 - q) * sheet.travel
                        if (q < 1f) {
                            shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
                            clip = true
                        }
                    }
                    Way.FADE -> {
                        translationY = (1 - q) * size.height * .12f
                        alpha = q.coerceIn(0f, 1f)
                        compositingStrategy = CompositingStrategy.ModulateAlpha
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
                detectVerticalDragGestures(
                    onDragStart = { velocity.resetTracking(); total = 0f; moving = false },
                    onDragEnd = {
                        val vy = velocity.calculateVelocity().y
                        if (moving) {
                            if (!sheet.release(vy)) nav.closeNow()
                        } else if (queueOpen) {
                            if (total > 60.dp.toPx() || vy > 500.dp.toPx()) nav.closeQueue()
                        } else if (total < -60.dp.toPx() || vy < -500.dp.toPx()) nav.queue = true
                    },
                    onDragCancel = { if (moving) sheet.release(0f) },
                ) { change, dy ->
                    velocity.addPosition(change.uptimeMillis, change.position)
                    change.consume()
                    if (!moving && total == 0f && dy > 0 && !queueOpen) {
                        moving = true
                        sheet.begin()
                    }
                    total += dy
                    if (moving) sheet.drag(dy)
                }
            }
            .semantics { contentDescription = "Now Playing" },
    ) {
        // out of a tile the background itself comes and goes; the sheet brings it along otherwise
        val behind = Modifier.graphicsLayer {
            alpha = if (sheet.flight.way == Way.TILE) (sheet.p * 1.5f).coerceIn(0f, 1f) else 1f
        }
        Box(Modifier.fillMaxSize().then(behind).background(Color(0xFF121213)))
        Backdrop(t, prefs.backdrop, Modifier.fillMaxSize().graphicsLayer {
            alpha = (sheet.p * if (sheet.flight.way == Way.TILE) 1.5f else 3f).coerceIn(0f, 1f)
        })
        Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
            Box(
                Modifier.align(Alignment.CenterHorizontally).width(96.dp).height(if (short) 18.dp else 28.dp).graphicsLayer { alpha = shown() }
                    .clickable(role = Role.Button) { nav.closeNow() }.semantics { contentDescription = "Collapse" },
                contentAlignment = Alignment.Center,
            ) { Box(Modifier.size(40.dp, 5.dp).clip(RoundedCornerShape(3.dp)).background(Color.White.copy(alpha = .4f))) }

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



@Composable
private fun Foot(icon: Ic, label: String, small: Boolean, on: Boolean = false, text: String = "", onClick: () -> Unit) {
    val source = pressSource()
    Column(
        Modifier.width(116.dp).press(source, .94f).clip(RoundedCornerShape(10.dp)).clickable(source, LocalIndication.current, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label; selected = on }.padding(top = if (small) 0.dp else 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(46.dp, if (small) 34.dp else 38.dp).popFill(on, Color.White.copy(alpha = .85f), 10.dp), contentAlignment = Alignment.Center) {
            Icon(icon, size = 23.dp, color = if (on) Color(0xFF222222) else Color.White.copy(alpha = .78f))
        }
        if (text.isNotEmpty()) Text(text, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Color.White.copy(alpha = .78f), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** What each part of `Who` does while Now Playing comes and goes. */
private class Words(val title: Modifier = Modifier, val artist: Modifier = Modifier, val rest: Modifier = Modifier)

/** Title, artist, notes; like and more. */
@Composable
private fun Who(env: Env, t: Song, state: PlayerState, compact: Boolean, words: Words = Words()) {
    val nav = env.nav
    val liked = t.id in env.data.liked
    Row(Modifier.fillMaxWidth().padding(horizontal = 24.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        val library = LocalLibrary.current
        if (compact) SongTurn(
            t, Modifier.size(56.dp).clickable { nav.queue = false; nav.lyrics = false }.semantics { contentDescription = "Show cover" },
            shift = { size.width * .24f }, small = .08f, prepare = { readCover(library, it, 96) },
        ) { Cover(it, 96, Modifier.size(56.dp), 8.dp) }
        Column(Modifier.weight(1f)) {
            SongTurn(t, words.title, shift = { 16.dp.toPx() }, wait = 40, length = 200) {
                Text(it.title, fontSize = if (compact) 15.sp else 21.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            SongTurn(t, words.artist.clickable { env.act.goArtist(t) }, shift = { 16.dp.toPx() }, wait = 40, length = 200) {
                Text(it.artist, fontSize = if (compact) 13.sp else 17.sp, color = Color.White.copy(alpha = .66f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            val measuring = state.measuring
            val note = state.error ?: measuring?.let { "Measuring the loudness of this song ${(it * 100).toInt()}%" }
            if (note != null) Text(note, words.rest, fontSize = 12.sp, color = if (state.error != null) Dreepy.error else Color.White.copy(alpha = .66f), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        val like = rememberLike(t.id)
        LikeRing(like, Toggled, words.rest) {
            CircBtn(Ic.Star, if (liked) "Unlike" else "Like", { like.tap(liked); env.act.toggleLike(listOf(t.id)) }) {
                LikeStar(like, liked, 21.dp, Toggled, Color.White)
            }
        }
        CircBtn(Ic.DotsVertical, "More", { nav.menu = env.act.songMenu(t) }, words.rest)
    }
}

@Composable
private fun VolumeRow(volume: PlayerVolume, modifier: Modifier) {
    val db = volume.db
    val muted = db <= PLAYER_MIN_DB
    var before by remember { mutableStateOf(-40.0) }
    Row(modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        IconBtn(Ic.VolumeOff, if (muted) "Unmute" else "Mute", {
            if (muted) volume.set(before)
            else {
                before = db
                volume.set(PLAYER_MIN_DB)
            }
        }, size = 40.dp, iconSize = 18.dp, color = if (muted) Color.White else Color.White.copy(alpha = .66f))
        VolumeTrack(dbToPos(db, PLAYER_MIN_DB, 0.0).toFloat(), {
            val to = posToDb(it.toDouble(), PLAYER_MIN_DB, 0.0, .5)
            if (to > PLAYER_MIN_DB) before = to
            volume.set(to)
        }, Modifier.weight(1f))
        Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) { Icon(Ic.Volume, size = 18.dp, color = Color.White.copy(alpha = .66f)) }
    }
}

/** A slim bar: a tap or a drag sets the volume. */
@Composable
private fun VolumeTrack(at: Float, onSet: (Float) -> Unit, modifier: Modifier = Modifier) {
    val set by rememberUpdatedState(onSet)
    Canvas(
        modifier.height(36.dp).semantics {
            contentDescription = "Player volume"
            progressBarRangeInfo = ProgressBarRangeInfo(at, 0f..1f)
            setProgress { set(it.coerceIn(0f, 1f)); true }
        }.pointerInput(Unit) {
            awaitEachGesture {
                val down = awaitFirstDown()
                fun to(x: Float) = set((x / size.width).coerceIn(0f, 1f))
                // a swipe up or down is the sheet's
                val first = awaitHorizontalTouchSlopOrCancellation(down.id) { change, _ -> change.consume() }
                if (first == null) {
                    if (currentEvent.changes.none { it.pressed || it.isConsumed }) to(down.position.x)
                    return@awaitEachGesture
                }
                to(first.position.x)
                horizontalDrag(down.id) { change ->
                    change.consume()
                    to(change.position.x)
                }
            }
        },
    ) {
        val h = 7.dp.toPx()
        val y = (size.height - h) / 2
        drawRoundRect(Color.White.copy(alpha = .2f), Offset(0f, y), Size(size.width, h), CornerRadius(h / 2))
        if (at > 0) drawRoundRect(Color.White.copy(alpha = .78f), Offset(0f, y), Size(size.width * at.coerceAtMost(1f), h), CornerRadius(h / 2))
    }
}
