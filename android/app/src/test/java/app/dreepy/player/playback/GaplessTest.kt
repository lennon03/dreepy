package app.dreepy.player.playback

import app.dreepy.core.TrackLevel
import kotlin.random.Random
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Which song is made ready to follow without a gap, and what happens when it takes over. */
@OptIn(ExperimentalCoroutinesApi::class)
class GaplessTest {
    private val songs = listOf(song(1, gain = -3.0), song(2, gain = -9.0, peak = -2.0), song(3, gain = -1.0))
    private val library = FakeLibrary(songs)
    private val sound = FakeSound()
    private val deck = FakeDeck()
    private val analysis = FakeAnalysis()
    private var clock = 0L
    private val core by lazy {
        PlayerCore(TestScope(UnconfinedTestDispatcher()), library, sound, FakeRules(), deck, analysis, FakeFocus(), { clock }, Random(1))
    }

    private fun play(list: List<app.dreepy.player.library.Song> = songs, at: Int = 0) {
        library.songs.value = list
        core.play(list, at)
        deck.started()
    }

    @Test
    fun theFollowingSongIsReadyWithItsOwnLevelAndTheCurrentOneKeepsItsOwn() {
        play()
        val next = deck.next!!
        assertEquals(2L, next.spec.song!!.id)
        assertEquals(deck.last.first, next.forToken)
        assertEquals(TrackLevel(-9.0, null), next.context.track)
        assertEquals(-2.0, next.context.peakDb, 0.0)
        assertEquals(TrackLevel(-3.0, null), sound.given.track)
    }

    @Test
    fun goingOverMovesTheQueueAndTakesTheNewLevelWithoutALoad() {
        play()
        deck.at(99.0)
        val loads = deck.calls.count { it == "load" }
        deck.goOver()
        assertEquals(1, core.state.value.index)
        assertTrue(core.state.value.playing)
        assertEquals(TrackLevel(-9.0, null), sound.given.track)
        assertEquals(loads, deck.calls.count { it == "load" })
        assertEquals(0.0, core.position.value.timeSec, 0.0)
        // events now come under the new token, and the song after that is ready
        deck.at(4.0)
        assertEquals(4.0, core.position.value.timeSec, 0.0)
        assertEquals(listOf(1L, 2L), core.history.value.map { it.id })
        assertEquals(3L, deck.next!!.spec.song!!.id)
    }

    @Test
    fun nothingFollowsTheLastSongUnlessTheQueueRepeats() {
        play(at = 2)
        assertNull(deck.next)
        core.setRepeat(Repeat.ALL)
        assertEquals(1L, deck.next!!.spec.song!!.id)
        core.setRepeat(Repeat.ONE)
        assertEquals(3L, deck.next!!.spec.song!!.id)
        deck.goOver()
        assertEquals(2, core.state.value.index)
    }

    @Test
    fun aChangeOfTheQueueReplacesTheSongMadeReady() {
        play()
        core.playNext(listOf(song(9, gain = -4.0)))
        assertEquals(9L, deck.next!!.spec.song!!.id)
        core.removeAt(1)
        assertEquals(2L, deck.next!!.spec.song!!.id)
        core.move(2, 1)
        assertEquals(3L, deck.next!!.spec.song!!.id)
        assertTrue(deck.cancels >= 3)
    }

    @Test
    fun aLoopTheTestSongAndTheLabHaveNothingFollow() {
        play()
        core.setLoop(Loop(1.0, 2.0))
        assertNull(deck.next)
        core.setLoop(null)
        assertEquals(2L, deck.next!!.spec.song!!.id)
        sound.lab.value = Lab.DYNAMIC
        assertNull(deck.next)
        sound.lab.value = Lab.NONE
        assertEquals(2L, deck.next!!.spec.song!!.id)
        core.playTestSong()
        assertNull(deck.next)
    }

    @Test
    fun anUnmeasuredSongWaitsForItsGain() {
        analysis.result = { null }
        play(listOf(song(1), song(2, gain = null, peak = null)))
        assertNull(deck.next)
        library.songs.value = listOf(song(1), song(2, gain = -5.0))
        assertEquals(2L, deck.next!!.spec.song!!.id)
    }

    @Test
    fun anAtmosSongDoesNotFollowAPlainOne() {
        play(listOf(song(1), song(2, spatial = true, render = "stereo")))
        assertNull(deck.next)
    }

    @Test
    fun aDeckThatGoesOverToACancelledSongGetsTheRightOneLoaded() {
        library.songs.value = songs + song(9, gain = -4.0)
        core.play(songs)
        deck.started()
        val late = deck.next!!
        core.playNext(listOf(song(9, gain = -4.0)))
        deck.listener!!.advanced(late.token, 100.0)
        assertEquals(9L, deck.last.second.song!!.id)
        assertEquals("load", deck.calls.last())
    }

    @Test
    fun shuffleMakesReadyTheSongItThenGoesTo() {
        core.setShuffle(true)
        play()
        val picked = deck.next!!.spec.song!!.id
        deck.goOver()
        assertEquals(picked, core.state.value.current!!.id)
        assertEquals(2, core.state.value.heard.size)
        core.prev()
        assertEquals(1L, deck.last.second.song!!.id)
    }
}
