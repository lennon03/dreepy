package app.dreepy.player.playback

import kotlin.random.Random

/**
 * The queue and its order: shuffle, repeat and the history of positions (web/core/store.svelte.ts `Player`). Pure.
 * `heard` marks what was played since the queue was made (or since repeat started it over).
 */
class QueueModel<T>(private val random: Random = Random.Default) {
    var items: List<T> = emptyList()
        private set
    var index: Int = -1
        private set
    var shuffle = false
    var repeat = Repeat.OFF
    private var heard = mutableListOf<Boolean>()
    private var history = mutableListOf<Int>()

    val current: T? get() = items.getOrNull(index)

    /** The positions played since the queue was made (or since repeat started it over). */
    fun heardPositions(): Set<Int> = heard.indices.filterTo(HashSet()) { heard[it] }

    fun set(list: List<T>, at: Int) {
        items = list.toList()
        heard = MutableList(list.size) { false }
        history = mutableListOf()
        index = if (list.isEmpty()) -1 else at.coerceIn(0, list.size - 1)
    }

    /** Replaces the items by newer records of the same songs; the order and the marks stay. */
    fun refresh(change: (T) -> T) {
        items = items.map(change)
    }

    fun select(i: Int) {
        if (i !in items.indices) return
        index = i
        heard[i] = true
    }

    fun playNext(list: List<T>) = insert(index + 1, list)
    fun add(list: List<T>) = insert(items.size, list)

    private fun insert(at: Int, list: List<T>) {
        if (list.isEmpty()) return
        val pos = at.coerceIn(0, items.size)
        items = items.subList(0, pos) + list + items.subList(pos, items.size)
        heard.addAll(pos, List(list.size) { false })
        history = history.map { if (it >= pos) it + list.size else it }.toMutableList()
        if (index >= pos) index += list.size
        if (index < 0) index = 0
    }

    /** True when the song at the current position changed (it was removed): load the one now there. */
    fun remove(i: Int): Boolean {
        if (i !in items.indices) return false
        val wasCurrent = i == index
        items = items.filterIndexed { n, _ -> n != i }
        heard.removeAt(i)
        history = history.filter { it != i }.map { if (it > i) it - 1 else it }.toMutableList()
        if (items.isEmpty()) {
            index = -1
            return wasCurrent
        }
        if (i < index) index-- else if (wasCurrent) index = minOf(i, items.size - 1)
        return wasCurrent
    }

    fun move(from: Int, to: Int) {
        val n = items.size
        if (from !in 0 until n || to !in 0 until n || from == to) return
        fun remap(p: Int) = when {
            p == from -> to
            from < to && p > from && p <= to -> p - 1
            from > to && p >= to && p < from -> p + 1
            else -> p
        }
        items = items.toMutableList().also { it.add(to, it.removeAt(from)) }
        heard.add(to, heard.removeAt(from))
        history = history.map(::remap).toMutableList()
        if (index >= 0) index = remap(index)
    }

    fun clear() = set(emptyList(), 0)

    /**
     * The position to play next, or null at the end. `auto`: the song ended by itself (repeat one repeats it). `skipping`: it could
     * not be played, so it is not repeated.
     */
    fun next(auto: Boolean, skipping: Boolean): Int? {
        val n = items.size
        if (n == 0) return null
        if (auto && !skipping && repeat == Repeat.ONE) return index
        val target = if (shuffle) {
            var cand = items.indices.filter { !heard[it] && it != index }
            if (cand.isEmpty()) {
                if (repeat != Repeat.ALL && (auto || skipping)) return null
                heard = MutableList(n) { it == index }
                cand = items.indices.filter { it != index }
                if (cand.isEmpty()) return if (repeat == Repeat.ALL) index else null
            }
            cand[random.nextInt(cand.size)]
        } else if (index + 1 < n) index + 1
        else if (repeat == Repeat.ALL) 0
        else return null
        if (shuffle && target != index && index >= 0) history.add(index)
        return target
    }

    /** The position "previous" goes to; null: start the song over. */
    fun previous(): Int? {
        if (current == null) return null
        val target = when {
            shuffle && history.isNotEmpty() -> history.removeAt(history.lastIndex)
            index > 0 -> index - 1
            repeat == Repeat.ALL -> items.size - 1
            else -> return null
        }
        return if (target == index) null else target
    }
}
