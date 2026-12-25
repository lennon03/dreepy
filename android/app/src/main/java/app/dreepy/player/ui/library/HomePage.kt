package app.dreepy.player.ui.library

import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.ui.theme.LocalPalette
import app.dreepy.player.ui.common.softShadow
import app.dreepy.player.ui.theme.LocalSongSize
import androidx.compose.foundation.layout.offset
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.Album
import app.dreepy.player.library.Artist
import app.dreepy.player.library.LibraryViews
import app.dreepy.player.library.Song
import app.dreepy.player.library.albumKeyOf
import app.dreepy.player.library.mostPlayed
import app.dreepy.player.library.recentlyAdded
import app.dreepy.player.library.recentlyPlayed
import app.dreepy.player.ui.common.Cover
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.LocalDock
import app.dreepy.player.ui.common.Page
import app.dreepy.player.ui.common.press
import app.dreepy.player.ui.common.pressSource
import app.dreepy.player.ui.theme.Dreepy

/** Where the circles sit on a card: size, left, top. */
private val FACES = listOf(Triple(128, 22, 22), Triple(88, 128, 92), Triple(70, 40, 150))

/** A month: what counts as an obsession is what was played again and again in the last one. */
private const val OBSESSION_MS = 30L * 24 * 3600 * 1000

/** A big card of "Top picks". */
internal class Pick(val kind: String, val title: String, val sub: String, val mood: Mood, val faces: List<Song>, val opens: () -> Unit)

/** What Home shows, worked out from the library. */
internal class HomeContent(
    val obsessions: List<Song>,
    val liked: List<Song>,
    val recentAlbums: List<Album>,
    val addedAlbums: List<Album>,
    val artists: List<Artist>,
    val mostPlayed: List<Song>,
)

internal fun homeContent(data: LibraryViews, now: Long): HomeContent {
    val played = recentlyPlayed(data.songs)
    val obsessed = data.songs.filter { it.plays > 1 && (it.playedAt ?: 0) > now - OBSESSION_MS }.sortedByDescending { it.plays }.take(24)
    fun albums(songs: List<Song>) = songs.asSequence().map { albumKeyOf(it) }.distinct().mapNotNull { data.albumByKey[it] }.take(12).toList()
    val plays = HashMap<String, Int>()
    for (s in data.songs) if (s.plays > 0) plays.merge(data.artistNameOf(s), s.plays, Int::plus)
    return HomeContent(
        obsessed,
        data.likedPlaylist?.songIds.orEmpty().mapNotNull { data.songById[it] },
        albums(played),
        albums(recentlyAdded(data.songs)),
        data.artists.sortedByDescending { plays[it.name] ?: 0 }.take(12),
        mostPlayed(data.songs),
    )
}

