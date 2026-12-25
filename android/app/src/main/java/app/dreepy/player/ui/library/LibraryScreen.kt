package app.dreepy.player.ui.library

import app.dreepy.player.ui.theme.LocalSongSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.text.BasicText
import app.dreepy.player.ui.common.roomFor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.core.Animatable
import app.dreepy.player.ui.common.EaseOut
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.LocalMotion
import androidx.compose.foundation.LocalIndication
import app.dreepy.player.ui.common.press
import app.dreepy.player.ui.common.pressSource
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.LayoutCoordinates
import app.dreepy.player.ui.common.Launch
import app.dreepy.player.ui.common.LocalTiles
import app.dreepy.player.ui.common.LocalHero
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.ScanState
import app.dreepy.player.ui.common.CircBtn
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.LocalDock
import app.dreepy.player.ui.common.NameBox
import app.dreepy.player.ui.common.Page
import app.dreepy.player.ui.common.WideBtn
import app.dreepy.player.ui.common.glass
import app.dreepy.player.ui.common.ground
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.sound.SettingsPage
import app.dreepy.player.ui.theme.Dreepy
import kotlinx.coroutines.delay
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role

/** The library: its front page (a row per view) and the lists, each with a big title and a glass group of buttons. */
@Composable
fun LibraryScreen(env: Env, scan: ScanState, noFolders: Boolean, currentId: Long?, hasSong: Boolean) {
    val nav = env.nav
    val states = rememberSaveableStateHolder()
    val length = ms(260, Anim.SLIDES)
    Box(Modifier.fillMaxSize().ground()) {
        AnimatedContent(
            Triple(nav.list, nav.inside, nav.home),
            transitionSpec = {
                val deeper = depth(targetState.first, targetState.second) >= depth(initialState.first, initialState.second)
                val dir = if (deeper) 1 else -1
                (slideInHorizontally(tween(length)) { dir * it / 4 } + fadeIn(tween(length))) togetherWith
                    (slideOutHorizontally(tween(length)) { -dir * it / 4 } + fadeOut(tween(length / 2)))
            },
            label = "list",
        ) { (list, inside, home) ->
            states.SaveableStateProvider("$list/${inside.joinToString("/")}/$home") {
                Screen(env, list, inside, home, scan, noFolders, currentId, hasSong)
            }
        }
        SelectionBar(env, !nav.searchOpen && nav.page == null, Modifier.align(Alignment.BottomCenter).padding(bottom = LocalDock.current + 4.dp))
    }
}

private fun depth(list: ListId?, inside: List<String>) = if (list == null) 0 else 1 + inside.size

@Composable
private fun Screen(env: Env, list: ListId?, inside: List<String>, home: Boolean, scan: ScanState, noFolders: Boolean, currentId: Long?, hasSong: Boolean) {
    val nav = env.nav
    val sorts = nav.sorts
    val listing = remember(env, list, inside, sorts) { list?.let { env.listings.listing(it, inside) } }
    Column(Modifier.fillMaxSize().ground().statusBarsPadding()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (list != null) CircBtn(Ic.ArrowLeft, "Back", { nav.back() })
            if (listing != null) BasicText(
                // a long name of a folder or genre gets smaller before it is cut
                listing.title, Modifier.weight(1f).semantics { heading() }, maxLines = 1, overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.titleLarge.copy(color = Dreepy.text), autoSize = TextAutoSize.StepBased(15.sp, 20.sp, 1.sp),
            ) else Text(if (home) "Home" else "Library", Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.headlineLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            // settings are a tab below; Home has nothing left to offer up here
            if (listing != null || !home) Row(Modifier.glass(RoundedCornerShape(23.dp)).padding(horizontal = 4.dp)) {
                if (listing == null) if (!home) {
                    IconBtn(Ic.ArrowsShuffle, "Shuffle all", { env.act.shuffle(env.listings.listing(ListId.TRACKS, emptyList()).songs()) }, enabled = env.data.songs.isNotEmpty())
                    IconBtn(Ic.Plus, "Add playlist", { nav.nameBox = NameBox(null) })
                }
                if (listing != null) {
                    if (listing.sorts.isNotEmpty()) IconBtn(Ic.Selector, "Sort", { nav.menu = sortMenu(env, listing) })
                    IconBtn(Ic.LayoutGrid, "View", { nav.menu = viewMenu(env, listing) })
                }
            }
        }
        if (scan.running && env.data.songs.isNotEmpty()) Text("Scanning… ${scan.done} / ${if (scan.total > 0) scan.total.toString() else "?"}", Modifier.padding(start = 16.dp, bottom = 8.dp), fontSize = 13.sp, color = Dreepy.text2)
        if (scan.error != null) Text(scan.error, Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp).semantics { liveRegion = LiveRegionMode.Polite }, fontSize = 13.sp, color = Dreepy.error)
        when {
            env.data.songs.isEmpty() && (noFolders || !scan.running) -> Empty(env, scan)
            list == null && home -> HomePage(env, currentId)
            list == null -> Front(env, hasSong)
            else -> {
                if (list != ListId.PLAYLISTS) ListActions(env, listing!!.songs, listing.size)
                ZoomList(listing!!, nav, currentId, Modifier.weight(1f), rememberLazyGridState())
            }
        }
    }
}

