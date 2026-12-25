package app.dreepy.player.ui.library

import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import app.dreepy.player.ui.common.softShadow
import app.dreepy.player.ui.theme.LocalSongSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.rememberUpdatedState
import app.dreepy.player.ui.theme.Recolour
import app.dreepy.player.ui.theme.LocalPalette
import app.dreepy.player.ui.common.LocalGround
import app.dreepy.player.ui.common.rememberCoverPalette
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.platform.LocalConfiguration
import app.dreepy.player.ui.common.roomFor
import app.dreepy.player.ui.common.TopBar
import androidx.compose.ui.unit.IntOffset
import app.dreepy.player.ui.common.snapSpring
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.LocalPace
import app.dreepy.player.ui.common.occurrenceKeys
import androidx.compose.ui.draw.clipToBounds
import app.dreepy.player.ui.common.peekBack
import app.dreepy.player.ui.common.LeavingRow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.graphics.graphicsLayer
import app.dreepy.player.ui.common.LocalDepth
import app.dreepy.player.ui.common.LocalTiles
import app.dreepy.player.ui.common.LocalHero
import app.dreepy.player.ui.common.LikeStar
import app.dreepy.player.ui.common.LikeRing
import app.dreepy.player.ui.common.rememberLike
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Brush
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.semantics.contentDescription
import app.dreepy.player.ui.common.press
import app.dreepy.player.ui.common.pressSource
import app.dreepy.player.ui.common.rememberCover
import app.dreepy.player.ui.player.tintOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.Playlist
import app.dreepy.player.library.Song
import app.dreepy.player.library.albumKeyOf
import app.dreepy.player.library.LIKED
import app.dreepy.player.ui.common.CircBtn
import app.dreepy.player.ui.common.Cover
import app.dreepy.player.ui.common.DragHandle
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.LocalDock
import app.dreepy.player.ui.common.NameBox
import app.dreepy.player.ui.common.Page
import app.dreepy.player.ui.common.ConfirmBox
import app.dreepy.player.ui.common.WideBtn
import app.dreepy.player.ui.common.fmtTime
import app.dreepy.player.ui.common.glass
import app.dreepy.player.ui.common.ground
import app.dreepy.player.ui.common.opaque
import app.dreepy.player.ui.common.plural
import app.dreepy.player.ui.common.rememberReorder
import app.dreepy.player.ui.common.reorderRow
import app.dreepy.player.ui.theme.Dreepy
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.Role

/** A detail page over the library. `playing`: the player is not paused. */
@Composable
fun DetailPage(env: Env, page: Page, currentId: Long?, playing: Boolean) {
    val title = when (page) {
        is Page.Album -> "Album"
        is Page.Artist -> "Artist"
        is Page.Playlist, Page.Liked, is Page.Mix -> "Playlist"
        Page.Wishlist -> "Wishlist"
    }
    Box(Modifier.fillMaxSize().ground().opaque().semantics { paneTitle = title }) {
        // right after a turn of the phone the library is built again: nothing is "gone" yet
        if (page == Page.Wishlist) WishlistPage(env)
        else if (env.data.songs.isNotEmpty()) when (page) {
            is Page.Album -> AlbumPage(env, page.key, currentId, playing)
            is Page.Artist -> env.data.artistByName[page.name]?.let { ArtistPage(env, it, currentId, playing) }
                ?: Gone(env, "Artist", "This artist has no albums in the library.")
            is Page.Playlist -> PlaylistPage(env, page.id, currentId, playing)
            Page.Liked -> PlaylistPage(env, null, currentId, playing)
            is Page.Mix -> MixPage(env, page.mix, currentId, playing)
            Page.Wishlist -> {}
        }
        SelectionBar(env, !env.nav.searchOpen, Modifier.align(Alignment.BottomCenter).padding(bottom = LocalDock.current + 4.dp))
    }
}

