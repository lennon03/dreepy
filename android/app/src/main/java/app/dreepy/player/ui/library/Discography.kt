package app.dreepy.player.ui.library

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.ui.common.Env
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.LocalDock
import app.dreepy.player.ui.common.Page
import app.dreepy.player.ui.common.TopBar
import app.dreepy.player.ui.theme.Dreepy
import app.dreepy.player.wishlist.Discography
import app.dreepy.player.wishlist.Release
import app.dreepy.player.wishlist.ReleaseTrack
import app.dreepy.player.wishlist.Wishlist
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

val LocalWishlist = staticCompositionLocalOf<Wishlist?> { null }

private val SHOW = listOf("All", "Missing", "Owned")
private val KINDS = listOf("album" to "Albums", "ep" to "EPs", "single" to "Singles", "compile" to "Compilations")

/** What an artist page holds of the discography: what was fetched and what is open. */
internal class Shown(
    val wishlist: Wishlist,
    val on: Boolean,
    val found: Discography?,
    val wished: Set<String>,
    val show: String,
    val open: Release?,
    val tracks: List<ReleaseTrack>?,
    val setShow: (String) -> Unit,
    val setOpen: (Release?) -> Unit,
    val again: () -> Unit,
)

@Composable
internal fun rememberDiscography(artist: String): Shown? {
    val wishlist = LocalWishlist.current ?: return null
    val on by wishlist.enabled.collectAsStateWithLifecycle()
    val wishes by wishlist.items.collectAsStateWithLifecycle()
    var tries by remember(artist) { mutableIntStateOf(0) }
    val found by produceState<Discography?>(null, artist, on, tries) {
        value = null
        if (on) value = wishlist.discography(artist)
    }
    var show by remember(artist) { mutableStateOf(SHOW[0]) }
    var open by remember(artist) { mutableStateOf<Release?>(null) }
    val tracks by produceState<List<ReleaseTrack>?>(null, open) {
        value = null
        open?.let { value = wishlist.tracks(it) ?: emptyList() }
    }
    return Shown(wishlist, on, found, wishes.mapTo(HashSet()) { it.key }, show, open, tracks, { show = it }, { open = it }, { tries++ })
}

/** Every release of the artist, what is in the library marked, the rest to wish for. */
internal fun LazyListScope.discography(env: Env, d: Shown) {
    item(key = "disco-head") {
        Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 16.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Discography", Modifier.weight(1f).semantics { heading() }, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            if (d.wished.isNotEmpty()) Chip("Wishlist (${d.wished.size})", false) { env.nav.go(Page.Wishlist) }
        }
    }
    if (!d.on) {
        item(key = "disco-on") {
            Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("See everything this artist has released, what you own, and wish for the rest. The artist's name is sent to Deezer.", fontSize = 13.sp, color = Dreepy.text2)
                Chip("Show full discography", true) { d.wishlist.setEnabled(true) }
            }
        }
        return
    }
    val found = d.found
    if (found !is Discography.Found) {
        item(key = "disco-state") {
            Row(Modifier.padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    when (found) {
                        null -> "Fetching the discography…"
                        Discography.NotFound -> "Deezer has no artist of this name."
                        else -> "Could not reach Deezer."
                    },
                    fontSize = 13.sp, color = Dreepy.text2,
                )
                if (found == Discography.Offline) Chip("Try again", false, d.again)
            }
        }
        return
    }
    val all = found.releases
    item(key = "disco-show") {
        Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("${all.count { it.owned }} of ${all.size} releases in your library", fontSize = 13.sp, color = Dreepy.text2)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { for (s in SHOW) Chip(s, s == d.show) { d.setShow(s) } }
        }
    }
    val listed = all.filter { d.show == SHOW[0] || it.owned == (d.show == "Owned") }
    val known = KINDS.map { it.first }
    for ((kind, name) in KINDS) {
        val of = listed.filter { it.kind == kind || (kind == "album" && it.kind !in known) }
        if (of.isEmpty()) continue
        item(key = "disco-$kind") { Text(name, Modifier.padding(start = 20.dp, top = 12.dp, bottom = 2.dp).semantics { heading() }, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
        for (r in of) {
            item(key = "release-${r.id}") { ReleaseRow(d, r) }
            if (d.open?.id == r.id) {
                val tracks = d.tracks
                if (tracks.isNullOrEmpty()) item(key = "release-${r.id}-wait") {
                    Text(if (tracks == null) "Fetching songs…" else "No songs listed.", Modifier.padding(start = 84.dp, top = 4.dp, bottom = 8.dp), fontSize = 13.sp, color = Dreepy.text2)
                }
                else items(tracks, key = { "track-${it.id}" }) { t -> TrackRow(d, r, t) }
            }
        }
    }
}

@Composable
private fun ReleaseRow(d: Shown, r: Release) {
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClickLabel = "Songs") { d.setOpen(if (d.open?.id == r.id) null else r) }
            .padding(start = 20.dp, end = 8.dp, top = 5.dp, bottom = 5.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        WishCover(d.wishlist, r.coverUrl, 52.dp)
        Column(Modifier.weight(1f)) {
            Text(r.title, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                listOfNotNull(r.year?.toString(), if (r.owned) "In your library" else "Not owned").joinToString(" · "),
                fontSize = 12.sp, color = if (r.owned) Dreepy.lit else Dreepy.text2,
            )
        }
        val key = "release:${r.id}"
        if (r.owned) Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) { Icon(Ic.Check, size = 18.dp, color = Dreepy.lit) }
        else WishButton(key in d.wished, r.title) { if (key in d.wished) d.wishlist.remove(key) else d.wishlist.add(r) }
    }
}

