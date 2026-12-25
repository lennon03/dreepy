package app.dreepy.player.ui.common

import androidx.compose.runtime.ReadOnlyComposable
import app.dreepy.player.ui.theme.LocalPalette
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.Animatable
import kotlinx.coroutines.withTimeoutOrNull
import androidx.compose.foundation.Image
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.Library
import app.dreepy.player.library.Song
import app.dreepy.player.ui.theme.Dreepy
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.foundation.focusable
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.key.onKeyEvent

/** The library, for covers. */
val LocalLibrary = staticCompositionLocalOf<Library?> { null }

/** What floats over the foot of the screen (mini player and bar): lists end above it. */
val LocalDock = compositionLocalOf { 0.dp }

/** "Reduce glass effects": solid fills. */
val LocalSolid = compositionLocalOf { false }

/** Animation lengths in ms; "fast animations" halves them. */
val LocalPace = compositionLocalOf { 1f }

@Composable
fun ms(full: Int): Int = (full * LocalPace.current).toInt()


/** The smallest a thing to press is. */
val TARGET = 48.dp

/** Keeps clear of a camera cutout or navigation bar at the sides (a turned phone). */
@Composable
fun Modifier.sideInsets(): Modifier = windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal))

/** A border while a keyboard or D-pad is on something that draws itself and so shows no ripple. */
@Composable
fun Modifier.focusRing(corner: Dp = 10.dp): Modifier {
    var focused by remember { mutableStateOf(false) }
    val ring = Dreepy.lit
    return onFocusChanged { focused = it.isFocused }
        .drawWithContent {
            drawContent()
            if (focused) drawRoundRect(ring, style = Stroke(2.dp.toPx()), cornerRadius = CornerRadius(corner.toPx()))
        }
}

/** Left and right of a keyboard or D-pad step a bar; [focusRing] shows where the keys go. */
@Composable
fun Modifier.keySteps(step: (Int) -> Unit): Modifier = focusRing().onKeyEvent {
    val way = if (it.key == Key.DirectionLeft) -1 else if (it.key == Key.DirectionRight) 1 else 0
    if (way != 0 && it.type == KeyEventType.KeyDown) step(way)
    way != 0
}.focusable()

private val parsed = HashMap<Ic, List<androidx.compose.ui.graphics.Path>>()

@Composable
fun Icon(
    icon: Ic,
    modifier: Modifier = Modifier,
    size: Dp = 20.dp,
    color: Color = Dreepy.text,
    label: String? = null,
    /** A colour that changes on its own: read while drawing, in place of `color`. */
    tint: (() -> Color)? = null,
) {
    val paths = remember(icon) { parsed.getOrPut(icon) { icon.paths.map { PathParser().parsePathString(it).toPath() } } }
    Box(
        modifier.size(size).then(if (label != null) Modifier.semantics { contentDescription = label } else Modifier)
            .drawBehind {
                val k = this.size.minDimension / 24f
                val ink = tint?.invoke() ?: color
                scale(k, k, pivot = androidx.compose.ui.geometry.Offset.Zero) {
                    for (p in paths) {
                        if (icon.filled) drawPath(p, SolidColor(ink))
                        else drawPath(p, SolidColor(ink), style = Stroke(2f, cap = StrokeCap.Round, join = StrokeJoin.Round))
                    }
                }
            },
    )
}

