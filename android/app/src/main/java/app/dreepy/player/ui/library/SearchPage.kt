package app.dreepy.player.ui.library

import androidx.compose.animation.togetherWith
import androidx.compose.animation.fadeOut
import androidx.compose.animation.fadeIn
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.Animatable
import app.dreepy.player.ui.common.EaseOut
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.LocalMotion
import androidx.compose.ui.graphics.graphicsLayer
import app.dreepy.player.ui.common.peekBack
import app.dreepy.player.ui.common.popFill
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.searchTerms
import app.dreepy.player.ui.common.CircBtn
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.Kind
import app.dreepy.player.ui.common.LocalDock
import app.dreepy.player.ui.common.Toggled
import app.dreepy.player.ui.common.ground
import app.dreepy.player.ui.common.opaque
import app.dreepy.player.ui.theme.Dreepy
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.material3.minimumInteractiveComponentSize

/** Search, full screen: back and the field, filter chips, grouped results. */
@Composable
fun SearchPage(env: Env, currentId: Long?) {
    val nav = env.nav
    val focus = LocalFocusManager.current
    val field = remember { FocusRequester() }
    var terms by remember { mutableStateOf(searchTerms(nav.query)) }
    // the search can lie over the settings, whose own Back registered before this one
    val peek = peekBack(true) { nav.back() }
    LaunchedEffect(Unit) {
        // not after coming back from a result: the keyboard would cover what was found
        if (nav.query.isEmpty()) runCatching { field.requestFocus() }
        snapshotFlow { nav.query }.collectLatest { delay(80); terms = searchTerms(it) }
    }
    Column(
        Modifier.fillMaxSize().semantics { paneTitle = "Search" }.graphicsLayer {
            // only when Back would close the search itself
            val v = if (nav.selected == null && nav.menu == null) peek.value else 0f
            translationX = v * .2f * size.width
            scaleX = 1f - .08f * v
            scaleY = scaleX
        }.ground().opaque().statusBarsPadding().imePadding(),
    ) {
        Row(Modifier.fillMaxWidth().height(60.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CircBtn(Ic.ArrowLeft, "Back", { nav.back() })
            Box(Modifier.weight(1f).height(44.dp).clip(RoundedCornerShape(22.dp)).background(Color.White.copy(alpha = .08f)).padding(horizontal = 16.dp), contentAlignment = Alignment.CenterStart) {
                if (nav.query.isEmpty()) Text("Search your library…", color = Dreepy.textOff, fontSize = 16.sp)
                BasicTextField(
                    nav.query, { nav.query = it }, Modifier.fillMaxWidth().focusRequester(field).semantics { contentDescription = "Search" },
                    singleLine = true, textStyle = TextStyle(color = Dreepy.text, fontSize = 16.sp), cursorBrush = SolidColor(Dreepy.accent),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { focus.clearFocus() }),
                )
            }
            if (nav.query.isNotEmpty()) IconBtn(Ic.X, "Clear search", { nav.query = ""; runCatching { field.requestFocus() } }, iconSize = 18.dp)
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (k in Kind.entries) {
                val on = nav.filter == k
                Row(
                    Modifier.minimumInteractiveComponentSize().height(34.dp).clip(RoundedCornerShape(17.dp)).popFill(on, Dreepy.bg3, 17.dp)
                        .border(1.dp, if (on) Toggled else Color.White.copy(alpha = .12f), RoundedCornerShape(17.dp))
                        .clickable(role = Role.Tab) { nav.selected = null; nav.filter = if (on) null else k }
                        .semantics { selected = on }.padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (on) Icon(Ic.Check, size = 14.dp, color = Toggled)
                    Text(k.label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = if (on) Toggled else Dreepy.text)
                }
            }
        }
        HorizontalDivider(color = Dreepy.border)
        // the first results after an empty field come up as one block, another filter crossfades; typing changes them at once
        val eases = LocalMotion.current[Anim.SEARCH]
        val has = terms.isNotEmpty()
        val was = remember { booleanArrayOf(has) }
        val arrive = remember(has) {
            val first = has && !was[0]
            was[0] = has
            if (eases && first) Animatable(0f) else null
        }
        val firstMs = ms(160)
        val otherMs = ms(120)
        LaunchedEffect(arrive) { arrive?.animateTo(1f, tween(firstMs, easing = EaseOut)) }
        Box(
            Modifier.weight(1f).graphicsLayer {
                val a = arrive?.value ?: 1f
                alpha = a
                translationY = (1f - a) * 8.dp.toPx()
            },
        ) {
            AnimatedContent(
                nav.filter, Modifier.fillMaxSize(),
                transitionSpec = {
                    if (eases) fadeIn(tween(otherMs, easing = EaseOut)) togetherWith fadeOut(tween(otherMs))
                    else EnterTransition.None togetherWith ExitTransition.None
                },
                label = "filter",
            ) { filter -> Results(env, terms, filter, currentId) }
            SelectionBar(env, true, Modifier.align(Alignment.BottomCenter).padding(bottom = LocalDock.current + 4.dp))
        }
    }
}