@Composable
private fun TrackRow(d: Shown, r: Release, t: ReleaseTrack) {
    Row(Modifier.fillMaxWidth().padding(start = 84.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("${t.number}. ${t.title}", Modifier.weight(1f), fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, color = if (t.owned) Dreepy.lit else Dreepy.text)
        val key = "track:${t.id}"
        if (t.owned) Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) { Icon(Ic.Check, size = 16.dp, color = Dreepy.lit) }
        else WishButton(key in d.wished, t.title) { if (key in d.wished) d.wishlist.remove(key) else d.wishlist.add(t, r) }
    }
}

@Composable
private fun WishButton(wished: Boolean, title: String, onClick: () -> Unit) {
    IconBtn(if (wished) Ic.StarFilled else Ic.Plus, if (wished) "Remove $title from the wishlist" else "Wish for $title", onClick, color = if (wished) Dreepy.lit else Dreepy.text2, iconSize = 18.dp)
}

@Composable
private fun Chip(label: String, on: Boolean, onClick: () -> Unit) {
    Text(
        label,
        Modifier.clip(RoundedCornerShape(16.dp)).background(Dreepy.ink.copy(alpha = if (on) .24f else .10f)).clickable(role = Role.Button, onClick = onClick).padding(horizontal = 14.dp, vertical = 8.dp),
        fontSize = 13.sp, fontWeight = FontWeight.Medium,
    )
}

@Composable
private fun WishCover(wishlist: Wishlist, url: String?, side: Dp) {
    val picture by produceState<androidx.compose.ui.graphics.ImageBitmap?>(null, url) {
        val file = url?.let { wishlist.cover(it) } ?: return@produceState
        value = withContext(Dispatchers.IO) { BitmapFactory.decodeFile(file.path)?.asImageBitmap() }
    }
    Box(Modifier.size(side).clip(RoundedCornerShape(8.dp)).background(Dreepy.ink.copy(alpha = .10f)), contentAlignment = Alignment.Center) {
        val got = picture
        if (got != null) Image(got, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        else Icon(Ic.Disc, size = side / 2, color = Dreepy.textOff)
    }
}

/** What has been wished for, with searches for where to buy it. */
@Composable
internal fun WishlistPage(env: Env) {
    val wishlist = LocalWishlist.current ?: return
    val wishes by wishlist.items.collectAsStateWithLifecycle()
    val links = LocalUriHandler.current
    fun open(url: String) {
        runCatching { links.openUri(url) }
    }
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        TopBar("Wishlist", { env.nav.back() })
        if (wishes.isEmpty()) Text("Nothing wished for yet. Open an artist and tap + in their discography.", Modifier.padding(24.dp), color = Dreepy.text2)
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalDock.current + 16.dp)) {
            items(wishes, key = { it.key }) { w ->
                Column(Modifier.padding(start = 20.dp, end = 8.dp, top = 6.dp, bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        WishCover(wishlist, w.coverUrl, 56.dp)
                        Column(Modifier.weight(1f)) {
                            Text(w.title, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(listOfNotNull(w.artist, w.album, if (w.owned) "Now in your library" else null).joinToString(" · "), fontSize = 12.sp, color = if (w.owned) Dreepy.lit else Dreepy.text2, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        IconBtn(Ic.X, "Remove ${w.title}", { wishlist.remove(w.key) }, color = Dreepy.text2, iconSize = 18.dp)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Chip("Search to buy", false) { open(wishlist.storeSearch(w)) }
                        Chip("Beatport", false) { open(wishlist.beatportSearch(w)) }
                        Chip("Melon", false) { open(wishlist.melonSearch(w)) }
                    }
                }
            }
        }
    }
}
