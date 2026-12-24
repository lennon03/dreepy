package app.dreepy.player.ui.library

// The five densities of the lists (web/android/shell/zoom.ts). Pure.

val LEVELS = listOf("Large covers", "Covers and names", "List", "Text only", "Two columns")

fun columnsOf(level: Int) = when (level) {
    0, 4 -> 2
    1 -> 3
    else -> 1
}

/** One pinch step: fingers apart (ratio above 1) goes to the bigger layout. `p` is how far along, 0 to 1; `to` = `level`: none. */
data class Pinch(val to: Int, val p: Float)

fun pinchStep(ratio: Float, level: Int): Pinch {
    val to = if (ratio > 1f) level - 1 else level + 1
    if (to !in LEVELS.indices || ratio == 1f) return Pinch(level, 0f)
    return Pinch(to, (if (ratio > 1f) (ratio - 1f) / .5f else (1f - ratio) / .3f).coerceAtMost(1f))
}

/** Where the cover lies in a cell `width` dp wide (x, y, side), or null where the density has none (as `CellView` lays it). */
fun coverIn(level: Int, width: Float): Triple<Float, Float, Float>? = when (level) {
    0, 1 -> Triple(4f, 4f, width - 8f)
    2 -> Triple(8f, 8f, 48f)
    else -> null
}

/** Where the title starts in a cell, or null where the density shows no words. */
fun textIn(level: Int, width: Float): Pair<Float, Float>? = when (level) {
    0 -> null
    1 -> 4f to width
    2 -> 70f to 13f
    3 -> 8f to 5f
    else -> 8f to 6f
}
