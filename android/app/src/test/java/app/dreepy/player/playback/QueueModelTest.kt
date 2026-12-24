package app.dreepy.player.playback

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class QueueModelTest {
    private fun queue(n: Int = 5, at: Int = 0, seed: Int = 3) = QueueModel<Int>(Random(seed)).apply { set((1..n).toList(), at); select(at) }

    @Test
    fun inOrderThenTheEnd() {
        val q = queue(2)
        assertEquals(1, q.next(auto = true, skipping = false))
        q.select(1)
        assertNull(q.next(auto = false, skipping = false))
        q.repeat = Repeat.ALL
        assertEquals(0, q.next(auto = false, skipping = false))
    }

    @Test
    fun repeatOneRepeatsOnlyWhenTheSongEndedByItself() {
        val q = queue()
        q.repeat = Repeat.ONE
        assertEquals(0, q.next(auto = true, skipping = false))
        assertEquals(1, q.next(auto = false, skipping = false))
        assertEquals(1, q.next(auto = true, skipping = true))
    }

    @Test
    fun shuffleHearsEverySongOnceAndGoesBack() {
        val q = queue(6)
        q.shuffle = true
        val order = mutableListOf(0)
        while (true) {
            val i = q.next(auto = true, skipping = false) ?: break
            q.select(i)
            order.add(i)
        }
        assertEquals((0..5).toList(), order.sorted())
        assertEquals(order[order.size - 2], q.previous())
    }

    @Test
    fun editsKeepTheCurrentSong() {
        val q = queue(5, at = 2)
        q.playNext(listOf(10, 11))
        assertEquals(listOf(1, 2, 3, 10, 11, 4, 5), q.items)
        q.move(2, 6)
        assertEquals(3, q.current)
        q.remove(0)
        assertEquals(3, q.current)
        q.add(listOf(12))
        assertEquals(12, q.items.last())
    }

    @Test
    fun removingTheCurrentSongSaysSo() {
        val q = queue(3, at = 2)
        assertEquals(true, q.remove(2))
        assertEquals(1, q.index)
        assertEquals(false, q.remove(0))
        assertEquals(0, q.index)
    }
}