/** A button that is only an icon; its name is for screen readers. */
@Composable
fun IconBtn(
    icon: Ic,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    size: Dp = 48.dp,
    iconSize: Dp = 20.dp,
    color: Color = Dreepy.text,
    enabled: Boolean = true,
    shape: androidx.compose.ui.graphics.Shape = CircleShape,
    /** The icon hops this way (-1 left, 1 right) at a tap, as a "next" does. */
    nudge: Int = 0,
    /** For a button that is a switch: whether it is on. */
    on: Boolean? = null,
    /** In place of the icon. */
    content: (@Composable () -> Unit)? = null,
) {
    val source = pressSource()
    val hop = if (nudge != 0 && LocalMotion.current[Anim.ICONS]) rememberNudge(nudge) else null
    Box(
        modifier.size(maxOf(size, TARGET)).press(source, .94f).clip(shape)
            .clickable(source, LocalIndication.current, enabled = enabled, role = Role.Button) { hop?.run(); onClick() }
            .semantics {
                contentDescription = label
                if (on != null) stateDescription = if (on) "On" else "Off"
            }.alpha(if (enabled) 1f else .4f),
        contentAlignment = Alignment.Center,
    ) {
        if (content != null) content()
        else SwapIcon(icon, if (hop == null) Modifier else Modifier.graphicsLayer { translationX = hop.at * density }, iconSize, color)
    }
}

/**
 * The floating parts' fill: dark and a little see-through, or solid. Where something moves behind them (see [LocalBehind])
 * it is blurred, from Android 12 on.
 */
@Composable
fun Modifier.glass(shape: androidx.compose.ui.graphics.Shape): Modifier {
    val solid = LocalSolid.current
    val behind = LocalBehind.current.takeIf { canFrost && !solid }
    // on light, what floats casts a faint shadow
    val clipped = (if (LocalPalette.current.light) softShadow(shape) else this).clip(shape)
    // dark enough that white text reads over a white cover under it; the ground is read while drawing
    val ground = LocalGround.current
    val palette = LocalPalette.current
    val filled = if (behind != null) clipped.frosted(behind, palette.glass, 30.dp) { ground.value }
    else clipped.background(if (solid) palette.glassSolid else palette.glass.copy(alpha = .96f))
    // a lit upper edge and a fainter lower one, as glass has
    return filled.border(1.dp, Brush.verticalGradient(listOf(palette.ink.copy(alpha = if (palette.light) .06f else .20f), palette.ink.copy(alpha = if (palette.light) .10f else .05f))), shape)
}

/** On the player's coloured ground: a light veil in place of the glass, which has nothing to blur there. */
val Veil: Color @Composable @ReadOnlyComposable get() = Dreepy.ink.copy(alpha = .13f)

