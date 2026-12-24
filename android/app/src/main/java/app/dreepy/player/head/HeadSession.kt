package app.dreepy.player.head

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.HandlerThread
import app.dreepy.player.sync.wifiAddress
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlin.math.max
import kotlin.math.sqrt

/**
 * The motion sensor and the server together, while the head tracker screen is in front. Everything that touches the
 * network runs on its own thread.
 */
class HeadSession(context: Context) {
    private val sensors = context.getSystemService(SensorManager::class.java)
    private val flow = MutableStateFlow(HeadState())
    val state: StateFlow<HeadState> = flow
    private var thread: HandlerThread? = null
    private var stop: (() -> Unit)? = null

    fun start() {
        if (thread != null) return
        // the game rotation vector does not use the compass, which headphones and speakers disturb
        val sensor = sensors?.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
            ?: sensors?.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
        if (sensor == null) {
            flow.value = HeadState(error = "This phone has no motion sensor that can track a head.")
            return
        }
        val own = HandlerThread("Dreepy:motion").also { it.start() }
        thread = own
        val handler = Handler(own.looper)
        val server = HeadServer(if (sensor.type == Sensor.TYPE_GAME_ROTATION_VECTOR) 0 else 1) { flow.value = it }
        val listener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent) {
                val v = event.values
                val x = v[0]
                val y = v[1]
                val z = v[2]
                // old sensors leave w out: a unit quaternion has only one that fits
                val w = if (v.size > 3) v[3] else sqrt(max(0f, 1f - x * x - y * y - z * z))
                server.orientation(event.timestamp / 1000, w, x, y, z)
            }

            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
        }
        handler.post {
            if (server.start(wifiAddress())) sensors.registerListener(listener, sensor, SENSOR_PERIOD_US, handler)
        }
        stop = {
            handler.post {
                sensors.unregisterListener(listener)
                server.stop()
                own.quitSafely()
            }
        }
    }

    fun stop() {
        stop?.invoke()
        stop = null
        thread = null
        flow.value = HeadState()
    }
}