@Composable
private fun MixPage(env: Env, id: String, currentId: Long?, playing: Boolean) {
    // as it was when the page was opened: playing from it must not reorder it under the finger
    val mix = remember(id) { Mixes.of(env.data, id, System.currentTimeMillis()) } ?: return Gone(env, "Playlist", "There is nothing in this mix.")
    val sorts = env.nav.sorts
    val listing = remember(env, mix, sorts) {
        env.listings.ownListing("page:mix", "Songs", "Mix order", mix.songs.withIndex().toList(), { it.value }, { it.index }, cell = { r, list, i ->
            env.listings.songCell(r.value, list, i, "${r.value.artist} • ${fmtTime(r.value.durationSec)}")
        })
    }
    var saved by rememberSaveable(id) { mutableStateOf(false) }
    Detail(
        env, "Playlist", mix.name, "${plural(mix.songs.size, "song")} • ${fmtTime(mix.songs.sumOf { it.durationSec })}", listing, currentId,
        current = mix.songs.any { it.id == currentId }, playing = playing, section = "Songs",
        art = null,
        cover = { MoodArt(mix.mood, Modifier.fillMaxSize().clip(RoundedCornerShape(12.dp))) },
        actions = {
            IconBtn(if (saved) Ic.Check else Ic.Plus, if (saved) "Saved to playlists" else "Save as playlist", {
                if (!saved) env.act.createPlaylist(mix.name, mix.songs.map { it.id })
                saved = true
            })
        },
    )
}

@Composable
private fun Gone(env: Env, title: String, message: String) {
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        TopBar(title, { env.nav.back() })
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text(message, Modifier.padding(24.dp), color = Dreepy.text2, fontSize = 15.sp, textAlign = TextAlign.Center) }
    }
}

/**
 * The frame of an album, artist or playlist page: back and actions on top; then the cover, what it is, its name, a line or
 * two, Play, Shuffle and Select; then the list, with the library's sort, densities, letters and selection. The name moves up
 * into the top bar once it has scrolled away.
 */
