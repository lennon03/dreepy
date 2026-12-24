package app.dreepy.player.ui.sound

import app.dreepy.core.Marker
import app.dreepy.core.Settings
import app.dreepy.core.VolumeGroup
import app.dreepy.core.flatAtDb
import app.dreepy.core.fullAtDb
import kotlin.math.abs
import kotlin.math.sign

// "Full at" of a volume group (web/eq/fullAt.ts): the level at and below which its boost is full, stored as a marker or a level.

/** The level that is used now. */
fun fullLevelOf(g: VolumeGroup, s: Settings): Double = flatAtDb(s) - fullAtDb(g, s)

/** The marker the group is tied to; none when it is gone or no longer lies below flat. */
fun fullMarkOf(g: VolumeGroup, s: Settings): Marker? = s.markers.firstOrNull { it.id == g.fullAtMarker && it.db < flatAtDb(s) }

fun setFullMark(g: VolumeGroup, id: String, s: Settings): VolumeGroup {
    val tied = g.copy(fullAtMarker = id, fullAtLevelDb = null)
    // the distance stays as the fallback
    return tied.copy(fullAtDb = fullAtDb(tied, s))
}

fun setFullLevel(g: VolumeGroup, db: Double): VolumeGroup =
    g.copy(fullAtMarker = null, fullAtLevelDb = Math.round(db * 100) / 100.0)

/** How near a drag has to come to a marker to take it, in percent. */
private const val REACH = 2.0

data class MarkAt(val id: String, val at: Double)

/** The marker a move of the slider from `from` to `to` (percent) lands on. A drag takes the nearest one within reach; a key
 *  takes the first one it steps onto or over. */
fun snapMark(from: Double, to: Double, marks: List<MarkAt>, byKey: Boolean): String? {
    val way = sign(to - from)
    return if (byKey) marks.filter { (it.at - from) * way > 1e-6 && (to - it.at) * way > -1e-6 }.minByOrNull { it.at * way }?.id
    else marks.filter { abs(it.at - to) <= REACH }.minByOrNull { abs(it.at - to) }?.id
}
