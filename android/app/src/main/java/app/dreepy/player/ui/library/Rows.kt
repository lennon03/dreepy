package app.dreepy.player.ui.library

import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.Spacer
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.draw.drawBehind
import app.dreepy.player.ui.theme.LocalSongSize
import app.dreepy.player.ui.common.roomFor
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.animation.core.Animatable
import app.dreepy.player.ui.common.popSpring
import app.dreepy.player.ui.common.EaseOut
import app.dreepy.player.ui.common.LocalPace
import app.dreepy.player.ui.common.ms
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.layout.onPlaced
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.Launch
import app.dreepy.player.ui.common.LocalHero
import app.dreepy.player.ui.common.Hero
import androidx.compose.foundation.LocalIndication
import app.dreepy.player.ui.common.press
import app.dreepy.player.ui.common.pressSource
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import app.dreepy.player.ui.common.Spot
import app.dreepy.player.ui.common.LocalTiles
import app.dreepy.player.ui.common.LocalSpotLayer
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.remember
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.ui.common.Badge
import app.dreepy.player.ui.common.Cover
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.theme.Dreepy

/**
 * The rows of an album's or playlist's page: no boxes, a hairline under each, the dots lying down. `numbered`: the song's
 * number stands where a cover would; `liked` songs carry a small star.
 */
class PageRows(val numbered: Boolean, val liked: Set<Long>)

val LocalPageRows = androidx.compose.runtime.compositionLocalOf<PageRows?> { null }

/** The parts of a cell that travel on their own between two densities. */
class CellMorph(val cover: Modifier, val words: Modifier)

private val CurrentFill: Color @Composable @androidx.compose.runtime.ReadOnlyComposable get() = app.dreepy.player.ui.theme.Dreepy.ink.copy(alpha = .08f)
private val PickedFill: Color @Composable @androidx.compose.runtime.ReadOnlyComposable get() = app.dreepy.player.ui.theme.Dreepy.lit.copy(alpha = .2f)

/** A tile's picture, for the page it opens to grow out of. */
private class Tap(val hero: Hero) {
    var art: LayoutCoordinates? = null
}

/** A cover, a symbol or a track's number, with the mark of the song that plays. */
@Composable
private fun Art(cell: Cell, current: Boolean, px: Int, modifier: Modifier, small: Boolean, spot: Spot? = null, tap: Tap? = null) {
    val corner = if (cell.round) 1000.dp else if (small) 6.dp else 10.dp
    val tiles = LocalTiles.current
    val flying = if (spot == null || tiles == null) Modifier else Modifier
        .onGloballyPositioned { tiles.placed(spot, it) }
        .graphicsLayer { alpha = if (tiles.hidden(spot)) 0f else 1f }
    // where a page would open from; while it is away on the way there or back, it is not drawn here
    val aimed = if (tap == null) Modifier else Modifier.onPlaced { tap.art = it }
        .drawWithContent { if (tap.hero.move?.launch?.holder !== tap) drawContent() }
    Box(modifier.then(flying).then(aimed), contentAlignment = Alignment.Center) {
        val symbol = cell.number != null || cell.icon != null
        if (symbol) {
            Box(Modifier.fillMaxSize().clip(RoundedCornerShape(corner)).background(Dreepy.bg2), contentAlignment = Alignment.Center) {
                if (cell.number != null) {
                    if (!current) Text(cell.number.toString(), color = Dreepy.text2, fontSize = 16.sp)
                } else Icon(cell.icon!!, size = if (small) 20.dp else 40.dp, color = Dreepy.text2)
            }
        } else Cover(cell.art, px, Modifier.fillMaxSize(), corner, fallbackSize = if (small) 20.dp else 40.dp)
        if (current) {
            Box(
                Modifier.fillMaxSize().clip(RoundedCornerShape(corner)).background(if (symbol) Color.Transparent else Color(0x8A000000)),
                contentAlignment = Alignment.Center,
            ) { Icon(Ic.Volume, color = if (symbol) Dreepy.lit else Dreepy.text, label = "Playing") }
        }
    }
}

/** What moves about a picked item; each is made only when something changes while it is on screen. */
private class Marks(val appear: Animatable<Float, AnimationVector1D>?, val pop: Animatable<Float, AnimationVector1D>?, val shrink: Animatable<Float, AnimationVector1D>?)

