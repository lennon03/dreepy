package app.dreepy.player.playback

import app.dreepy.core.TrackLevel
import app.dreepy.player.library.Measurement
import kotlin.random.Random
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class PlayerCoreTest {
    private val songs = (1L..4L).map { song(it) }
    private val library = FakeLibrary(songs)
    private val sound = FakeSound()
    private val deck = FakeDeck()
    private val analysis = FakeAnalysis()
    private val focus = FakeFocus()
    private var clock = 0L
    private val core by lazy {
        PlayerCore(
            TestScope(UnconfinedTestDispatcher()), library, sound, FakeRules(), deck, analysis, focus, { clock }, Random(1),
        )
    }

    private fun play(list: List<app.dreepy.player.library.Song> = songs, at: Int = 0) {
        core.play(list, at)
        deck.started()
    }

    @Test
    fun theStateTellsWhatShuffleAlreadyPlayed() {
        core.setShuffle(true)
        play()
        assertEquals(setOf(0), core.state.value.heard)
        core.next()
        val next = core.state.value.index
        assertEquals(setOf(0, next), core.state.value.heard)
        core.playNext(listOf(song(9)))
        assertFalse(core.state.value.queue.indexOfFirst { it.id == 9L } in core.state.value.heard)
        assertEquals(2, core.state.value.heard.size)
    }

    @Test
    fun clearingTheHistoryEmptiesItAndTheCurrentSongReturnsWhenItLeaves() {
        play()
        deck.at(1.0)
        assertEquals(listOf(1L), core.history.value.map { it.id })
        core.clearHistory()
        deck.at(2.0)
        assertTrue(core.history.value.isEmpty())
        core.next()
        deck.started()
        deck.at(1.0)
        assertEquals(listOf(1L, 2L), core.history.value.map { it.id })
    }

    @Test
    fun playLoadsWithTheSongsGainAndPeak() {
        play(at = 1)
        assertEquals(2L, deck.last.second.song!!.id)
        assertTrue(deck.last.second.autoplay)
        assertTrue(core.state.value.playing)
        assertEquals(TrackLevel(-3.0, null), sound.given.track)
        assertEquals(-1.0, sound.given.peakDb, 0.0)
    }

    @Test
    fun aGainNeverChangesWhileTheSongPlays() {
        play()
        val before = sound.given
        library.songs.value = songs.map { it.copy(trackGainDb = -12.0, peakDb = -6.0) }
        sound.convolution.value = false
        assertEquals(before, sound.given)
        assertEquals(-12.0, core.state.value.current!!.trackGainDb!!, 0.0)
        core.next()
        assertEquals(TrackLevel(-12.0, null), sound.given.track) // the new play takes it
    }

    @Test
    fun aSongWithoutAGainIsMeasuredBeforeItLoads() {
        val list = listOf(song(9, gain = null, peak = null))
        library.songs.value = list
        analysis.gate = CompletableDeferred()
        core.play(list)
        assertEquals(0f, core.state.value.measuring)
        assertTrue(deck.loads.isEmpty())
        analysis.gate!!.complete(Unit)
        assertEquals(TrackLevel(-5.0, -13.0), sound.given.track)
        assertEquals(-0.5, sound.given.peakDb, 0.0)
        assertEquals(9L, library.measured.single().first)
        assertNull(core.state.value.measuring)
    }

    @Test
    fun aFailedMeasureLeavesTheGainToTheFixedRule() {
        analysis.result = { null }
        library.songs.value = listOf(song(9, gain = null, peak = null))
        core.play(library.songs.value)
        assertEquals(TrackLevel(null, null), sound.given.track) // computeLevel then applies the -8 dB
        assertEquals(1, deck.loads.size)
    }

    @Test
    fun anAtmosSongPlaysAtOnceWithItsProvisionalGain() {
        val list = listOf(song(7, gain = -4.0, peak = -2.0, spatial = true, render = "stereo"))
        library.songs.value = list
        analysis.gate = CompletableDeferred()
        core.play(list)
        deck.started()
        assertEquals("binaural-dreepy", deck.last.second.render)
        assertTrue(deck.last.second.binaural)
        assertEquals(TrackLevel(-10.0, null), sound.given.track)
        assertEquals(0.0, sound.given.peakDb, 0.0) // the peak was measured in another render
        assertTrue(core.state.value.binaural)
    }

    @Test
    fun switchingTheRenderReloadsAtThePlaceWithThatRendersGain() {
        val list = listOf(song(7, gain = -4.0, spatial = true, render = "binaural-dreepy"))
        library.songs.value = list
        play(list)
        deck.at(30.0)
        sound.spatialMode.value = "stereo"
        assertEquals("stereo", deck.last.second.render)
        assertEquals(30.0, deck.last.second.startSec, 0.0)
        assertTrue(deck.last.second.autoplay)
        assertEquals(TrackLevel(-10.0, null), sound.given.track)
    }

    @Test
    fun theLastSongStopsAtTheStartAndRepeatAllGoesOn() {
        play(at = 3)
        deck.end()
        assertFalse(core.state.value.playing)
        assertEquals(1, deck.loads.size)
        core.setRepeat(Repeat.ALL)
        deck.end()
        assertEquals(1L, deck.last.second.song!!.id)
    }

    @Test
    fun repeatOneSeeksBackWithoutLoadingAgain() {
        play()
        core.setRepeat(Repeat.ONE)
        deck.end()
        assertEquals(1, deck.loads.size)
        assertEquals(listOf("seek 0.0", "play"), deck.calls.takeLast(2))
    }

    @Test
    fun aBrokenSongIsSkippedAndAllBrokenStops() {
        core.play(songs)
        repeat(4) { deck.listener!!.failed(deck.last.first, IllegalStateException("bad")) }
        assertEquals(4, deck.loads.size)
        assertEquals("Play failed: bad", core.state.value.error)
        assertFalse(core.state.value.playing)
    }

    @Test
    fun aFileThatMayNotBeReadStaysPut() {
        core.play(songs)
        deck.listener!!.failed(deck.last.first, SecurityException("no access"))
        assertEquals(1, deck.loads.size)
        assertEquals(0, core.state.value.index)
    }

    @Test
    fun eventsOfAnOlderLoadAreIgnored() {
        play()
        val old = deck.last.first
        core.next()
        deck.listener!!.ended(old)
        deck.listener!!.position(old, 50.0)
        assertEquals(2, deck.loads.size)
        assertEquals(0.0, core.position.value.timeSec, 0.0)
    }

    @Test
    fun prevStartsOverAfterThreeSeconds() {
        play(at = 2)
        deck.at(10.0)
        core.prev()
        assertEquals("seek 0.0", deck.calls.last())
        core.prev()
        assertEquals(2L, deck.last.second.song!!.id)
    }

    @Test
    fun restoreComesBackPausedAndNothingLoads() {
        core.restore(SavedPlayback(listOf(1, 2, 99, 3), 3, 42.0, false, Repeat.ALL, null))
        assertEquals(3L, core.state.value.current!!.id)
        assertEquals(3, core.state.value.queue.size)
        assertEquals(42.0, core.position.value.timeSec, 0.0)
        assertTrue(deck.loads.isEmpty())
        assertFalse(core.state.value.playing)
        core.toggle()
        assertEquals(42.0, deck.last.second.startSec, 0.0)
    }

    @Test
    fun restoreWaitsForTheLibrary() {
        library.songs.value = emptyList()
        core.restore(SavedPlayback(listOf(1, 2), 1, 5.0, true, Repeat.OFF, Loop(1.0, 2.0)))
        assertNull(core.snapshot()) // nothing is saved over what was not restored yet
        library.songs.value = songs
        assertEquals(2L, core.state.value.current!!.id)
        assertTrue(core.state.value.shuffle)
        assertEquals(Loop(1.0, 2.0), core.state.value.loop)
        assertTrue(deck.loads.isEmpty())
    }

    @Test
    fun aNewOutputLoadsAgainAndWaits() {
        play()
        deck.at(20.0)
        core.reopenOutput()
        assertEquals(20.0, deck.last.second.startSec, 0.0)
        assertFalse(deck.last.second.autoplay)
        assertFalse(core.state.value.playing)
    }

    @Test
    fun aHeldSinkDoesNotPlay() {
        core.play(songs)
        deck.started(held = true)
        assertFalse(core.state.value.playing)
        core.toggle()
        assertEquals("play", deck.calls.last())
    }

    @Test
    fun noFocusNoPlay() {
        focus.granted = false
        core.play(songs)
        assertFalse(deck.last.second.autoplay)
    }

    @Test
    fun focusComesBackOnlyAfterATransientLoss() {
        play()
        core.focusLost(transient = true)
        assertFalse(core.state.value.playing)
        core.focusGained()
        assertEquals("play", deck.calls.last())
        core.focusLost(transient = false)
        core.focusGained()
        assertEquals("pause", deck.calls.last())
    }

    @Test
    fun theTestSongStandsInAndGivesTheSongBackPaused() {
        play()
        deck.at(12.0)
        core.playTestSong()
        assertNull(deck.last.second.song)
        assertEquals(TrackLevel(0.0, null), sound.given.track)
        assertNull(core.snapshot())
        core.stopTestSong()
        assertEquals(TrackLevel(-3.0, null), sound.given.track)
        assertFalse(core.state.value.playing)
        core.resume()
        assertEquals(12.0, deck.last.second.startSec, 0.0)
    }

    @Test
    fun songsAheadAreMeasuredAndAGainThatIsThereStays() {
        val list = listOf(song(1), song(2, gain = null, peak = null), song(3, peak = null))
        library.songs.value = list
        play(list)
        assertEquals(listOf(2L to null, 3L to null), analysis.measured.map { it.first to it.second })
        val third = library.measured.first { it.first == 3L }.second
        assertEquals(Measurement(peakDb = -0.5), third) // only the peak; its gain is the tag's
    }

    @Test
    fun measureAllTakesTheSongsWithoutAGainAndNamesTheFailures() {
        library.songs.value = listOf(
            song(1), song(2, gain = null, peak = null), song(3, gain = null, peak = null),
            song(4, spatial = true, render = "stereo"),
        )
        assertEquals(3, core.measureStatus.value.missing)
        analysis.result = { if (it.id == 3L) null else Measurement(trackGainDb = -5.0) }
        core.measureAll()
        val s = core.measureStatus.value
        assertFalse(s.running)
        assertEquals(3 to 3, s.done to s.total)
        assertEquals(listOf("Music/3.flac: Could not be decoded"), s.failed)
        assertEquals(listOf(2L, 4L), library.measured.map { it.first })
        assertTrue(4L to "binaural-dreepy" in analysis.measured)
    }

    @Test
    fun measuringStops() {
        library.songs.value = (1L..5L).map { song(it, gain = null, peak = null) }
        analysis.gate = CompletableDeferred()
        core.measureAll()
        assertTrue(core.measureStatus.value.running)
        core.stopMeasuring()
        analysis.gate!!.complete(Unit)
        assertFalse(core.measureStatus.value.running)
        assertEquals(0, core.measureStatus.value.done)
        assertTrue(library.measured.isEmpty())
    }

    @Test
    fun aPlayCountsOnceAfterHalfTheSong() {
        val list = listOf(song(1, dur = 20.0))
        library.songs.value = list
        play(list)
        for (s in 0..15) {
            clock = s * 1000L
            deck.at(s.toDouble())
        }
        assertEquals(listOf(1L), library.plays)
    }

    @Test
    fun removingTheCurrentSongLoadsTheNextInTheSameState() {
        play(at = 1)
        core.removeAt(1)
        assertEquals(3L, deck.last.second.song!!.id)
        assertTrue(deck.last.second.autoplay)
        core.clear()
        assertNull(core.state.value.current)
    }
}
