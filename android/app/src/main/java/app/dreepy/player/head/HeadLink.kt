package app.dreepy.player.head

import java.net.InetSocketAddress
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom

// The head tracker's UDP protocol, the phone's end (docs/next/SYNC_AND_HEAD.md). No sockets and no clock in here.

const val HEAD_PORT = 47810

/** Microseconds between the sensor's readings: about 100 a second. */
const val SENSOR_PERIOD_US = 10_000

private const val MAGIC = 0x44524854 // "DRHT"
private const val VERSION: Byte = 1
private const val HEADER = 8

private const val HELLO: Byte = 1
private const val WELCOME: Byte = 2
private const val DENIED: Byte = 3
private const val KEEPALIVE: Byte = 4
private const val ECHO: Byte = 5
private const val ORIENTATION: Byte = 6
private const val BYE: Byte = 7

const val DENIED_CODE = 1
const val DENIED_LOCKED = 2
const val DENIED_BUSY = 3

private const val LOCK_MS = 30_000L
private const val ALIVE_MS = 5_000L
private const val MOST_WRONG = 5

private fun packet(type: Byte, body: Int): ByteBuffer =
    ByteBuffer.allocate(HEADER + body).putInt(MAGIC).put(VERSION).put(type).putShort(0)

/**
 * Who is connected and what each datagram is answered with. One computer at a time. `now` is milliseconds from any fixed
 * point. Not thread safe: the caller locks.
 */
class HeadLink(private val random: SecureRandom = SecureRandom()) {
    var code = newCode()
        private set
    /** Where the orientation goes; null while no computer is connected. */
    var peer: InetSocketAddress? = null
        private set
    private var session = 0
    private var sequence = 0
    private var lastAlive = 0L
    private var wrong = 0
    private var lockedUntil = 0L

    private fun newCode() = "%06d".format(random.nextInt(1_000_000))

    /** The reply to a datagram, or null when it gets none. `sensor`: 0 game rotation vector, 1 rotation vector. */
    fun receive(from: InetSocketAddress, data: ByteArray, length: Int, now: Long, sensor: Int): ByteArray? {
        expire(now)
        if (length < HEADER) return null
        val read = ByteBuffer.wrap(data, 0, length)
        if (read.int != MAGIC || read.get() != VERSION) return null
        val type = read.get()
        read.short
        return when {
            type == HELLO && length == HEADER + 6 -> hello(from, ByteArray(6).also(read::get), now, sensor)
            type == KEEPALIVE && length == HEADER + 8 -> {
                if (read.int != session || from.address != peer?.address) return null
                peer = from
                lastAlive = now
                packet(ECHO, 8).putInt(session).putInt(read.int).array()
            }
            type == BYE && length == HEADER + 4 -> {
                if (read.int == session && from.address == peer?.address) peer = null
                null
            }
            else -> null
        }
    }

    private fun hello(from: InetSocketAddress, given: ByteArray, now: Long, sensor: Int): ByteArray {
        if (now < lockedUntil) return denied(DENIED_LOCKED)
        if (!MessageDigest.isEqual(given, code.toByteArray(Charsets.US_ASCII))) {
            if (++wrong < MOST_WRONG) return denied(DENIED_CODE)
            wrong = 0
            lockedUntil = now + LOCK_MS
            code = newCode()
            return denied(DENIED_LOCKED)
        }
        wrong = 0
        val connected = peer
        if (connected != null && connected.address != from.address) return denied(DENIED_BUSY)
        if (connected == null) {
            session = random.nextInt()
            sequence = 0
        }
        peer = from
        lastAlive = now
        return packet(WELCOME, 8).putInt(session).putShort((1_000_000 / SENSOR_PERIOD_US).toShort()).put(sensor.toByte()).put(0).array()
    }

    private fun denied(reason: Int) = packet(DENIED, 1).put(reason.toByte()).array()

    /** The sensor's own quaternion, unchanged, for the connected computer; null without one. */
    fun orientation(timeUs: Long, w: Float, x: Float, y: Float, z: Float, now: Long): ByteArray? {
        expire(now)
        if (peer == null) return null
        return packet(ORIENTATION, 32).putInt(session).putInt(++sequence).putLong(timeUs)
            .putFloat(w).putFloat(x).putFloat(y).putFloat(z).array()
    }

    /** What tells the computer the phone is leaving; null without one. The computer is forgotten. */
    fun bye(): Pair<InetSocketAddress, ByteArray>? {
        val to = peer ?: return null
        peer = null
        return to to packet(BYE, 4).putInt(session).array()
    }

    /** A computer that has not been heard of for a while is gone. */
    fun expire(now: Long) {
        if (peer != null && now - lastAlive > ALIVE_MS) peer = null
    }
}
