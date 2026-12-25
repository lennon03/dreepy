package app.dreepy.player.playback

import android.content.Context
import android.media.AudioDeviceInfo
import androidx.test.core.app.ApplicationProvider
import kotlin.random.Random
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Never on the speaker: the setting, the check in the audio path and the player's refusal. Fakes only. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class LibraryModeTest {
    private class Devices : OutputDevices {
        var list = listOf(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)
        lateinit var changed: () -> Unit
        lateinit var leaving: () -> Unit
        override fun types() = list
        override fun watch(changed: () -> Unit, leaving: () -> Unit) {
            this.changed = changed
            this.leaving = leaving
        }
        fun plug() { list = listOf(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP); changed() }
        fun unplug() { list = listOf(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER); leaving(); changed() }
    }

    private class Sink(override val canReachSpeaker: Boolean = true) : AudioSink {
        override val format = PcmFormat(1000, 2, 0)
        override val description = "Test"
        override val pure = false
        var route: Int? = AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
        var muted = false
        var written = 0
        var paused = false
        override fun routedType() = route
        override fun mute(on: Boolean) { muted = on }
        override fun write(pcm: ByteArray, bytes: Int): Boolean {
            // the rule under test: nothing audible reaches a route that is not private
            assertTrue(muted || !canReachSpeaker || route == null || PrivateOutputs.isPrivate(route!!) || !enforced)
            written += bytes
            return true
        }
        var enforced = true
        override fun start() {}
        override fun pause() { paused = true }
        override fun flush() {}
        override fun framesPlayed() = 0L
        override fun drain() {}
        override fun close() {}
    }

    private val devices = Devices()
    private val prefs = ApplicationProvider.getApplicationContext<Context>().getSharedPreferences("t", Context.MODE_PRIVATE)
    private val mode = LibraryMode(prefs, devices)
    private val piece = ByteArray(8 * 100)

    @Test
    fun theSettingIsOffAtFirstAndKept() {
        assertFalse(mode.state.value.enabled)
        mode.setEnabled(true)
        assertTrue(LibraryMode(prefs, Devices()).state.value.enabled)
        assertTrue(mode.state.value.blocked)
        devices.plug()
        assertFalse(mode.state.value.blocked)
    }

    @Test
    fun withTheModeOffTheSpeakerPlays() {
        val sink = Sink().apply { route = AudioDeviceInfo.TYPE_BUILTIN_SPEAKER; enforced = false }
        val g = mode.guard(sink)
        g.start()
        assertTrue(g.write(piece, piece.size))
        assertFalse(sink.muted)
    }

    @Test
    fun aRouteThatTurnsToTheSpeakerEndsTheSinkMuted() {
        devices.plug()
        mode.setEnabled(true)
        val sink = Sink()
        val g = mode.guard(sink)
        g.start()
        assertTrue(g.write(piece, piece.size))
        sink.route = AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
        assertFalse(g.write(piece, piece.size))
        assertTrue(sink.muted)
        assertTrue(sink.paused)
    }

    @Test
    fun headphonesLeavingCutsAtOnceWithoutAWrite() {
        devices.plug()
        mode.setEnabled(true)
        val sink = Sink()
        mode.guard(sink).start()
        devices.unplug()
        assertTrue(sink.muted)
        assertTrue(sink.paused)
    }

    @Test
    fun aRouteNotToldStaysSilentAndGivesUpAfterASecond() {
        devices.plug()
        mode.setEnabled(true)
        val sink = Sink().apply { route = null }
        val g = mode.guard(sink)
        g.start()
        assertTrue(sink.muted)
        var writes = 0
        while (g.write(piece, piece.size) && writes < 100) writes++
        assertEquals(10, writes)
        assertTrue(sink.muted)
    }

    @Test
    fun ourUsbDriverIsLeftAlone() {
        devices.plug()
        mode.setEnabled(true)
        val sink = Sink(canReachSpeaker = false).apply { route = null }
        val g = mode.guard(sink)
        g.start()
        assertTrue(g.write(piece, piece.size))
        assertFalse(sink.muted)
    }

    // ---------- the player ----------

    private val deck = FakeDeck()
    private val songs = listOf(song(1), song(2))
    private val core by lazy {
        PlayerCore(
            TestScope(UnconfinedTestDispatcher()), FakeLibrary(songs), FakeSound(), FakeRules(), deck, FakeAnalysis(), FakeFocus(), { 0L },
            Random(1), mode.state,
        )
    }

    @Test
    fun nothingStartsWithoutAPrivateOutputAndItSaysWhy() {
        mode.setEnabled(true)
        core.play(songs)
        deck.started()
        assertFalse(deck.last.second.autoplay)
        assertFalse(core.state.value.playing)
        assertEquals(LibraryMode.NOTICE, core.state.value.error)
        core.resume()
        core.toggle()
        core.next()
        assertFalse("play" in deck.calls)
        assertFalse(deck.last.second.autoplay)
        core.playTestSong()
        assertFalse(core.state.value.testing)
        devices.plug()
        assertEquals(null, core.state.value.error)
        core.resume()
        assertEquals("play", deck.calls.last())
    }

    @Test
    fun losingTheHeadphonesMidSongPauses() {
        devices.plug()
        mode.setEnabled(true)
        core.play(songs)
        deck.started()
        assertTrue(core.state.value.playing)
        devices.unplug()
        assertFalse(core.state.value.playing)
        assertEquals("pause", deck.calls.last())
        assertEquals(LibraryMode.NOTICE, core.state.value.error)
    }
}
