package app.dreepy.player.ui.theatre

import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.heightIn
import app.dreepy.player.ui.theme.Dreepy
import android.app.Activity
import android.graphics.Bitmap
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.displayCutoutPadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import app.dreepy.player.library.Song
import app.dreepy.player.playback.PlayerState
import app.dreepy.player.playback.Position
import app.dreepy.player.playback.Repeat
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.Cover
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.common.peekBack
import app.dreepy.player.ui.common.rememberCover
import app.dreepy.player.ui.player.LocalTurns
import app.dreepy.player.ui.player.LyricsPanel
import app.dreepy.player.ui.player.PlayerVolume
import app.dreepy.player.ui.player.Queue
import app.dreepy.player.ui.player.SeekBar
import app.dreepy.player.ui.player.VolumeRow
import app.dreepy.player.ui.sound.UiPrefs
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.Role

private val PLAIN = Color(0xFF121213)

/** The colour of the cover, as a ground for theatre mode. */
@Composable
private fun themeColor(song: Song): Color {
    val image = rememberCover(song, 128)
    // while the next song's cover is being read, the last colour stays
    val last = remember { arrayOf(PLAIN) }
    last[0] = if (!song.hasArt) PLAIN else if (image == null) last[0] else remember(image) {
        val source = image.asAndroidBitmap()
        val soft = if (source.config == Bitmap.Config.HARDWARE) source.copy(Bitmap.Config.ARGB_8888, false) else source
        val pixels = IntArray(soft.width * soft.height)
        soft.getPixels(pixels, 0, soft.width, 0, 0, soft.width, soft.height)
        dominantColor(pixels)?.let { toneOf(it) }?.let { (h, s, l) -> Color.hsl(h, s, l) } ?: PLAIN
    }
    return last[0]
}

/** No status or navigation bar while theatre mode is up; a swipe from the edge shows them for a moment. */
@Composable
private fun Immersive() {
    val view = LocalView.current
    DisposableEffect(view) {
        val window = (view.context as? Activity)?.window
        val bars = window?.let { WindowCompat.getInsetsController(it, view) }
        bars?.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        bars?.hide(WindowInsetsCompat.Type.systemBars())
        onDispose { bars?.show(WindowInsetsCompat.Type.systemBars()) }
    }
}

/**
 * Theatre mode (web/player/theatre/Theatre.svelte): the whole screen on the cover's colour, the art and the controls, with the
 * lyrics and the queue beside or in place of them.
 */