@Composable
fun HomePage(env: Env, currentId: Long?) {
    val data = env.data
    // worked out again when the library changes, not as the clock moves
    val home = remember(data) { homeContent(data, System.currentTimeMillis()) }
    val nav = env.nav
    val act = env.act
    val wishlist = LocalWishlist.current
    val wishes = wishlist?.items?.collectAsStateWithLifecycle()?.value.orEmpty()
    val picks = remember(home, wishes.size) {
        buildList {
            if (home.obsessions.isNotEmpty()) add(Pick("Made for you", "Obsessions", "What you keep coming back to", Mood.FOLDS, emptyList()) { nav.go(Page.Mix(Mixes.OBSESSIONS)) })
            if (home.liked.isNotEmpty()) add(Pick("Your songs", "Liked songs", "${home.liked.size} songs", Mood.RAYS, emptyList()) { nav.go(Page.Liked) })
            if (home.mostPlayed.isNotEmpty()) add(Pick("All time", "Most played", "Your top songs, in order", Mood.PEAKS, emptyList()) { nav.go(Page.Mix(Mixes.MOST)) })
            home.artists.firstOrNull()?.let { a ->
                add(Pick("Featuring", a.name, "Essentials", Mood.ORBS, a.albums.mapNotNull { it.artSong }.take(3)) { nav.go(Page.Mix(Mixes.ARTIST + a.name)) })
            }
            if (wishes.isNotEmpty()) add(Pick("Want to buy", "Wishlist", "${wishes.size} wished", Mood.RAYS, emptyList()) { nav.go(Page.Wishlist) })
            add(Pick("Surprise me", "Shuffle mix", "A mix of ${minOf(data.songs.size, Mixes.SHUFFLED)} songs", Mood.TILES, emptyList()) { nav.go(Page.Mix(Mixes.SHUFFLE + System.currentTimeMillis())) })
        }
    }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalDock.current + 16.dp), verticalArrangement = Arrangement.spacedBy(26.dp)) {
        item(key = "picks") {
            Column {
                Section("Top picks for you")
                LazyRow(contentPadding = PaddingValues(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    items(picks, key = { it.title }) { PickCard(it) }
                }
            }
        }
        if (home.recentAlbums.isNotEmpty()) item(key = "recent") {
            Column {
                Section("Recently played")
                Albums(env, home.recentAlbums)
            }
        }
        if (home.obsessions.isNotEmpty()) item(key = "obsessions") {
            Column {
                Section("Your obsessions") { nav.go(Page.Mix(Mixes.OBSESSIONS)) }
                SongColumns(env, home.obsessions, currentId)
            }
        }
        if (home.liked.isNotEmpty()) item(key = "liked") {
            Column {
                Section("Liked songs") { nav.go(Page.Liked) }
                SongColumns(env, home.liked.take(24), currentId)
            }
        }
        item(key = "added") {
            Column {
                Section("Recently added")
                Albums(env, home.addedAlbums)
            }
        }
        item(key = "artists") {
            Column {
                Section("Your artists") { nav.openList(ListId.ARTISTS) }
                LazyRow(contentPadding = PaddingValues(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    items(home.artists, key = { it.name }) { a ->
                        val source = pressSource()
                        Column(
                            Modifier.width(104.dp).press(source, .95f).clickable(source, LocalIndication.current, role = Role.Button) { nav.go(Page.Artist(a.name)) },
                            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Cover(a.artSong, 256, Modifier.size(104.dp), 52.dp, Ic.Microphone2, 36.dp)
                            Text(a.name, fontSize = 13.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

/** A section's name; with `more`, a chevron that goes to all of it. */
@Composable
private fun Section(title: String, more: (() -> Unit)? = null) {
    Row(
        Modifier.fillMaxWidth().then(if (more != null) Modifier.clickable(role = Role.Button, onClick = more) else Modifier).padding(start = 20.dp, end = 20.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(title, Modifier.semantics { heading() }, fontSize = 21.sp, fontWeight = FontWeight.Bold)
        if (more != null) Icon(Ic.ChevronRight, size = 20.dp, color = Dreepy.text2)
    }
}

@Composable
private fun PickCard(pick: Pick) {
    val source = pressSource()
    Box(
        Modifier.size(232.dp, 292.dp).press(source, .97f).softShadow(RoundedCornerShape(16.dp), lift(), 18.dp, 6.dp).clip(RoundedCornerShape(16.dp))
            .clickable(source, LocalIndication.current, role = Role.Button, onClick = pick.opens)
            .semantics { contentDescription = "${pick.title}, ${pick.sub}" },
    ) {
        MoodArt(pick.mood, Modifier.fillMaxSize())
        // an artist's own covers, as circles among the shapes
        pick.faces.forEachIndexed { i, song ->
            val (side, x, y) = FACES[i]
            Cover(song, 256, Modifier.offset(x.dp, y.dp).size(side.dp), (side / 2).dp, Ic.Disc, 30.dp)
        }
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Color.Black.copy(alpha = .12f), .45f to Color.Transparent, 1f to Color.Black.copy(alpha = .82f))))
        Column(Modifier.align(Alignment.BottomStart).padding(16.dp)) {
            Text(pick.kind, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Color.White.copy(alpha = .72f))
            Text(pick.title, fontSize = 27.sp, lineHeight = 31.sp, fontWeight = FontWeight.Bold, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(pick.sub, fontSize = 13.sp, color = Color.White.copy(alpha = .72f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun Albums(env: Env, albums: List<Album>) {
    LazyRow(contentPadding = PaddingValues(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        items(albums, key = { it.key }) { a ->
            val source = pressSource()
            Column(Modifier.width(150.dp).press(source, .96f).clickable(source, LocalIndication.current, role = Role.Button) { env.nav.go(Page.Album(a.key)) }) {
                Cover(a.artSong, 512, Modifier.size(150.dp).softShadow(RoundedCornerShape(10.dp), lift(), 10.dp, 3.dp), 10.dp, Ic.Disc, 56.dp)
                Text(a.title, Modifier.padding(top = 6.dp), fontSize = 14.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(a.artist, fontSize = 13.sp, color = Dreepy.text2, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/** Songs in columns of four that are swiped sideways. */
@Composable
private fun SongColumns(env: Env, songs: List<Song>, currentId: Long?) {
    val columns = remember(songs) { songs.withIndex().toList().chunked(4) }
    LazyRow(contentPadding = PaddingValues(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        items(columns, key = { it.first().index }) { column ->
            Column(Modifier.width(if (columns.size > 1) 318.dp else 360.dp)) {
                column.forEach { (i, s) -> HomeRow(env, s, i, songs, s.id == currentId) }
            }
        }
    }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun HomeRow(env: Env, song: Song, at: Int, list: List<Song>, current: Boolean) {
    val source = pressSource()
    val size = LocalSongSize.current
    val menu = { env.nav.menu = env.act.songMenu(song, list, at) }
    Row(
        Modifier.fillMaxWidth().height(size.row.dp).press(source, .985f)
            .combinedClickable(interactionSource = source, indication = LocalIndication.current, onClick = { env.act.play(list, at) }, onLongClick = menu, onLongClickLabel = "More"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Cover(song, 96, Modifier.size(size.cover.dp), 7.dp)
        Column(Modifier.weight(1f)) {
            Text(song.title, fontSize = size.title.sp, fontWeight = FontWeight.Medium, color = if (current) Dreepy.lit else Dreepy.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(song.artist, fontSize = size.sub.sp, color = Dreepy.text2, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        IconBtn(Ic.Dots, "More for ${song.title}", menu, color = Dreepy.text2)
    }
}

/** How dark Home's shadows are: faint on light, a little more where the ground is dark already. */
@Composable
private fun lift() = if (LocalPalette.current.light) .14f else .35f
