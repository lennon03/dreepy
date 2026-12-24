package app.dreepy.player.ui.library

// The five densities of the lists (web/android/shell/zoom.ts). Pure.

val LEVELS = listOf("Large covers", "Covers and names", "List", "Text only", "Two columns")

fun columnsOf(level: Int) = when (level) {
    0, 4 -> 2
    1 -> 3
    else -> 1
}

/** A pinch so far, as a ratio of the fingers' distances: apart goes to the bigger layout. Null: not far enough yet. */
fun pinchStep(ratio: Float, level: Int): Int? {
    val to = when {
        ratio >= 1.18f -> level - 1
        ratio <= 0.89f -> level + 1
        else -> return null
    }
    return if (to in LEVELS.indices) to else null
}
