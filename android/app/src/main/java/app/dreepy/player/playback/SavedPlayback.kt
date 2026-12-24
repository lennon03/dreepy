package app.dreepy.player.playback

/** The queue, song, position, shuffle, repeat and loop, kept over restarts (they come back paused). */
data class SavedPlayback(
    val ids: List<Long>,
    val index: Int,
    val timeSec: Double,
    val shuffle: Boolean,
    val repeat: Repeat,
    val loop: Loop?,
) {
    fun encode(): String = listOf(
        "1", ids.joinToString(","), index.toString(), (Math.round(timeSec * 10) / 10.0).toString(), if (shuffle) "1" else "0", repeat.name,
        loop?.let { "${it.startSec},${it.endSec}" } ?: "",
    ).joinToString("\n")

    companion object {
        fun decode(text: String?): SavedPlayback? {
            val p = text?.split("\n") ?: return null
            if (p.size < 7 || p[0] != "1") return null
            val ids = p[1].split(",").mapNotNull { it.toLongOrNull() }
            val loop = p[6].split(",").mapNotNull { it.toDoubleOrNull() }
                .takeIf { it.size == 2 && it[1] > it[0] }?.let { Loop(it[0], it[1]) }
            return SavedPlayback(
                ids, p[2].toIntOrNull() ?: return null, (p[3].toDoubleOrNull() ?: 0.0).coerceAtLeast(0.0), p[4] == "1",
                Repeat.entries.firstOrNull { it.name == p[5] } ?: Repeat.OFF, loop,
            )
        }
    }
}
