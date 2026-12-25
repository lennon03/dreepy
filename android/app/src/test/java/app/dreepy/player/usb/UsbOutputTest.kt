package app.dreepy.player.usb

import kotlin.coroutines.CoroutineContext
import kotlinx.coroutines.CoroutineDispatcher
import android.app.Application
import android.content.Context
import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import app.dreepy.player.playback.PcmFormat
import app.dreepy.player.playback.Player
import java.lang.reflect.Proxy
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

internal class FakeMixer : MixerRoute {
    override var sdk = 34
    var list = listOf(MixerDevice(1, "Fiio K3", listOf(Formats.Format(44100, 16), Formats.Format(44100, 24))))
    var says = false
    var refuses: String? = null
    var closed = 0
    var last = FakeOutput()
    var onDac = true

    override fun devices() = list
    override fun open(device: MixerDevice, format: Formats.Format): MixerOpen {
        refuses?.let { return MixerOpen(null, it) }
        val out = FakeOutput().also { last = it }
        return MixerOpen(object : MixerStream {
            override val output = out
            override fun routed() = onDac
            override fun confirmed() = says
            override fun figures() = MixerFigures("bit-perfect", device.name, 0, format.rate, 2)
            override fun close() { closed++ }
        }, null)
    }
}

/** A DAC with a -127..0 dB control, its volume kept the way the real driver keeps it. */
internal class FakeDriver(context: Context, val events: DacDriver.Events) : DacDriver {
    private val levels = DacLevels(context)
    var plugged = listOf(Dac(7, "Fiio K3"))
    var allowed = true
    var asked = 0
    var rateConfirmed = true
    var control: DacVolume? = DacVolume(-127 * 256, 0, 256)
    var now = 0
    var opens = 0
    var last = FakeOutput()
    private var held: Dac? = null

    override fun problem(): String? = null
    override fun dacs() = plugged
    override fun permitted(dac: Dac) = allowed
    override fun ask(dac: Dac) { asked++ }
    override val isOpen get() = held != null
    override val name get() = held?.name.orEmpty()
    override fun holds(dac: Dac) = held?.id == dac.id
    override fun open(dac: Dac): String? {
        if (holds(dac)) return null
        opens++
        held = dac
        control?.let { now = levels.start(dac.name, it) }
        return null
    }
    override fun formats() = listOf(Formats.Format(44100, 16), Formats.Format(44100, 24), Formats.Format(96000, 24))
    override fun configure(rate: Int, bits: Int): String? = null
    override fun output(rate: Int, bits: Int) = FakeOutput().also { last = it }
    override fun volume() = control.takeIf { held != null }
    override fun level() = now
    override fun choose(q: Int) {
        now = q
        levels.chose(name, q)
    }
    override fun stats() = DriverStats(rateConfirmed, 5, 0, 0, 0, "")
    override fun close() { held = null }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class UsbOutputTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val mixer = FakeMixer()
    private lateinit var driver: FakeDriver
    /** Holds the DAC's volume writes back while `slow`, as a DAC that takes its time does. */
    private val waiting = ArrayDeque<Runnable>()
    private var slow = false
    private val writer = object : CoroutineDispatcher() {
        override fun dispatch(context: CoroutineContext, block: Runnable) {
            if (slow) waiting.add(block) else block.run()
        }
    }
    private lateinit var usb: UsbOutputImpl
    private val told = mutableListOf<String>()
    private val cd = PcmFormat(44100, 2, 16)

    @Before
    fun make() {
        context.getSharedPreferences("usb", 0).edit().clear().commit()
        context.getSharedPreferences("dac-volume", 0).edit().clear().commit()
        usb = fresh()
    }

    private fun fresh() = UsbOutputImpl(context, CoroutineScope(Dispatchers.Main.immediate), mixer, writer) { FakeDriver(context, it).also { d -> driver = d } }.also {
        val player = Proxy.newProxyInstance(Player::class.java.classLoader, arrayOf(Player::class.java)) { _, method, _ ->
            if (method.name == "pause" || method.name == "reopenOutput") told += method.name
            null
        } as Player
        it.attach(player)
        it.refresh()
    }

    @After
    fun close() {
        usb.setOn(false)
    }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    private fun on(route: RouteChoice = RouteChoice.AUTO) {
        usb.setOn(true)
        usb.setRoute(route)
        idle()
        told.clear()
    }

    private fun floats(vararg v: Float) = ByteBuffer.allocate(v.size * 4).order(ByteOrder.LITTLE_ENDIAN).also { it.asFloatBuffer().put(v) }.array()

