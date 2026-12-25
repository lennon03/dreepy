package app.dreepy.player.ui.library

import app.dreepy.player.ui.theme.accented
import app.dreepy.player.ui.theme.Recolour
import app.dreepy.player.ui.theme.DarkPalette
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.Artist
import app.dreepy.player.library.Song
import app.dreepy.player.ui.common.CircBtn
import app.dreepy.player.ui.common.Cover
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.LocalDock
import app.dreepy.player.ui.common.MenuHead
import app.dreepy.player.ui.common.Page
import app.dreepy.player.ui.common.menuOf
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.common.plural
import app.dreepy.player.ui.common.press
import app.dreepy.player.ui.common.pressSource
import app.dreepy.player.ui.common.rememberBanner
import app.dreepy.player.ui.common.rememberCover
import app.dreepy.player.ui.player.tintOf
import app.dreepy.player.ui.sound.UiPrefs
import app.dreepy.player.ui.theme.Dreepy

/**
 * An artist: their wide photo over the top of the page (the cover of one of their albums while there is none), the name
 * on it, play, info and like; then the newest release, the songs played most, the albums and the liked ones. The page
 * takes the picture's colour.
 */
@Composable
fun ArtistPage(env: Env, a: Artist, currentId: Long?, playing: Boolean) = Recolour(DarkPalette.accented(UiPrefs.of(LocalContext.current).accent)) { ArtistSheet(env, a, currentId, playing) }

@Composable
private fun ArtistSheet(env: Env, a: Artist, currentId: Long?, playing: Boolean) {
    val nav = env.nav
    val online = UiPrefs.of(LocalContext.current).artistWeb
    val banner = rememberBanner(a.name, online) ?: rememberCover(a.artSong, 1024)
    val tint = remember(banner) { banner?.let(::tintOf) ?: Color(0xFF101012) }
    val tracks = remember(a) { a.albums.flatMap { it.songs } }
    val top = remember(a) { tracks.sortedWith(compareByDescending<Song> { it.plays }.thenByDescending { it.playedAt ?: 0L }).take(5) }
    val latest = remember(a) { a.albums.maxByOrNull { it.year ?: 0 } }
    val liked = tracks.filter { it.id in env.data.liked }
    val current = tracks.any { it.id == currentId }
    val on = current && playing
    val screen = LocalConfiguration.current
    val wide = screen.screenWidthDp > screen.screenHeightDp
    val heroHeight = if (wide) (screen.screenHeightDp * .85f).dp else (screen.screenHeightDp * .52f).coerceIn(320f, 480f).dp
    val list = rememberLazyListState()
    val gone = with(LocalDensity.current) { (heroHeight - 130.dp).toPx() }
    val away by remember(list) { derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > gone } }
    val bar by animateFloatAsState(if (away) 1f else 0f, tween(ms(180)), label = "bar")
    Box(Modifier.fillMaxSize().background(tint)) {
        LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(bottom = LocalDock.current + 16.dp)) {
            item(key = "hero") {
                Box(Modifier.fillMaxWidth().height(heroHeight)) {
                    if (banner != null) Image(
                        banner, null,
                        // it moves at half the list's pace, as if behind it
                        Modifier.fillMaxSize().graphicsLayer { if (list.firstVisibleItemIndex == 0) translationY = list.firstVisibleItemScrollOffset * .5f },
                        contentScale = ContentScale.Crop, alignment = Alignment.TopCenter,
                    ) else Box(Modifier.fillMaxSize().background(Dreepy.bg2), contentAlignment = Alignment.Center) { Icon(Ic.Microphone2, size = 96.dp, color = Dreepy.textOff) }
                    Box(
                        Modifier.fillMaxSize().background(
                            Brush.verticalGradient(0f to Color.Black.copy(alpha = .25f), .22f to Color.Transparent, .55f to tint.copy(alpha = .10f), .82f to tint.copy(alpha = .82f), 1f to tint),
                        ),
                    )
                    Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 24.dp, vertical = 6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            a.name, Modifier.semantics { heading() }, fontSize = 40.sp, lineHeight = 44.sp, letterSpacing = (-1).sp, fontWeight = FontWeight.ExtraBold,
                            color = Color.White, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis,
                        )
                        Text("${plural(a.albums.size, "album")} • ${plural(a.songCount, "song")}", fontSize = 13.sp, color = Color.White.copy(alpha = .62f))
                        Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(28.dp), verticalAlignment = Alignment.CenterVertically) {
                            Disc(Ic.Dots, "More") { nav.menu = env.act.artistMenu(a) }
                            val source = pressSource()
                            Box(
                                Modifier.size(68.dp).press(source, .93f).clip(CircleShape).background(Color.White)
                                    .clickable(source, LocalIndication.current, role = Role.Button) { if (current) env.act.player.toggle() else env.act.play(tracks) }
                                    .semantics { contentDescription = if (on) "Pause" else "Play" },
                                contentAlignment = Alignment.Center,
                            ) { Icon(if (on) Ic.PlayerPause else Ic.PlayerPlay, size = 30.dp, color = Color(0xFF111113)) }
                            Disc(Ic.ArrowsShuffle, "Shuffle") { env.act.shuffle(tracks) }
                        }
                    }
                }
            }
            if (latest != null) item(key = "latest") {
                Row(
                    Modifier.padding(horizontal = 16.dp, vertical = 10.dp).fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Color.White.copy(alpha = .10f))
                        .clickable(role = Role.Button) { nav.go(Page.Album(latest.key)) }.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Cover(latest.artSong, 256, Modifier.size(86.dp), 8.dp, Ic.Disc, 40.dp)
                    Column(Modifier.weight(1f)) {
                        Text(latest.year?.let { "Latest release · $it" } ?: "Latest release", fontSize = 12.sp, color = Color.White.copy(alpha = .6f))
                        Text(latest.title, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text(plural(latest.songs.size, "song"), fontSize = 13.sp, color = Color.White.copy(alpha = .6f))
                    }
                    Disc(Ic.PlayerPlay, "Play ${latest.title}") { env.act.play(latest.songs) }
                }
            }
            item(key = "top-head") { Head("Top songs") }
            itemsIndexed(top, key = { _, s -> "top${s.id}" }) { i, s -> ArtistRow(env, s, i, top, s.id == currentId) }
            item(key = "albums-head") { Head("Albums") }
            item(key = "albums") {
                LazyRow(contentPadding = PaddingValues(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    items(a.albums, key = { it.key }) { album ->
                        val source = pressSource()
                        Column(Modifier.width(160.dp).press(source, .96f).clickable(source, LocalIndication.current, role = Role.Button) { nav.go(Page.Album(album.key)) }) {
                            Cover(album.artSong, 512, Modifier.size(160.dp), 10.dp, Ic.Disc, 56.dp)
                            Text(album.title, Modifier.padding(top = 6.dp), fontSize = 14.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(album.year?.toString() ?: plural(album.songs.size, "song"), fontSize = 13.sp, color = Color.White.copy(alpha = .6f))
                        }
                    }
                }
            }
            if (liked.isNotEmpty()) {
                item(key = "liked-head") { Head("Liked songs") }
                itemsIndexed(liked, key = { _, s -> "liked${s.id}" }) { i, s -> ArtistRow(env, s, i, liked, s.id == currentId) }
            }
        }
        Box(Modifier.fillMaxWidth().background(tint.copy(alpha = .94f * bar)).statusBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp)) {
            CircBtn(Ic.ArrowLeft, "Back", { nav.back() }, Modifier.align(Alignment.CenterStart))
            Text(a.name, Modifier.align(Alignment.Center).padding(horizontal = 60.dp).graphicsLayer { alpha = bar }, fontSize = 17.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            CircBtn(Ic.DotsVertical, "Artist options", { nav.menu = env.act.artistMenu(a) }, Modifier.align(Alignment.CenterEnd))
        }
    }
}