/** What was found, under one filter (the one that leaves keeps its own while it fades). */
@Composable
private fun Results(env: Env, terms: List<String>, filter: Kind?, currentId: Long?) {
    val nav = env.nav
    val focus = LocalFocusManager.current
    val results = remember(terms, filter, env) {
        if (terms.isEmpty()) null else env.data.search(terms.joinToString(" "), if (filter != null) Int.MAX_VALUE else 30)
    }
    val sorts = nav.sorts
    val alone = remember(results, filter, sorts) {
        val r = results ?: return@remember null
        val l = env.listings
        when (filter) {
            Kind.TRACKS -> l.songListing("search:tracks", "Tracks", r.songs, app.dreepy.player.library.SongSort.TITLE, false, "No results")
            Kind.ALBUMS -> l.albumListing("search:albums", "Albums", r.albums, 2, "No results")
            Kind.ARTISTS -> l.artistListing("search:artists", "Artists", r.artists, "No results")
            Kind.PLAYLISTS -> l.playlistListing("search:playlists", r.playlists)
            null -> null
        }
    }
    if (alone != null && alone.size > 0) {
        Column(Modifier.fillMaxSize()) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(end = 8.dp)) {
                Heading(alone.title, Modifier.weight(1f))
                IconBtn(Ic.Selector, "Sort", { focus.clearFocus(); nav.menu = sortMenu(env, alone) })
                IconBtn(Ic.LayoutGrid, "View", { focus.clearFocus(); nav.menu = viewMenu(env, alone) })
            }
            ListActions(env, alone.songs, alone.size)
            ZoomList(alone, nav, currentId, Modifier.weight(1f), rememberLazyGridState())
        }
    } else Box(Modifier.fillMaxSize()) { Grouped(env, results, currentId) }
}

@Composable
private fun Heading(text: String, modifier: Modifier = Modifier) =
    Text(text, modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 4.dp).semantics { heading() }, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Dreepy.text2)

/** Unfiltered: each group sorts by itself. */
@Composable
private fun Grouped(env: Env, results: app.dreepy.player.library.SearchResults?, currentId: Long?) {
    val nav = env.nav
    val focus = LocalFocusManager.current
    val sorts = nav.sorts
    val groups = remember(results, sorts, env) {
        val r = results ?: return@remember emptyList()
        val l = env.listings
        listOfNotNull(
            l.foundArtists(r.artists).takeIf { r.artists.isNotEmpty() },
            l.foundAlbums(r.albums).takeIf { r.albums.isNotEmpty() },
            l.playlistListing("search:all:playlists", r.playlists, own = true).takeIf { r.playlists.isNotEmpty() },
            l.ownListing("search:all:tracks", "Tracks", "Relevance", r.songs, { it }, { it.id }).takeIf { r.songs.isNotEmpty() },
        )
    }
    val list = rememberLazyListState()
    LaunchedEffect(list.isScrollInProgress) { if (list.isScrollInProgress) focus.clearFocus() }
    if (groups.isEmpty()) {
        if (results != null) Text(
            "No results",
            Modifier.fillMaxWidth().padding(48.dp).semantics { liveRegion = LiveRegionMode.Polite }, color = Dreepy.text2, fontSize = 14.sp, textAlign = TextAlign.Center,
        )
        return
    }
    LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(bottom = LocalDock.current + 8.dp)) {
        groups.forEachIndexed { n, group ->
            item(key = "head:${group.view}") {
                Column {
                    if (n > 0) HorizontalDivider(color = Dreepy.border)
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(end = 8.dp)) {
                        Heading(group.title, Modifier.weight(1f))
                        IconBtn(Ic.Selector, "Sort ${group.title.lowercase()}", { focus.clearFocus(); nav.menu = sortMenu(env, group) })
                    }
                    if (group.view == "search:all:tracks") ListActions(env, group.songs, group.size)
                }
            }
            rows(env, group, currentId)
        }
    }
}

private fun LazyListScope.rows(env: Env, group: Listing, currentId: Long?) {
    val nav = env.nav
    items(group.size, key = { "${group.view}:${group.key(it)}" }) { i ->
        val focus = LocalFocusManager.current
        val cell = remember(group, i) { group.cell(i) }
        val key = group.key(i).toString()
        val picked = nav.selected?.let { if (cell.songs != null) key in it else null }
        CellView(
            cell, 2, current = cell.songId != null && cell.songId == currentId, picked = picked,
            onPick = {
                focus.clearFocus()
                if (picked != null) nav.toggleSelected(key, cell.songs!!) else cell.pick()
            },
            onMenu = cell.menu?.let { m -> { focus.clearFocus(); nav.menu = m() } },
            modifier = Modifier.padding(horizontal = 8.dp),
        )
    }
}
