package app.dreepy.player.head

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.nio.ByteBuffer

/** The computer's side of docs/next/SYNC_AND_HEAD.md, written from the table there. */
class HeadTest {
    private val computer = InetSocketAddress(InetAddress.getByAddress(byteArrayOf(10, 0, 0, 2)), 5000)
    private val other = InetSocketAddress(InetAddress.getByAddress(byteArrayOf(10, 0, 0, 3)), 5000)

    private fun datagram(type: Int, body: ByteArray, version: Int = 1) =
        ByteBuffer.allocate(8 + body.size).put("DRHT".toByteArray()).put(version.toByte()).put(type.toByte()).putShort(0).put(body).array()

    private fun hello(code: String) = datagram(1, code.toByteArray())
    private fun ints(vararg v: Int) = ByteBuffer.allocate(4 * v.size).also { b -> v.forEach(b::putInt) }.array()

    private fun HeadLink.got(from: InetSocketAddress, data: ByteArray, now: Long) = receive(from, data, data.size, now, 0)
    private fun type(reply: ByteArray) = reply[5].toInt()

    private fun wrong(code: String) = if (code == "000000") "000001" else "000000"

    @Test
    fun aRightCodeIsWelcomedAndGetsTheSensorsQuaternion() {
        val link = HeadLink()
        assertNull("nothing is sent to nobody", link.orientation(1, 1f, 0f, 0f, 0f, 0))
        val welcome = link.got(computer, hello(link.code), 0)!!
        assertEquals(16, welcome.size)
        assertEquals(2, type(welcome))
        val w = ByteBuffer.wrap(welcome, 8, 8)
        val session = w.int
        assertEquals(100, w.short.toInt())
        assertEquals(0, w.get().toInt())
        assertArrayEquals("the same again", welcome, link.got(computer, hello(link.code), 100))

        val first = ByteBuffer.wrap(link.orientation(123456, 0.5f, -0.5f, 0.5f, -0.5f, 200)!!)
        assertEquals(40, first.limit())
        assertEquals(0x44524854, first.int)
        assertEquals(1, first.get().toInt())
        assertEquals(6, first.get().toInt())
        first.short
        assertEquals(session, first.int)
        val sequence = first.int
        assertEquals(123456L, first.long)
        for (v in floatArrayOf(0.5f, -0.5f, 0.5f, -0.5f)) assertEquals(v, first.float, 0f)
        val next = ByteBuffer.wrap(link.orientation(133456, 1f, 0f, 0f, 0f, 210)!!)
        assertEquals(sequence + 1, next.getInt(12))

        val echo = link.got(computer, datagram(4, ints(session, 77)), 1000)!!
        assertEquals(16, echo.size)
        assertEquals(5, type(echo))
        assertEquals(77, ByteBuffer.wrap(echo).getInt(12))
    }

    @Test
    fun oneComputerAtATimeUntilItGoesQuiet() {
        val link = HeadLink()
        val session = ByteBuffer.wrap(link.got(computer, hello(link.code), 0)!!).getInt(8)
        val busy = link.got(other, hello(link.code), 100)!!
        assertEquals(9, busy.size)
        assertEquals(DENIED_BUSY, busy[8].toInt())
        assertNull("another session is ignored", link.got(computer, datagram(4, ints(session + 1, 1)), 200))
        assertNotNull(link.got(computer, datagram(4, ints(session, 1)), 4000))
        assertNotNull(link.orientation(1, 1f, 0f, 0f, 0f, 8999))
        assertNull("5 s without a keepalive", link.orientation(2, 1f, 0f, 0f, 0f, 9001))
        val again = link.got(other, hello(link.code), 9100)!!
        assertEquals(2, type(again))
        assertNotEquals(session, ByteBuffer.wrap(again).getInt(8))
    }

    @Test
    fun byeAndOddDatagrams() {
        val link = HeadLink()
        assertNull(link.got(computer, hello(link.code).also { it[0] = 'X'.code.toByte() }, 0))
        assertNull(link.got(computer, datagram(1, link.code.toByteArray(), version = 2), 0))
        assertNull(link.got(computer, datagram(1, "12345".toByteArray()), 0))
        val session = ByteBuffer.wrap(link.got(computer, hello(link.code), 0)!!).getInt(8)
        assertNull(link.got(computer, datagram(7, ints(session)), 10))
        assertNull(link.peer)
        assertNull(link.bye())
        link.got(computer, hello(link.code), 20)
        val (to, bytes) = link.bye()!!
        assertEquals(computer, to)
        assertEquals(12, bytes.size)
    }

    @Test
    fun fiveWrongCodesLockForAWhileAndChangeTheCode() {
        val link = HeadLink()
        val code = link.code
        repeat(4) { assertEquals(DENIED_CODE, link.got(computer, hello(wrong(code)), it.toLong())!![8].toInt()) }
        assertEquals(DENIED_LOCKED, link.got(computer, hello(wrong(code)), 10)!![8].toInt())
        assertNotEquals(code, link.code)
        assertEquals("even the right one waits", DENIED_LOCKED, link.got(computer, hello(link.code), 20_000)!![8].toInt())
        assertEquals(2, type(link.got(computer, hello(link.code), 30_011)!!))
    }

    @Test
    fun overARealSocket() {
        val states = java.util.concurrent.LinkedBlockingQueue<HeadState>()
        val server = HeadServer(0) { states.add(it) }
        val here = InetAddress.getByName("127.0.0.1")
        assertTrue(server.start(here, port = 0))
        val code = states.take().code
        DatagramSocket().use { socket ->
            socket.soTimeout = 3000
            val hello = hello(code)
            socket.send(DatagramPacket(hello, hello.size, here, server.port))
            val got = DatagramPacket(ByteArray(64), 64)
            socket.receive(got)
            assertEquals(16, got.length)
            // the sensor's thread sends; wait until the server has noted the computer
            server.orientation(5, 1f, 0f, 0f, 0f)
            socket.receive(got)
            assertEquals(40, got.length)
            server.stop()
            socket.receive(got)
            assertEquals("BYE", 12, got.length)
        }
    }

    @Test
    fun noWifiSaysSo() {
        var state = HeadState()
        val server = HeadServer(0) { state = it }
        assertTrue(!server.start(null))
        assertTrue(state.error!!.contains("Wi-Fi"))
    }
}
