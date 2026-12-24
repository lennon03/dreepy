package app.dreepy.player.library

// Lyrics: LRC text (or plain text) into lines, and which line plays now (shared/lyrics.ts). Pure.

private val TIME = Regex("""^\s*\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?]""")
private val WORD_TIME = Regex("""<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>""")
private val TAG = Regex("""^\s*\[([a-z#]+):([^\]]*)]\s*$""", RegexOption.IGNORE_CASE) // [ar:...], [offset:...]
private val SPACE = Regex("""\s+""")
private val NEWLINE = Regex("\r\n|\r|\n")

/** Null when there is no text. With at least one time tag only the timed lines count; else every line, without a time. */
fun parseLyrics(text: String, source: String): Lyrics? {
    val timed = ArrayList<LyricLine>()
    val plain = ArrayList<LyricLine>()
    var offset = 0.0
    for (raw in text.removePrefix("\uFEFF").split(NEWLINE)) {
        var rest = raw
        val times = ArrayList<Double>()
        while (true) {
            val m = TIME.find(rest) ?: break
            val (min, sec, frac) = m.destructured
            var t = min.toInt() * 60.0 + sec.toInt()
            if (frac.isNotEmpty()) t += frac.toInt() / Math.pow(10.0, frac.length.toDouble())
            times.add(t)
            rest = rest.substring(m.range.last + 1)
        }
        if (times.isNotEmpty()) {
            val line = rest.replace(WORD_TIME, "").replace(SPACE, " ").trim()
            for (t in times) timed.add(LyricLine(t, line))
            continue
        }
        val tag = TAG.find(raw)
        if (tag != null) {
            if (tag.groupValues[1].lowercase() == "offset") offset = (leadingNumber(tag.groupValues[2]) ?: 0.0) / 1000
            continue
        }
        plain.add(LyricLine(null, raw.trim()))
    }
    if (timed.any { it.text.isNotEmpty() }) {
        // a positive offset shows the lines earlier
        val lines = timed.map { LyricLine(maxOf(0.0, it.timeSec!! - offset), it.text) }.sortedBy { it.timeSec }
        return Lyrics(lines, true, source)
    }
    val from = plain.indexOfFirst { it.text.isNotEmpty() }
    if (from < 0) return null
    return Lyrics(plain.subList(from, plain.indexOfLast { it.text.isNotEmpty() } + 1).toList(), false, source)
}

/** The line that is sung at `sec`: the last one that has started, -1 before the first. */
fun lineAt(lines: List<LyricLine>, sec: Double): Int {
    var lo = 0
    var hi = lines.size
    while (lo < hi) {
        val mid = (lo + hi) ushr 1
        if ((lines[mid].timeSec ?: Double.POSITIVE_INFINITY) <= sec) lo = mid + 1 else hi = mid
    }
    return lo - 1
}

/** The lyrics of one tag: plain or LRC `text`, or lines with their times in milliseconds. */
data class EmbeddedText(val text: String? = null, val synced: List<Pair<Long, String>> = emptyList())

/** What a file holds: the entry with times first. */
fun embeddedLyrics(tags: List<EmbeddedText>): Lyrics? {
    for (t in tags) {
        val lines = t.synced.map { LyricLine(it.first / 1000.0, it.second.trim()) }.sortedBy { it.timeSec }
        if (lines.any { it.text.isNotEmpty() }) return Lyrics(lines, true, "file")
    }
    var best: Lyrics? = null
    for (t in tags) {
        val l = t.text?.let { parseLyrics(it, "file") } ?: continue
        if (best == null || (l.synced && !best.synced)) best = l
    }
    return best
}
