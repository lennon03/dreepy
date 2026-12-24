package app.dreepy.player.ui.common

import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.LayoutCoordinates

/** Which layer of the shell a list is in: 0 the library, 1 a page over it, 2 the search. */
val LocalSpotLayer = compositionLocalOf { 0 }

val LocalTiles = compositionLocalOf<Tiles?> { null }

/** One tile of the playing song: where its cover and texts are, for Now Playing to come out of and go back into. */
class Spot(val layer: Int) {
    var art: LayoutCoordinates? = null
    var title: LayoutCoordinates? = null
    var artist: LayoutCoordinates? = null
}

/** The playing song's tiles that are composed now. */
class Tiles {
    /** A node over the whole shell, inside whatever scales the library: positions are read against it, so as at rest. */
    var anchor: LayoutCoordinates? = null
    private val spots = mutableStateListOf<Spot>()
    /** The layer in front; -1: none shows a list (the settings). */
    var layer by mutableIntStateOf(0)
    /** The foot of the screen the tab bar covers, px. */
    var floor = 0f
    /** Is this tile's cover away, flying? Read in layer blocks. */
    var hidden: (Spot) -> Boolean = { false }

    fun add(spot: Spot) {
        spots.add(spot)
    }

    fun remove(spot: Spot) {
        spots.remove(spot)
    }

    fun find(): Spot? = spots.lastOrNull { it.layer == layer && it.art?.isAttached == true && visible(it.art!!) }

    fun placed(spot: Spot, art: LayoutCoordinates) {
        spot.art = art
    }

    /** Is half of its height in sight? */
    fun showsHalf(part: LayoutCoordinates): Boolean {
        val a = anchor
        if (a == null || !a.isAttached || !part.isAttached) return false
        return a.localBoundingBoxOf(part, clipBounds = true).height >= part.size.height * .5f
    }

    /** Where a part is, in the shell, whether or not it is clipped. */
    fun rect(part: LayoutCoordinates?): Rect? {
        val a = anchor
        if (a == null || part == null || !a.isAttached || !part.isAttached) return null
        return a.localBoundingBoxOf(part, clipBounds = false)
    }

    private fun visible(art: LayoutCoordinates): Boolean {
        val a = anchor
        if (a == null || !a.isAttached || !art.isAttached || art.size.height == 0) return false
        val clipped = a.localBoundingBoxOf(art, clipBounds = true)
        return clipped.height >= art.size.height * .5f && clipped.width >= art.size.width * .5f && clipped.center.y < a.size.height - floor
    }
}
