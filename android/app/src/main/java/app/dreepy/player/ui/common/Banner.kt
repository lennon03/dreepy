package app.dreepy.player.ui.common

import android.graphics.BitmapFactory
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import app.dreepy.player.art.ArtistArt
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The artists' wide photos; null where there are none (tests, previews). */
val LocalArtistArt = staticCompositionLocalOf<ArtistArt?> { null }

private fun decode(file: File): ImageBitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    var sample = 1
    while (bounds.outWidth / (sample * 2) >= 1080) sample *= 2
    return BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })?.asImageBitmap()
}

/** An artist's banner: what is on the phone at once, else (`online`) looked up. Null while there is none. */
@Composable
fun rememberBanner(artist: String, online: Boolean): ImageBitmap? {
    val art = LocalArtistArt.current
    val image by produceState<ImageBitmap?>(null, artist, art, online) {
        if (art == null) return@produceState
        val file = art.cached(artist) ?: if (online) art.fetch(artist) else null
        value = file?.let { withContext(Dispatchers.IO) { decode(it) } }
    }
    return image
}