@Composable
private fun Front(env: Env, hasSong: Boolean) {
    val nav = env.nav
    val row = roomFor((LocalSongSize.current.row - 6).coerceAtMost(54).dp, 22.sp, around = 14.dp)
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalDock.current)) {
        items(ListId.entries, key = { it.name }) { l ->
            val source = pressSource()
            // Liked is a page: its star grows into the page's header
            val opens = l == ListId.LIKED && LocalMotion.current[Anim.PAGES]
            val hero = LocalHero.current
            val tiles = LocalTiles.current
            val star = remember { arrayOfNulls<LayoutCoordinates>(1) }
            Row(
                Modifier.fillMaxWidth().height(row).press(source, .985f).clickable(source, LocalIndication.current, role = Role.Button) {
                    val from = if (opens) tiles?.rect(star[0]) else null
                    if (from != null) hero?.aim(Launch(null, l.icon, false, from, star))
                    when (l) {
                        ListId.LIKED -> nav.go(Page.Liked)
                        ListId.QUEUE -> nav.openQueue(hasSong)
                        else -> nav.openList(l)
                    }
                }.padding(start = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(18.dp),
            ) {
                Icon(
                    l.icon,
                    // away while it flies
                    if (opens) Modifier.onPlaced { star[0] = it }.drawWithContent { if (hero?.move?.launch?.holder !== star) drawContent() }
                    else Modifier,
                    24.dp,
                )
                Box(Modifier.weight(1f).height(row).padding(end = 16.dp)) {
                    Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
                        Text(l.label, Modifier.weight(1f), fontSize = 17.sp, fontWeight = FontWeight.Medium)
                        Icon(Ic.ChevronRight, size = 18.dp, color = Dreepy.ink.copy(alpha = .35f))
                    }
                    HorizontalDivider(Modifier.align(Alignment.BottomCenter), color = Dreepy.ink.copy(alpha = .1f))
                }
            }
        }
    }
}

/** The first run, or a library with nothing in it. */
@Composable
private fun Empty(env: Env, scan: ScanState) {
    val add = rememberFolderPicker(env.act.library)
    // the stored library is read a moment after the start: say nothing until it had the time
    var shown by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        delay(400)
        shown = true
    }
    if (!shown) return
    // once: it comes up into place
    val up = remember { Animatable(0f) }
    val eases = LocalMotion.current[Anim.MESSAGES]
    val length = ms(200)
    LaunchedEffect(Unit) { if (eases) up.animateTo(1f, tween(length, easing = EaseOut)) }
    val arrive = if (!eases) Modifier else Modifier.graphicsLayer {
        alpha = up.value
        translationY = (1f - up.value) * 12.dp.toPx()
    }
    Column(Modifier.fillMaxSize().then(arrive).padding(bottom = LocalDock.current), Arrangement.spacedBy(12.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
        Icon(Ic.Music, size = 44.dp, color = Dreepy.textOff)
        Text(
            if (!scan.running) "No music yet." else if (scan.total > 0) "Scanning… ${scan.done} / ${scan.total}" else "Scanning…",
            fontSize = 16.sp, fontWeight = FontWeight.Medium,
        )
        if (!scan.running) WideBtn(Modifier.padding(top = 4.dp), add, Ic.Plus, "Add folders", primary = true)
        Text(
            "Library settings", Modifier.clickable(role = Role.Button) { env.nav.openSettings(SettingsPage.LIBRARY) }.padding(horizontal = 16.dp).minimumInteractiveComponentSize(),
            fontSize = 14.sp, fontWeight = FontWeight.Medium, color = Dreepy.lit,
        )
    }
}
