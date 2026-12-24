package app.dreepy.player.head

import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.SocketTimeoutException

/** `computer`: the connected one's address, empty while none is. */
data class HeadState(val address: String = "", val code: String = "", val computer: String = "", val error: String? = null)

/**
 * [HeadLink] on a UDP socket bound to the Wi-Fi address. `orientation` is called from the sensor's thread; `onState` from
 * that one and the socket's.
 */
class HeadServer(
    private val sensor: Int,
    private val now: () -> Long = { System.nanoTime() / 1_000_000 },
    private val onState: (HeadState) -> Unit,
) {
    private val link = HeadLink()
    private var socket: DatagramSocket? = null
    private var shown = HeadState()

    /** False: it could not be opened, and the state says why. */
    fun start(address: InetAddress?, port: Int = HEAD_PORT): Boolean {
        if (address == null) {
            publish(HeadState(error = "No Wi-Fi. Connect this phone to the computer's network."))
            return false
        }
        val s = try {
            DatagramSocket(InetSocketAddress(address, port))
        } catch (e: IOException) {
            publish(HeadState(error = "Could not listen: ${e.message}"))
            return false
        }
        s.soTimeout = 500
        socket = s
        val at = address.hostAddress.orEmpty() + if (s.localPort == HEAD_PORT) "" else ":${s.localPort}"
        publish(HeadState(at, synchronized(link) { link.code }))
        Thread({ listen(s) }, "Dreepy:head").start()
        return true
    }

    /** The port it listens on; 0 while stopped. */
    val port: Int get() = socket?.localPort ?: 0

    private fun listen(s: DatagramSocket) {
        val buffer = ByteArray(64)
        while (!s.isClosed) {
            try {
                val got = DatagramPacket(buffer, buffer.size)
                try {
                    s.receive(got)
                    val from = got.socketAddress as InetSocketAddress
                    val reply = synchronized(link) { link.receive(from, got.data, got.length, now(), sensor) }
                    if (reply != null) s.send(DatagramPacket(reply, reply.size, from))
                } catch (_: SocketTimeoutException) {
                    synchronized(link) { link.expire(now()) }
                }
                refresh()
            } catch (_: IOException) {
                // closed, or the network went: the loop ends when the socket is closed
                if (!s.isClosed) Thread.sleep(200)
            }
        }
    }

    /** One reading of the sensor. */
    fun orientation(timeUs: Long, w: Float, x: Float, y: Float, z: Float) {
        val s = socket ?: return
        val (bytes, to) = synchronized(link) { link.orientation(timeUs, w, x, y, z, now()) to link.peer }
        if (bytes == null || to == null) return
        try {
            s.send(DatagramPacket(bytes, bytes.size, to))
        } catch (_: IOException) {
            // a lost reading; the next one is along in 10 ms
        }
    }

    private fun refresh() {
        if (socket == null) return
        val (code, computer) = synchronized(link) { link.code to (link.peer?.address?.hostAddress.orEmpty()) }
        publish(shown.copy(code = code, computer = computer))
    }

    @Synchronized
    private fun publish(state: HeadState) {
        if (state == shown) return
        shown = state
        onState(state)
    }

    /** Says goodbye and closes. Not from the main thread: it sends. */
    fun stop() {
        val s = socket ?: return
        socket = null
        try {
            synchronized(link) { link.bye() }?.let { (to, bytes) -> s.send(DatagramPacket(bytes, bytes.size, to)) }
        } catch (_: IOException) {
            // gone already
        }
        s.close()
    }
}