    @Test
    fun offUntilSwitchedOn() {
        assertNull(usb.open(cd))
        assertNull(usb.ui.value.note)
        assertFalse(usb.level.value.active)
    }

    @Test
    fun switchingOnLeavesTheSongPaused() {
        usb.setOn(true)
        assertEquals(listOf("pause", "reopenOutput"), told)
    }

    @Test
    fun theMixerTakesTheSongAndOnlyAndroidMakesItBitPerfect() {
        on()
        val sink = usb.open(cd)!!.sink
        assertEquals("USB: Fiio K3, Android's bit-perfect mixer route", sink.description)
        assertTrue(usb.level.value.active)
        assertEquals(24, usb.ui.value.status!!.bits)
        assertFalse(usb.ui.value.status!!.bitPerfect)
        mixer.says = true
        usb.refresh()
        assertTrue(usb.ui.value.status!!.bitPerfect)
    }

    @Test
    fun theFilesIntegersReachTheOutput() {
        on()
        val sink = usb.open(cd)!!.sink
        sink.start()
        val pcm = floats(-1f, 32767 / 32768f, 1 / 32768f, -3 / 32768f)
        assertTrue(sink.write(pcm, pcm.size))
        sink.drain()
        val got = mixer.last.bytes()
        assertArrayEquals(longArrayOf(-32768 * 256, 32767 * 256, 256, -3 * 256), LongArray(4) { sample(got, it, 3) })
        assertEquals(2, sink.framesPlayed())
        sink.close()
        assertEquals(1, mixer.closed)
    }

    @Test
    fun monoGoesToBothSides() {
        on()
        val sink = usb.open(PcmFormat(44100, 1, 16))!!.sink
        sink.start()
        val pcm = floats(1 / 32768f, 2 / 32768f)
        sink.write(pcm, pcm.size)
        sink.drain()
        val got = mixer.last.bytes()
        assertArrayEquals(longArrayOf(256, 256, 512, 512), LongArray(4) { sample(got, it, 3) })
    }

    @Test
    fun moreThanTwoChannelsPlayTheNormalWay() {
        on()
        assertNull(usb.open(PcmFormat(44100, 6, 16)))
        assertEquals("A 6-channel file: the DAC gets stereo only", usb.ui.value.note)
    }

    @Test
    fun aChosenDacIsNeverReplaced() {
        on()
        usb.setDac("Other DAC")
        assertNull(usb.open(cd))
        assertEquals("Other DAC is not connected", usb.ui.value.note)
        assertEquals(0, driver.opens)
    }

    @Test
    fun aForcedMixerNeverTriesTheDriver() {
        on(RouteChoice.MIXER)
        mixer.refuses = "no"
        assertNull(usb.open(cd))
        assertEquals("no", usb.ui.value.note)
        assertEquals(0, driver.opens)
    }

    @Test
    fun theDriverStartsANewDacAtMinus20AndRemembersOnlyWhatTheUserChose() {
        on(RouteChoice.DRIVER)
        assertNotNull(usb.open(cd))
        assertEquals(-20.0, usb.ui.value.status!!.volume!!.db, 0.0)
        assertTrue(usb.volumeKey(-1))
        assertEquals("a fifteenth of the way", -24.0, usb.ui.value.status!!.volume!!.db, 0.0)
        usb.setOn(false)
        on(RouteChoice.DRIVER)
        usb.open(cd)
        assertEquals("never restored or raised by us", -24.0, usb.ui.value.status!!.volume!!.db, 0.0)
        usb.setDacVolume(6.0)
        assertEquals("never above 0 dB", 0.0, usb.ui.value.status!!.volume!!.db, 0.0)
    }

    @Test
    fun aSlowDacGetsOnlyWhereTheSliderEndedUp() {
        on(RouteChoice.DRIVER)
        usb.open(cd)
        val remote = usb.remoteVolume.value!!
        val before = driver.now
        slow = true
        for (i in 0..remote.max) remote.set(i)
        remote.set(remote.max - 2)
        assertEquals("the screen does not wait", remote.max - 2, remote.current())
        assertEquals(before, driver.now)
        assertEquals("one write on its way, not one for each move", 1, waiting.size)
        slow = false
        waiting.removeFirst().run()
        assertEquals(-8 * 256, driver.now)
    }

    @Test
    fun theVolumeKeysAreAndroidsWithoutTheDriver() {
        on()
        usb.open(cd)
        assertFalse(usb.volumeKey(1))
        assertNull(usb.remoteVolume.value)
    }

