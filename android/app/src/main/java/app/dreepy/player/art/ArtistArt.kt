package app.dreepy.player.art

import android.content.Context
import java.io.File

/**
 * Wide artist photos ("banners") from an online source, kept on the phone. The UI asks only while the user's
 * "Fetch artist pictures" setting is on; `cached` never touches the network.
 */
interface ArtistArt {
    /** The picture already on the phone, or null. Cheap enough for composition. */
    fun cached(artist: String): File?
    /** Looks it up once (misses are remembered too) and returns the file; null: none, or offline. Main-safe. */
    suspend fun fetch(artist: String): File?
}

/** Not written yet: the feature work fills this in. */
class ArtistArtImpl(context: Context) : ArtistArt {
    override fun cached(artist: String): File? = null
    override suspend fun fetch(artist: String): File? = null
}