/** A round glass button (back, more, like). `veil`: it lies on the player's coloured ground. */
@Composable
fun CircBtn(
    icon: Ic,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    color: Color = Dreepy.text,
    size: Dp = 48.dp,
    veil: Boolean = false,
    content: (@Composable () -> Unit)? = null,
) {
    val source = pressSource()
    Box(
        modifier.size(maxOf(size, TARGET)).press(source, .94f).then(if (veil) Modifier.clip(CircleShape).background(Veil) else Modifier.glass(CircleShape))
            .clickable(source, LocalIndication.current, role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { if (content != null) content() else Icon(icon, size = 21.dp, color = color) }
}

/** A wide button with a label, as over a list ("Play", "Shuffle"). */
@Composable
fun WideBtn(
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
    icon: Ic? = null,
    text: String = "",
    label: String = text,
    primary: Boolean = false,
    enabled: Boolean = true,
    height: Dp = TARGET,
    tint: Color? = null,
    content: @Composable RowScope.() -> Unit = {},
) {
    val ink = tint ?: if (primary) Dreepy.primaryText else Dreepy.text
    val source = pressSource()
    Row(
        modifier.heightIn(min = maxOf(height, TARGET)).alpha(if (enabled) 1f else .45f).press(source, .97f).clip(RoundedCornerShape(12.dp)).background(if (primary) Dreepy.primary else Dreepy.bg2)
            .clickable(source, LocalIndication.current, enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = label }
            .padding(horizontal = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) SwapIcon(icon, size = 18.dp, color = ink)
        if (text.isNotEmpty()) Text(text, color = ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        content()
    }
}

@Composable
fun Badge(text: String, modifier: Modifier = Modifier, color: Color = Dreepy.text2) {
    Text(
        text,
        modifier.border(1.dp, color.copy(alpha = .5f), RoundedCornerShape(4.dp)).padding(horizontal = 4.dp),
        color = color,
        fontSize = 10.sp,
        lineHeight = 14.sp,
        fontWeight = FontWeight.SemiBold,
        maxLines = 1,
    )
}

@Composable
fun rememberCover(song: Song?, px: Int): ImageBitmap? {
    val library = LocalLibrary.current
    val wanted = song?.takeIf { it.hasArt }
    val key = wanted?.let { "${it.uri}\n${it.modified}\n$px" }
    // what the library has in memory is drawn in the first frame; the rest comes when it is read
    val now = remember(key, library) { wanted?.let { library?.coverNow(it, px)?.asImageBitmap() } }
    val state = produceState(now, key, library) {
        value = now
        if (now != null || wanted == null || library == null) return@produceState
        value = library.cover(wanted, px)?.asImageBitmap()
    }
    return state.value
}

/** Whether a list is flying past: covers that arrive then do not fade. */
val LocalFlinging = compositionLocalOf<() -> Boolean> { { false } }

/** Fades in a cover that was not in memory when it was first asked for. Nothing at all for one that was. */
@Composable
private fun Modifier.coverFade(song: Song?, px: Int, there: Boolean): Modifier {
    val library = LocalLibrary.current
    val late = remember(song?.id, px) { song != null && song.hasArt && library != null && library.coverNow(song, px) == null }
    if (!late) return this
    val t = remember(song?.id, px) { Animatable(0f) }
    val flying = LocalFlinging.current
    val length = ms(140)
    LaunchedEffect(t, there) {
        if (!there) return@LaunchedEffect
        if (flying()) t.snapTo(1f) else t.animateTo(1f, tween(length))
    }
    return graphicsLayer {
        alpha = t.value
        compositingStrategy = CompositingStrategy.ModulateAlpha
    }
}

/** A song's cover, or a symbol while it has none. Sized by `modifier`; `px` is the size asked of the library. */
@Composable
fun Cover(
    song: Song?,
    px: Int,
    modifier: Modifier,
    corner: Dp = 6.dp,
    fallback: Ic = Ic.Music,
    fallbackSize: Dp = 20.dp,
    /** Until the wanted size is read, show a smaller one already in memory (a cover that flies out of a tile). */
    standIn: Boolean = false,
) {
    val library = LocalLibrary.current
    val image = rememberCover(song, px)
        ?: remember(song, standIn) {
            if (!standIn || song == null || !song.hasArt || library == null) null
            else listOf(512, 256, 96).firstNotNullOfOrNull { library.coverNow(song, it) }?.asImageBitmap()
        }
    val shape = RoundedCornerShape(corner)
    val fade = if (LocalMotion.current[Anim.COVERS]) Modifier.coverFade(song, px, image != null) else Modifier
    Box(modifier.clip(shape).background(Dreepy.bg2), contentAlignment = Alignment.Center) {
        if (image != null) Image(image, null, Modifier.matchParentSize().then(fade), contentScale = ContentScale.Crop)
        else Icon(fallback, size = fallbackSize, color = Dreepy.textOff)
    }
}

/** A layer over others: touches on its empty parts do not reach what lies under it. */
fun Modifier.opaque(): Modifier = pointerInput(Unit) {}

/** A tap target that does nothing to look at (a shade). */
@Composable
fun Modifier.tapAway(onClick: () -> Unit): Modifier =
    clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClick)

/** Waits a moment for a song's cover to be in memory: a cover about to come in then does not show grey first. */
suspend fun readCover(library: Library?, song: Song, px: Int) {
    if (library == null || !song.hasArt || library.coverNow(song, px) != null) return
    withTimeoutOrNull(100) { library.cover(song, px) }
}

/** A row's own name among rows that may hold the same song twice: the song and which of its times this is. */
fun occurrenceKeys(ids: List<Long>): List<String> {
    val seen = HashMap<Long, Int>()
    return ids.map { id ->
        val n = seen[id] ?: 0
        seen[id] = n + 1
        "$id#$n"
    }
}