@Composable
private fun marksFor(picked: Boolean?): Marks {
    val on = LocalMotion.current[Anim.SELECT]
    val had = remember { booleanArrayOf(picked != null, picked == true) }
    val appear = remember(picked != null) {
        val fresh = on && picked != null && !had[0]
        had[0] = picked != null
        if (fresh) Animatable(.5f) else null
    }
    val change = remember(picked == true) {
        val changed = on && (picked == true) != had[1]
        had[1] = picked == true
        changed
    }
    val pop = remember(picked == true) { if (change && picked == true) Animatable(.4f) else null }
    val shrink = remember(picked == true) { if (change) Animatable(if (picked == true) 1f else PICKED_SIZE) else null }
    val length = ms(140)
    val pace = LocalPace.current
    if (appear != null) LaunchedEffect(appear) { appear.animateTo(1f, tween(length, easing = EaseOut)) }
    if (pop != null) LaunchedEffect(pop) { pop.animateTo(1f, popSpring(pace, .005f)) }
    if (shrink != null) LaunchedEffect(shrink) { shrink.animateTo(if (picked == true) PICKED_SIZE else 1f, tween(length, easing = EaseOut)) }
    return Marks(appear, pop, shrink)
}

private const val PICKED_SIZE = .92f

@Composable
private fun Mark(on: Boolean, marks: Marks, modifier: Modifier = Modifier) {
    Box(
        modifier.graphicsLayer {
            scaleX = marks.appear?.value ?: 1f
            scaleY = scaleX
        }.size(22.dp).clip(CircleShape).background(if (on) Dreepy.lit else Color(0x88000000))
            .semantics { contentDescription = if (on) "Picked" else "Not picked" },
        contentAlignment = Alignment.Center,
    ) {
        if (on) Icon(
            Ic.Check,
            Modifier.graphicsLayer {
                scaleX = marks.pop?.value ?: 1f
                scaleY = scaleX
            },
            14.dp, Color.Black,
        )
        else Box(Modifier.size(18.dp).clip(CircleShape).background(Color(0x99000000)))
    }
}

