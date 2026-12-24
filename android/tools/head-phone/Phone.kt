// The phone's end of head tracking on a computer, for testing the computer's end against the app's real HeadLink and
// HeadServer (docs/next/SYNC_AND_HEAD.md). Not part of the app.
//   out: CODE <code>, PORT <port>, COMPUTER <address or ->, ERROR <text>
//   in:  Q <w> <x> <y> <z>   send this quaternion from now on (at first: 1 0 0 0)
//        SPIN <degrees/s>    turn about the world's up axis (positive: to the left); 0 stops where it is
//        PAUSE, RESUME       stop and start the readings, as a lost connection would
//        STOP (or end of input)
import app.dreepy.player.head.HeadServer
import app.dreepy.player.head.SENSOR_PERIOD_US
import java.net.InetAddress
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread
import kotlin.math.cos
import kotlin.math.sin

fun main(args: Array<String>) {
    val address = InetAddress.getByName(args.getOrElse(0) { "127.0.0.1" })
    var code = ""
    var computer = "-"
    val server = HeadServer(sensor = 0, onState = { s ->
        s.error?.let { println("ERROR $it") }
        if (s.code != code) println("CODE ${s.code}".also { code = s.code })
        val now = s.computer.ifEmpty { "-" }
        if (now != computer) println("COMPUTER $now".also { computer = now })
    })
    if (!server.start(address, args.getOrNull(1)?.toInt() ?: 0)) return
    println("PORT ${server.port}")

    val q = AtomicReference(floatArrayOf(1f, 0f, 0f, 0f))
    val spin = AtomicReference(0.0)
    val paused = AtomicReference(false)
    val running = AtomicReference(true)
    val sensor = thread {
        val start = System.nanoTime()
        var turned = 0.0
        while (running.get()) {
            turned += spin.get() * SENSOR_PERIOD_US / 1_000_000.0
            val half = Math.toRadians(turned) / 2
            val c = cos(half).toFloat()
            val s = sin(half).toFloat()
            val (w, x, y, z) = q.get()
            // the turn about the world's z, applied to the set orientation
            if (!paused.get()) {
                server.orientation((System.nanoTime() - start) / 1000, c * w - s * z, c * x - s * y, c * y + s * x, c * z + s * w)
            }
            Thread.sleep(SENSOR_PERIOD_US / 1000L)
        }
    }
    while (true) {
        val word = readlnOrNull()?.trim()?.split(" ") ?: break
        when (word[0]) {
            "Q" -> q.set(FloatArray(4) { word[it + 1].toFloat() })
            "SPIN" -> spin.set(word[1].toDouble())
            "PAUSE" -> paused.set(true)
            "RESUME" -> paused.set(false)
            "STOP" -> break
        }
    }
    running.set(false)
    sensor.join()
    server.stop()
}