@Composable
private fun Detail(
    env: Env,
    type: String,
    name: String,
    meta: String,
    listing: Listing,
    currentId: Long?,
    /** The song that plays is one of these. */
    current: Boolean,
    playing: Boolean,
    section: String,
    /** The song whose cover colours the page. */
    art: Song?,
    cover: @Composable () -> Unit,
    by: (@Composable () -> Unit)? = null,
    actions: (@Composable RowScope.() -> Unit)? = null,
    footer: (androidx.compose.foundation.lazy.grid.LazyGridScope.() -> Unit)? = null,
    /** An album: numbered rows, nothing over them. */
    numbered: Boolean = false,
    /** A star after the name. */
    starred: Boolean = false,
) {
    val nav = env.nav
    val state = rememberLazyGridState()
    val density = LocalDensity.current
    // the cover leaves room for the first songs on any screen; a turned phone has it beside the words
    val screen = LocalConfiguration.current
    val wide = screen.screenWidthDp > screen.screenHeightDp
    val side = if (wide) (screen.screenHeightDp * .4f).coerceIn(120f, 220f).dp else minOf(screen.screenWidthDp * .66f, screen.screenHeightDp * .34f).coerceIn(160f, 300f).dp
    val gone = if (wide) 60.dp else side + 66.dp
    // the header's cover and title take about this much before the name is out of sight
    val away by remember(state, gone) {
        derivedStateOf { state.firstVisibleItemIndex > 0 || state.firstVisibleItemScrollOffset > with(density) { gone.toPx() } }
    }
    val alpha = animateFloatAsState(if (away) 1f else 0f, tween(ms(160, Anim.SLIDES)), label = "title")
    val hero = LocalHero.current
    val tiles = LocalTiles.current
    val depth = LocalDepth.current
    // while the cover flies in, what is under it comes up into place
    val rise = Modifier.graphicsLayer {
        val m = hero?.move
        translationY = if (m != null && m.depth == depth) (1f - hero.t.value) * 16.dp.toPx() else 0f
    }
    val image = rememberCover(art, 96)
    val tint = remember(image) { image?.let(::tintOf) }
    val mood = rememberCoverPalette(art)
    val light = LocalPalette.current.light
    val ground = rememberUpdatedState(mood?.frame ?: Color.Transparent)
    Recolour(mood ?: LocalPalette.current) {
    CompositionLocalProvider(LocalGround provides if (mood != null) ground else LocalGround.current) {
    Column(
        Modifier.fillMaxSize().drawBehind {
            if (mood != null) drawRect(mood.frame)
            else if (tint != null) drawRect(Brush.verticalGradient(listOf(tint.copy(alpha = if (light) .18f else 1f), tint.copy(alpha = 0f)), endY = size.height * .75f))
        }.statusBarsPadding(),
    ) {
        Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            CircBtn(Ic.ArrowLeft, "Back", { nav.back() })
            Text(name, Modifier.weight(1f).padding(horizontal = 12.dp).graphicsLayer { this.alpha = alpha.value }, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (actions != null) Row(Modifier.glass(RoundedCornerShape(23.dp)).padding(horizontal = 4.dp)) { actions() }
        }
        val tracks = listing.songs()
        val on = current && playing
        CompositionLocalProvider(LocalPageRows provides PageRows(numbered, env.data.liked)) {
        ZoomList(listing, nav, currentId, Modifier.weight(1f), state, header = {
            val picture: @Composable (Modifier) -> Unit = { place ->
                Box(
                    place.padding(top = 14.dp).size(side)
                        .onGloballyPositioned { if (tiles != null) hero?.placed(depth, it, tiles) }
                        // the flying picture stands for it
                        .graphicsLayer { this.alpha = if (hero?.move?.depth == depth) 0f else 1f }
                        .softShadow(RoundedCornerShape(8.dp), .30f, 24.dp, 10.dp),
                ) { cover() }
            }
            val words: @Composable (Modifier) -> Unit = { place ->
                val align = if (wide) Alignment.Start else Alignment.CenterHorizontally
                Column(place.then(rise).fillMaxWidth(), horizontalAlignment = align) {
                    val text = if (wide) TextAlign.Start else TextAlign.Center
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        Text(name, Modifier.weight(1f, fill = false).semantics { heading() }, fontSize = 18.sp, lineHeight = 23.sp, fontWeight = FontWeight.Bold, textAlign = text, maxLines = if (wide) 2 else 3, overflow = TextOverflow.Ellipsis)
                        if (starred) Icon(Ic.StarFilled, size = 13.dp, color = Dreepy.text2)
                    }
                    by?.invoke()
                    Text(meta, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Dreepy.text2, textAlign = text)
                    Row(Modifier.padding(top = 16.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        RoundAction(Ic.ArrowsShuffle, "Shuffle", tracks.isNotEmpty()) { env.act.shuffle(tracks) }
                        val source = pressSource()
                        Row(
                            Modifier.height(48.dp).widthIn(min = 164.dp).alpha(if (tracks.isNotEmpty()) 1f else .45f).press(source, .97f).clip(RoundedCornerShape(24.dp)).background(Dreepy.ink)
                                .clickable(source, LocalIndication.current, enabled = tracks.isNotEmpty(), role = Role.Button) { if (current) env.act.player.toggle() else env.act.play(tracks) }
                                .semantics(mergeDescendants = true) { contentDescription = if (on) "Pause" else "Play" },
                            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(if (on) Ic.PlayerPause else Ic.PlayerPlay, size = 18.dp, color = Dreepy.frame)
                            Text(if (on) "Pause" else "Play", color = Dreepy.frame, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                        }
                        RoundAction(Ic.Check, "Select", tracks.isNotEmpty(), if (nav.selected != null) Dreepy.lit else Dreepy.ink) { nav.toggleSelecting() }
                    }
                }
            }
            Column(Modifier.fillMaxWidth()) {
                if (wide) Row(Modifier.padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                    picture(Modifier)
                    words(Modifier.weight(1f))
                } else {
                    picture(Modifier.align(Alignment.CenterHorizontally).padding(top = 0.dp, bottom = 16.dp))
                    words(Modifier.padding(horizontal = 8.dp))
                }
                // the list begins at a hairline, with nothing between it and the buttons
                if (listing.size > 0) Box(rise.padding(start = 12.dp, end = 12.dp, top = 18.dp).fillMaxWidth().height(1.dp).background(Dreepy.ink.copy(alpha = .13f)))
                else Spacer(Modifier.height(16.dp))
            }
        }, footer = {
            footer?.invoke(this)
            // sorting and the view are asked for after the songs, out of the way of the first ones
            if (listing.size > 0) item(key = "order", span = { androidx.compose.foundation.lazy.grid.GridItemSpan(maxLineSpan) }) {
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(section, Modifier.weight(1f), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Dreepy.textOff)
                    IconBtn(Ic.Selector, "Sort", { nav.menu = sortMenu(env, listing) }, color = Dreepy.text2)
                    IconBtn(Ic.LayoutGrid, "View", { nav.menu = viewMenu(env, listing) }, color = Dreepy.text2)
                }
            }
        })
        }
    }
    }
    }
}