    @Test
    fun theMediaSessionsVolumeMovesTheDac() {
        on(RouteChoice.DRIVER)
        usb.open(cd)
        val remote = usb.remoteVolume.value!!
        assertEquals(16, remote.max)
        assertEquals(remote.max - 5, remote.current())
        remote.step(1)
        assertEquals(remote.max - 4, usb.remoteVolume.value!!.current())
        usb.setOn(false)
        assertNull(usb.remoteVolume.value)
    }

    @Test
    fun theLevelFollowsTheDacOnlyWhenAsked() {
        on(RouteChoice.DRIVER)
        usb.open(cd)
        assertNull(usb.level.value.dacDb)
        usb.setFollow(true)
        assertEquals(-20.0, usb.level.value.dacDb!!, 0.0)
        usb.setDacVolume(-30.0)
        assertEquals(-30.0, usb.level.value.dacDb!!, 0.0)
        usb.setFollow(false)
        assertNull(usb.level.value.dacDb)
    }

    @Test
    fun directOnlyWithTheDacsWordForTheRate() {
        on(RouteChoice.DRIVER)
        driver.rateConfirmed = false
        usb.open(cd)
        assertFalse(usb.ui.value.status!!.confirmed)
    }

    @Test
    fun automaticKeepsADacThatNeededTheDriverOnIt() {
        on()
        usb.open(PcmFormat(96000, 2, 24)) // not on the mixer
        assertNotNull(usb.ui.value.status!!.driver)
        usb.open(cd)!!
        assertNotNull(usb.ui.value.status!!.driver)
        usb.setRoute(RouteChoice.AUTO)
        idle()
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(2))
        usb.open(cd)!!
        assertNotNull(usb.ui.value.status!!.mixer)
    }

    @Test
    fun leavingTheDriverForNormalPlaybackHoldsTheSong() {
        on()
        usb.open(PcmFormat(96000, 2, 24))
        assertNull(usb.open(PcmFormat(48000, 2, 16)))
        assertTrue(usb.takeHold())
        assertFalse(usb.takeHold())
        idle()
        assertEquals(listOf("pause"), told)
        assertFalse(driver.isOpen)
    }

    @Test
    fun aDacThatLeavesPausesTheSong() {
        on(RouteChoice.DRIVER)
        val sink = usb.open(cd)!!.sink
        driver.plugged = emptyList()
        driver.events.detached(true)
        assertEquals("pause", told.first())
        assertTrue("reopenOutput" in told)
        assertFalse(usb.level.value.active)
        assertEquals("The DAC was unplugged", usb.ui.value.note)
        assertFalse(sink.write(floats(0f, 0f), 8))
    }

    @Test
    fun soundThatWouldLeaveTheDacStopsAndPauses() {
        on(RouteChoice.MIXER)
        val sink = usb.open(cd)!!.sink
        mixer.onDac = false
        sink.start()
        val pcm = ByteArray(44100 * 4) // half a second
        sink.write(pcm, pcm.size)
        until("lost") {
            idle()
            "pause" in told
        }
        assertEquals(0, mixer.last.bytes().size)
        assertEquals("The sound could no longer go to the DAC", usb.ui.value.note)
    }

    @Test
    fun aDacThatArrivesGetsTheSongPaused() {
        driverless()
        on(RouteChoice.DRIVER)
        assertNull(usb.open(cd))
        driver.plugged = listOf(Dac(7, "Fiio K3"))
        driver.events.attached()
        assertEquals(listOf("pause", "reopenOutput"), told)
    }

    private fun driverless() {
        mixer.list = emptyList()
        driver.plugged = emptyList()
        usb.refresh()
    }

    @Test
    fun withoutPermissionItSaysSoAndAsksOnlyOnSomethingTheUserDid() {
        driver.allowed = false
        on(RouteChoice.MIXER)
        assertEquals(0, driver.asked)
        usb.setRoute(RouteChoice.DRIVER)
        idle()
        assertEquals(1, driver.asked)
        assertNull(usb.open(cd))
        assertTrue(usb.ui.value.needsPermission)
        assertEquals(1, driver.asked)
    }

    @Test
    fun pureAndTheSettingsAreKept() {
        on()
        usb.setPure(true)
        usb.setDac("Fiio K3")
        usb.setFollow(true)
        val again = fresh()
        assertTrue(again.ui.value.on)
        assertTrue(again.ui.value.pure)
        assertTrue(again.ui.value.follow)
        assertEquals("Fiio K3", again.ui.value.device)
        assertTrue(again.open(cd)!!.sink.pure)
    }
}