@Composable
private fun Texts(cell: Cell, current: Boolean, modifier: Modifier, titleSize: Int = LocalSongSize.current.title, subSize: Int = LocalSongSize.current.sub, sub: Boolean = true, spot: Spot? = null, plain: Boolean = false) {
    val tiles = LocalTiles.current
    // these travel with the cover
    fun part(set: (LayoutCoordinates) -> Unit): Modifier = if (spot == null || tiles == null) Modifier else Modifier
        .onGloballyPositioned(set)
        .graphicsLayer { alpha = if (tiles.hidden(spot)) 0f else 1f }
    Column(modifier) {
        Text(
            cell.title, part { spot?.title = it }, color = if (current) Dreepy.lit else Dreepy.text, fontSize = titleSize.sp, lineHeight = (titleSize + 5).sp,
            fontWeight = if (plain) FontWeight.Normal else FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
        if (sub && (cell.sub.isNotEmpty() || cell.spatial)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (cell.spatial) Badge("Spatial")
                Text(cell.sub, part { spot?.artist = it }, color = Dreepy.text2, fontSize = subSize.sp, lineHeight = (subSize + 5).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/**
 * One item of a list at a density (0 large covers, 1 covers and names, 2 rows, 3 text only, 4 two columns).
 * `picked`: null while nothing is selected.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun CellView(
    cell: Cell,
    level: Int,
    current: Boolean,
    picked: Boolean?,
    onPick: () -> Unit,
    onMenu: (() -> Unit)?,
    modifier: Modifier = Modifier,
    end: (@Composable RowScope.() -> Unit)? = null,
    /** On its way from another density. */
    morph: CellMorph? = null,
) {
    val hero = LocalHero.current
    val tap = if (hero != null && LocalMotion.current[Anim.PAGES] && level <= 2 && cell.number == null && (cell.art != null || cell.icon != null)) {
        remember { Tap(hero) }
    } else null
    val where = LocalTiles.current
    val pick = if (tap == null) onPick else {
        {
            val from = where?.rect(tap.art)
            if (from != null) hero!!.aim(Launch(cell.art, cell.icon, cell.round, from, tap))
            onPick()
        }
    }
    val source = pressSource()
    val page = LocalPageRows.current
    val base = modifier.fillMaxWidth().press(source, if (level <= 1) .97f else .985f)
        // while it morphs, its cover reaches outside the cell
        .then(if (morph == null) Modifier.clip(RoundedCornerShape(10.dp)) else Modifier)
        .background(if (picked == true) PickedFill else if (current && level >= 2 && !(level == 2 && page != null)) CurrentFill else Color.Transparent)
        .combinedClickable(interactionSource = source, indication = LocalIndication.current, onClick = pick, onLongClick = onMenu, onLongClickLabel = onMenu?.let { "More" })
        .semantics {
            if (picked != null) selected = picked
            if (level == 0) contentDescription = cell.title
        }
    // the playing song's cover, where there is one, is where Now Playing comes out of
    val tiles = LocalTiles.current
    val layer = LocalSpotLayer.current
    val spot = if (tiles != null && current && level <= 2 && cell.number == null && cell.icon == null) remember(layer) { Spot(layer) } else null
    if (tiles != null && spot != null) DisposableEffect(spot) {
        tiles.add(spot)
        onDispose { tiles.remove(spot) }
    }
    val marks = marksFor(picked)
    val shrinks = LocalMotion.current[Anim.SELECT]
    // a picked tile's cover draws back
    val shrunk = if (!shrinks || (picked != true && marks.shrink == null)) Modifier else Modifier.graphicsLayer {
        scaleX = marks.shrink?.value ?: if (picked == true) PICKED_SIZE else 1f
        scaleY = scaleX
    }
    val size = LocalSongSize.current
    when (level) {
        0, 1 -> Box(base) {
            Column(Modifier.fillMaxWidth().padding(4.dp)) {
                Art(cell, current, if (level == 0) 512 else 256, (morph?.cover ?: Modifier).fillMaxWidth().aspectRatio(1f).then(shrunk), small = false, spot, tap)
                if (level == 1) Texts(cell, current, (morph?.words ?: Modifier).fillMaxWidth().height(roomFor(42.dp, 18.sp, 17.sp, around = 10.dp)).padding(top = 6.dp), 13, 12, spot = spot)
            }
            if (picked != null) Mark(picked, marks, Modifier.align(Alignment.TopEnd).padding(10.dp))
        }
        2 -> if (page != null) PageRow(page, cell, current, picked, onMenu, base, end, marks, morph, spot, tap) else Row(base.height(roomFor(size.row.dp, (size.title + 5).sp, (size.sub + 5).sp, around = 8.dp)).padding(start = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Art(cell, current, 96, (morph?.cover ?: Modifier).size(size.cover.dp), small = true, spot, tap)
            Texts(cell, current, Modifier.weight(1f).then(morph?.words ?: Modifier).padding(start = 14.dp, end = 4.dp), spot = spot)
            End(cell, picked, onMenu, 44.dp, end, marks)
        }
        else -> Row(base.height(roomFor((size.row - 12).coerceAtLeast(40).dp, (size.title + 5).sp, (size.sub + 5).sp, around = 4.dp)).padding(start = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Texts(cell, current, Modifier.weight(1f).then(morph?.words ?: Modifier).padding(end = 4.dp), if (level == 4) size.title - 1 else size.title)
            End(cell, picked, onMenu.takeIf { level == 3 }, 40.dp, end, marks)
        }
    }
}

/** One row of a page's list, see [PageRows]. */
@Composable
private fun PageRow(
    page: PageRows, cell: Cell, current: Boolean, picked: Boolean?, onMenu: (() -> Unit)?, base: Modifier,
    end: (@Composable RowScope.() -> Unit)?, marks: Marks, morph: CellMorph?, spot: Spot?, tap: Tap?,
) {
    val size = LocalSongSize.current
    val numbered = page.numbered && cell.number != null
    val rule = Dreepy.ink.copy(alpha = .13f)
    // where the words start: the line begins there too
    val inset = if (numbered) 52.dp else 8.dp + size.cover.dp + 14.dp + 12.dp
    Row(
        base.height(roomFor((size.row - 2).dp, (size.title + 5).sp, (size.sub + 5).sp, around = 8.dp)).drawBehind {
            drawLine(rule, Offset(inset.toPx(), this.size.height - .5.dp.toPx()), Offset(this.size.width - 12.dp.toPx(), this.size.height - .5.dp.toPx()), 1.dp.toPx())
        },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val star = cell.songId != null && cell.songId in page.liked
        if (numbered) {
            Box(Modifier.width(18.dp), contentAlignment = Alignment.Center) { if (star) Icon(Ic.StarFilled, size = 9.dp, color = Dreepy.text2) }
            Box((morph?.cover ?: Modifier).width(34.dp), contentAlignment = Alignment.Center) {
                if (current) Icon(Ic.WaveLow, size = 16.dp, color = Dreepy.text, label = "Playing")
                else Text(cell.number.toString(), color = Dreepy.text2, fontSize = size.title.sp)
            }
        } else {
            Spacer(Modifier.width(20.dp))
            Art(cell, current, 96, (morph?.cover ?: Modifier).size(size.cover.dp), small = true, spot, tap)
        }
        Texts(cell, current, Modifier.weight(1f).then(morph?.words ?: Modifier).padding(start = if (numbered) 0.dp else 14.dp, end = 4.dp), spot = spot, plain = true)
        End(cell, picked, onMenu, 44.dp, end, marks, flat = true)
    }
}

@Composable
private fun RowScope.End(cell: Cell, picked: Boolean?, onMenu: (() -> Unit)?, size: Dp, end: (@Composable RowScope.() -> Unit)?, marks: Marks, flat: Boolean = false) {
    when {
        end != null -> end()
        picked != null -> Mark(picked, marks, Modifier.padding(horizontal = 10.dp))
        onMenu != null -> IconBtn(if (flat) Ic.Dots else Ic.DotsVertical, "More for ${cell.title}", onMenu, size = size, color = Dreepy.text2)
    }
}