@Composable
private fun AlbumPage(env: Env, key: String, currentId: Long?, playing: Boolean) {
    val a = env.data.albumByKey[key] ?: return Gone(env, "Album", "This album is no longer in the library.")
    val nav = env.nav
    val sorts = nav.sorts
    val listing = remember(env, a, sorts) {
        val discs = a.songs.map { it.discNo ?: 1 }.toSet().size > 1
        env.listings.ownListing("page:album", "Songs", "Track number", a.songs, { it }, { it.id }, cell = { t, list, i ->
            val base = env.listings.songCell(t, list, i)
            Cell(
                base.title, listOfNotNull("Disc ${t.discNo ?: 1}".takeIf { discs }, t.artist.takeIf { it != a.artist }).joinToString(" • "),
                number = t.trackNo ?: (a.songs.indexOf(t) + 1), songId = t.id, spatial = t.spatial, songs = base.songs, menu = base.menu, pick = base.pick,
            )
        })
    }
    val ids = a.songs.map { it.id }
    val liked = env.act.allLiked(ids)
    Detail(
        env, "Album", a.title, "${a.year?.let { "$it • " } ?: ""}${plural(a.songs.size, "song")} • ${fmtTime(a.seconds)}", listing, currentId,
        current = a.songs.any { it.id == currentId }, playing = playing, section = "Songs",
        art = a.artSong,
        cover = { Cover(a.artSong, 1024, Modifier.fillMaxSize(), 8.dp, Ic.Disc, 80.dp) },
        numbered = true, starred = liked,
        by = {
            Text(a.artist, Modifier.clickable(role = Role.Button) { nav.go(Page.Artist(a.artist)) }.padding(vertical = 2.dp), fontSize = 17.sp, color = Dreepy.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        },
        actions = {
            val like = rememberLike(a.key)
            LikeRing(like, Dreepy.lit) {
                IconBtn(Ic.Star, if (liked) "Unlike all" else "Like all", { like.tap(liked); env.act.toggleLike(ids) }) {
                    LikeStar(like, liked, 20.dp, Dreepy.lit, Dreepy.text)
                }
            }
            IconBtn(Ic.Dots, "More", { nav.menu = env.act.albumMenu(a) })
        },
    )
}

/** A round button beside a page's Play. */
@Composable
private fun RoundAction(icon: Ic, label: String, enabled: Boolean, ink: Color = Dreepy.ink, onClick: () -> Unit) {
    val source = pressSource()
    Box(
        Modifier.size(48.dp).alpha(if (enabled) 1f else .45f).press(source, .9f).clip(CircleShape).background(Dreepy.ink.copy(alpha = .14f))
            .clickable(source, LocalIndication.current, enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, size = 20.dp, color = ink) }
}

/** A position in the playlist goes along, since missing songs are skipped. */
private class Entry(val song: Song, val at: Int)

@Composable
private fun PlaylistPage(env: Env, id: Long?, currentId: Long?, playing: Boolean) {
    val nav = env.nav
    val p = if (id == null) env.data.likedPlaylist else env.data.playlists.firstOrNull { it.id == id }
    if (id != null && p == null) return Gone(env, "Playlist", "This playlist is gone.")
    val rows = remember(env, p) { p?.songIds.orEmpty().mapIndexedNotNull { at, sid -> env.data.songById[sid]?.let { Entry(it, at) } } }
    val name = if (id == null) LIKED else p!!.name
    val sorts = nav.sorts
    // its own order until another is chosen; that one only for looking: editing and dragging are the playlist's
    val listing = remember(env, rows, sorts) {
        env.listings.ownListing(
            if (id == null) "page:liked" else "page:playlist:$id", "Songs", "Playlist order", rows, { it.song }, { it.at },
            empty = if (id == null) "Star a song to add it here." else "Hold a song or album, then Add to playlist.",
            cell = { r, list, i ->
                val base = env.listings.songCell(r.song, list, i, "${r.song.artist} • ${fmtTime(r.song.durationSec)}")
                Cell(
                    base.title, base.sub, art = base.art, songId = r.song.id, spatial = r.song.spatial, songs = base.songs, pick = base.pick,
                    menu = { env.act.selectable(env.act.songMenu(r.song, list, i, p, r.at), r.at.toString()) { listOf(r.song) } },
                )
            },
        )
    }
    val songs = rows.map { it.song }
    Detail(
        env, "Playlist", name, "${plural(songs.size, "song")} • ${fmtTime(songs.sumOf { it.durationSec })}", listing, currentId,
        current = songs.any { it.id == currentId }, playing = playing, section = "Songs",
        art = if (id == null) null else songs.firstOrNull { it.hasArt },
        cover = {
            val art = if (id == null) null else songs.firstOrNull { it.hasArt }
            if (art != null) Cover(art, 1024, Modifier.fillMaxSize(), 12.dp)
            else Box(Modifier.fillMaxSize().clip(RoundedCornerShape(12.dp)).background(Dreepy.bg2), contentAlignment = Alignment.Center) {
                Icon(if (id == null) Ic.Star else Ic.Playlist, size = 88.dp, color = Dreepy.textOff)
            }
        },
        actions = if (p == null) null else ({
            IconBtn(Ic.Pencil, "Edit playlist", { nav.editing = true })
            IconBtn(Ic.Dots, "More", { nav.menu = env.act.playlistMenu(p, songs) })
        }),
    )
    if (nav.editing && p != null) Editing(env, p, rows, name, id == null)
}

/** Songs are reordered and removed here, with a handle per row; renaming and deleting are there too. */
@Composable
private fun Editing(env: Env, p: Playlist, rows: List<Entry>, name: String, liked: Boolean) {
    val nav = env.nav
    val list = rememberLazyListState()
    val reorder = rememberReorder(list)
    val song = LocalSongSize.current
    val row = roomFor(song.row.dp, (song.title + 5).sp, (song.sub + 5).sp, around = 8.dp)
    val rowPx = with(LocalDensity.current) { row.toPx() }
    val peek = peekBack(nav.menu == null && nav.confirm == null && nav.nameBox == null) { nav.back() }
    Column(Modifier.fillMaxSize().graphicsLayer {
        translationX = peek.value * .2f * size.width
        scaleX = 1f - .08f * peek.value
        scaleY = scaleX
    }.ground().opaque().statusBarsPadding()) {
        TopBar("Editing $name", { nav.back() }, icon = Ic.X, back = "Done editing") {
            if (!liked) Row(Modifier.glass(RoundedCornerShape(24.dp)).padding(horizontal = 4.dp)) {
                IconBtn(Ic.Pencil, "Rename playlist", { nav.nameBox = NameBox(p.id, p.name) })
                IconBtn(Ic.Trash, "Delete playlist", {
                    nav.confirm = ConfirmBox("Delete “${p.name}”?", "Its songs stay in the library.", "Delete") { env.act.deletePlaylist(p.id) }
                })
            }
        }
        if (rows.isEmpty()) Text("No songs.", Modifier.fillMaxWidth().padding(24.dp), color = Dreepy.text2)
        val keys = remember(rows) { occurrenceKeys(rows.map { it.song.id }) }
        val rowsMove = LocalMotion.current[Anim.ROWS]
        val pace = LocalPace.current
        Box(Modifier.fillMaxSize().clipToBounds()) {
        LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(bottom = LocalDock.current)) {
            itemsIndexed(rows, key = { i, _ -> keys[i] }) { i, r ->
                val place = if (!rowsMove) Modifier else Modifier.animateItem(
                    fadeInSpec = null, fadeOutSpec = null,
                    placementSpec = if (reorder.quiet) null else snapSpring(pace, IntOffset(1, 1)),
                )
                Box(place.reorderRow(reorder, i).then(if (reorder.from == i) Modifier.background(Dreepy.bg3) else Modifier.ground())) {
                    CellView(Cell(r.song.title, r.song.artist, art = r.song, pick = {}), 2, current = false, picked = null, onPick = {}, onMenu = null, modifier = Modifier.padding(start = 8.dp), end = {
                        IconBtn(Ic.X, "Remove ${r.song.title}", { env.act.removeFromPlaylist(p, r.at) }, color = Dreepy.text2)
                        DragHandle(reorder, i, rows.size, 0, rowPx, "Move ${r.song.title}", { nav.menu = it }) { from, to ->
                            if (from in rows.indices && to in rows.indices) env.act.moveInPlaylist(p, rows[from].at, rows[to].at)
                        }
                    })
                }
            }
        }
        if (rowsMove) LeavingRow(keys, rows, rows.size, list) { r ->
            Box(Modifier.ground()) {
                CellView(Cell(r.song.title, r.song.artist, art = r.song, pick = {}), 2, current = false, picked = null, onPick = {}, onMenu = null, modifier = Modifier.padding(start = 8.dp))
            }
        }
        }
    }
}

/** The picture whose colour a page takes, for what floats over it. */
fun pageArt(env: Env, page: Page?): Song? = when (page) {
    is Page.Album -> env.data.albumByKey[page.key]?.artSong
    is Page.Playlist -> env.data.playlists.firstOrNull { it.id == page.id }?.songIds?.firstNotNullOfOrNull { env.data.songById[it]?.takeIf { s -> s.hasArt } }
    else -> null
}
