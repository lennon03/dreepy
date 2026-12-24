package app.dreepy.player.usb

/** A rise this large drops what waits (a short gap), instead of playing the old boost on the louder DAC. */
const val DROP_DB = 6.0

/** While playing, what waits has turned over after this: a buffer holds under a second. */
private const val TURNOVER_MS = 1500L

/** "Follow DAC volume": `db` is the lowest level anything still waiting may have been boosted for. */
data class Heard(val db: Double, val at: Long)

data class Followed(val heard: Heard?, val drop: Boolean)

/** When the level taken moves from `before` to `now` (null: not followed), whether sound already on its way must be thrown away. */
fun heard(was: Heard?, before: Double?, now: Double?, playing: Boolean, at: Long): Followed {
    if (now == null) return Followed(null, false) // not followed: the level taken is the loudest, so no boost is too big
    if (before == null) return Followed(Heard(now, at), false)
    if (now == before) return Followed(was, false)
    val low = if (was == null || (playing && at - was.at > TURNOVER_MS)) before else minOf(was.db, before)
    val drop = now - low >= DROP_DB
    return Followed(Heard(if (drop) now else minOf(low, now), at), drop)
}