@Composable
fun Theatre(env: Env, state: PlayerState, history: List<Song>, position: () -> Position, volume: PlayerVolume, prefs: UiPrefs) {
    val t = state.current ?: return
    val nav = env.nav
    val peek = peekBack(nav.menu == null && nav.addTo == null && nav.nameBox == null && nav.confirm == null && !nav.adding) { nav.theatre = false }
    Immersive()
    val moves = LocalMotion.current[Anim.THEATRE]
    val color by animateColorAsState(themeColor(t), tween(if (moves) ms(450) else 0), label = "theatre")
    Box(
        Modifier.fillMaxSize().graphicsLayer {
            scaleX = 1f - .08f * peek.value
            scaleY = scaleX
        }.background(color)
            // nothing under it is touched
            .pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } }
            .displayCutoutPadding().padding(TheatreLayout.INSET.dp).semantics { contentDescription = "Theatre mode" },
    ) {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val width = maxWidth.value
            val height = maxHeight.value
            val layout = TheatreLayout.compute(width, height, nav.theatreQueue, nav.theatreLyrics)
            val single = layout.mode == TheatreLayout.Mode.SINGLE
            val shown = TheatreLayout.singleView(nav.theatreQueue, nav.theatreLyrics)
            fun show(queue: Boolean, lyrics: Boolean) {
                nav.theatreQueue = queue
                nav.theatreLyrics = lyrics
            }
            val scope = Parts(env, state, t, history, position, volume, prefs)
            Column(Modifier.fillMaxSize()) {
                Row(Modifier.fillMaxWidth().height(48.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconBtn(Ic.Minimize, "Exit theatre mode", { nav.theatre = false }, iconSize = 18.dp)
                    Spacer(Modifier.weight(1f))
                    val lyricsOn = if (single) shown == TheatreLayout.Panel.LYRICS else nav.theatreLyrics
                    val queueOn = if (single) shown == TheatreLayout.Panel.QUEUE else nav.theatreQueue
                    if (single) IconBtn(Ic.Disc, "Album art", { show(false, false) }, iconSize = 18.dp, on = shown == null, color = if (shown == null) Dreepy.lit else Color.White)
                    IconBtn(Ic.Microphone2, "Theatre lyrics", { if (single) show(false, !lyricsOn) else show(nav.theatreQueue, !nav.theatreLyrics) }, iconSize = 18.dp, on = lyricsOn, color = if (lyricsOn) Dreepy.lit else Color.White)
                    IconBtn(Ic.Queue, "Theatre queue", { if (single) show(!queueOn, false) else show(!nav.theatreQueue, nav.theatreLyrics) }, iconSize = 18.dp, on = queueOn, color = if (queueOn) Dreepy.lit else Color.White)
                }
                val pad = layout.padding.dp
                Box(Modifier.weight(1f).fillMaxWidth().padding(start = pad, end = pad, bottom = pad, top = pad / 2)) {
                    when (val body = layout.body) {
                        is TheatreLayout.Body.Alone ->
                            if (single && body.playback is TheatreLayout.Playback.Large) Column(Modifier.fillMaxSize()) {
                                Box(Modifier.weight(1f).fillMaxWidth().padding(bottom = TheatreLayout.ART_GAP.dp), contentAlignment = Alignment.Center) { scope.Art(body.playback.art) }
                                scope.Controls(withInfo = true, withVolume = true)
                            } else Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { scope.Playing(body.playback, width - layout.padding * 2) }
                        is TheatreLayout.Body.Single -> Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                            scope.CompactRow()
                            Box(Modifier.weight(1f).fillMaxWidth()) { scope.Panel(body.panel) }
                            scope.Controls(withInfo = false, withVolume = true)
                        }
                        is TheatreLayout.Body.Columns -> Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(TheatreLayout.SPACING.dp)) {
                            when (val panels = body.panels) {
                                is TheatreLayout.Panels.Stacked -> {
                                    Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.Center) { scope.Playing(body.playback, body.playbackWidth) }
                                    Column(Modifier.width(panels.width.dp).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                                        if (nav.theatreLyrics) Box(Modifier.weight(1f).fillMaxWidth()) { scope.Panel(TheatreLayout.Panel.LYRICS) }
                                        if (nav.theatreQueue) Box(Modifier.weight(1f).fillMaxWidth()) { scope.Panel(TheatreLayout.Panel.QUEUE) }
                                    }
                                }
                                is TheatreLayout.Panels.Side -> {
                                    Box(Modifier.width(body.playbackWidth.dp).fillMaxHeight(), contentAlignment = Alignment.Center) { scope.Playing(body.playback, body.playbackWidth) }
                                    Box(Modifier.weight(1f).fillMaxHeight()) { scope.Panel(TheatreLayout.Panel.LYRICS) }
                                    Box(Modifier.width(panels.queueWidth.dp).fillMaxHeight()) { scope.Panel(TheatreLayout.Panel.QUEUE) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

private class Parts(
    val env: Env,
    val state: PlayerState,
    val t: Song,
    val history: List<Song>,
    val position: () -> Position,
    val volume: PlayerVolume,
    val prefs: UiPrefs,
) {
    @Composable
    fun Art(size: Float) {
        Cover(
            t, 1024,
            // square also where there is less room than was reckoned with
            Modifier.heightIn(max = size.dp).aspectRatio(1f, matchHeightConstraintsFirst = true).clickable(role = Role.Button) {
                env.nav.theatre = false
                env.nav.closeNow()
                env.act.goAlbum(t)
            }.semantics { contentDescription = "Go to album" },
            (size * .025f).coerceIn(5f, 12f).dp, fallbackSize = (size / 3).dp, standIn = true,
        )
    }

    @Composable
    private fun Info() {
        val liked = t.id in env.data.liked
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f)) {
                Text(t.title, Modifier.semantics { heading() }, fontSize = 22.sp, lineHeight = 28.sp, letterSpacing = (-.3).sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val measuring = state.measuring
                Text(
                    state.error ?: if (measuring != null) "Measuring loudness…" else t.artist, fontSize = 17.sp,
                    color = Color.White.copy(alpha = .75f), maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
            IconBtn(if (liked) Ic.StarFilled else Ic.Star, if (liked) "Unlike" else "Like", { env.act.toggleLike(listOf(t.id)) }, color = if (liked) Dreepy.lit else Color.White.copy(alpha = .75f))
        }
    }

    @Composable
    fun CompactRow() {
        Row(Modifier.fillMaxWidth().heightIn(min = TheatreLayout.THUMB.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Art(TheatreLayout.THUMB)
            Box(Modifier.weight(1f)) { Info() }
        }
    }

    @Composable
    fun Controls(withInfo: Boolean, withVolume: Boolean) = Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        val turns = LocalTurns.current
        val player = env.act.player
        if (withInfo) Box(Modifier.heightIn(min = 60.dp), contentAlignment = Alignment.CenterStart) { Info() }
        SeekBar(env.act.library, t, position, state.playing, prefs.seekBars, state.measuring == null, true, 0.dp, { player.seek(it) }) {}
        Row(Modifier.fillMaxWidth().height(64.dp), horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically) {
            IconBtn(Ic.ArrowsShuffle, "Shuffle", { player.setShuffle(!state.shuffle) }, iconSize = 18.dp, on = state.shuffle, color = if (state.shuffle) Dreepy.lit else Color.White)
            IconBtn(Ic.PlayerTrackPrev, "Previous track", { turns.ask(-1); player.prev() }, size = 48.dp, iconSize = 26.dp, nudge = -1)
            IconBtn(if (state.playing) Ic.PlayerPause else Ic.PlayerPlay, if (state.playing) "Pause" else "Play", { player.toggle() }, size = 64.dp, iconSize = 36.dp)
            IconBtn(Ic.PlayerTrackNext, "Next track", { turns.ask(1); player.next() }, size = 48.dp, iconSize = 26.dp, nudge = 1)
            IconBtn(
                if (state.repeat == Repeat.ONE) Ic.RepeatOnce else Ic.Repeat,
                when (state.repeat) { Repeat.OFF -> "Repeat: Off"; Repeat.ALL -> "Repeat"; Repeat.ONE -> "Repeat one" }, { env.act.cycleRepeat() }, iconSize = 18.dp,
                color = if (state.repeat != Repeat.OFF) Dreepy.lit else Color.White,
            )
        }
        // in Pure the volume does nothing, so it is not there
        if (withVolume && !state.pure) VolumeRow(volume, Modifier, 0.dp)
    }

    @Composable
    fun Playing(playback: TheatreLayout.Playback, max: Float) {
        when (playback) {
            is TheatreLayout.Playback.Large -> Column(
                Modifier.width(minOf(max, maxOf(playback.art, TheatreLayout.MIN_COLUMN)).dp), horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Box(Modifier.padding(bottom = (TheatreLayout.ART_GAP - 10).dp)) { Art(playback.art) }
                Controls(withInfo = true, withVolume = true)
            }
            is TheatreLayout.Playback.Compact -> Column(Modifier.widthIn(max = minOf(max, 520f).dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                CompactRow()
                Controls(withInfo = false, withVolume = playback.volume)
            }
        }
    }

    @Composable
    fun Panel(which: TheatreLayout.Panel) {
        if (which == TheatreLayout.Panel.QUEUE) Queue(env, state, history, Modifier.fillMaxSize(), 0.dp)
        else LyricsPanel(env.act.library, t, prefs.lyricsWeb, state.playing, { position().timeSec }, 0.dp) { env.act.player.seek(it) }
    }
}