@Composable
private fun Head(title: String) {
    Text(title, Modifier.padding(start = 20.dp, top = 18.dp, bottom = 8.dp).semantics { heading() }, fontSize = 20.sp, fontWeight = FontWeight.Bold)
}

/** A round button on the picture's colours. */
@Composable
private fun Disc(icon: Ic, label: String, onClick: () -> Unit) {
    val source = pressSource()
    Box(
        Modifier.size(48.dp).press(source, .9f).clip(CircleShape).background(Color.White.copy(alpha = .16f))
            .clickable(source, LocalIndication.current, role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, size = 20.dp, color = Color.White) }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun ArtistRow(env: Env, song: Song, at: Int, list: List<Song>, current: Boolean) {
    val source = pressSource()
    val menu = { env.nav.menu = env.act.songMenu(song, list, at) }
    Row(
        Modifier.fillMaxWidth().height(60.dp).press(source, .985f)
            .combinedClickable(interactionSource = source, indication = LocalIndication.current, onClick = { env.act.play(list, at) }, onLongClick = menu, onLongClickLabel = "More")
            .padding(start = 20.dp, end = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Cover(song, 96, Modifier.size(46.dp), 7.dp)
        Column(Modifier.weight(1f)) {
            Text(song.title, fontSize = 16.sp, fontWeight = FontWeight.Medium, color = if (current) Dreepy.lit else Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(listOfNotNull(song.album.ifEmpty { null }, song.year?.toString()).joinToString(" · "), fontSize = 13.sp, color = Color.White.copy(alpha = .6f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        IconBtn(Ic.Dots, "More for ${song.title}", menu, color = Color.White.copy(alpha = .7f))
    }
}
