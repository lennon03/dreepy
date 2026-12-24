package app.dreepy.player.playback

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.ServiceCompat
import app.dreepy.player.AppGraph
import app.dreepy.player.DreepyApp
import app.dreepy.player.MainActivity
import app.dreepy.player.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/**
 * Keeps "Measure all songs" going while the app is in the background: a notification with the count and Stop. It starts when a
 * run starts (the app is in front then) and goes when the run ends. The measuring itself is `PlayerCore`'s.
 */
class MeasureService : Service() {
    private val graph: AppGraph by lazy { (application as DreepyApp).graph }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private lateinit var awake: PowerManager.WakeLock
    private var watching: Job? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val channel = NotificationChannel(CHANNEL, "Measuring songs", NotificationManager.IMPORTANCE_LOW)
        channel.setShowBadge(false)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Dreepy:measure")
        awake.setReferenceCounted(false)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            graph.player.stopMeasuring()
            stop()
            return START_NOT_STICKY
        }
        // startForegroundService demands this, also when the run is over already
        try {
            // not ServiceCompat: it may drop types newer than itself
            val n = measureNotification(this, graph.player.measureStatus.value)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(ID, n, type()) else startForeground(ID, n)
        } catch (e: IllegalStateException) {
            Log.w("Dreepy", "measuring goes on without its service", e)
            stop()
            return START_NOT_STICKY
        } catch (e: SecurityException) {
            Log.w("Dreepy", "measuring goes on without its service", e)
            stop()
            return START_NOT_STICKY
        }
        if (!graph.player.measureStatus.value.running) stop() else watch()
        return START_NOT_STICKY
    }

    /** Android 15 ends a service of these types after some hours a day: the run stops, and Measure goes on from there. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        graph.player.stopMeasuring()
        stop()
    }

    override fun onDestroy() {
        scope.cancel()
        awake.release()
        super.onDestroy()
    }

    @SuppressLint("InlinedApi") // the constants are copied in; Android 10 to 14 take data sync
    private fun type() = when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM -> ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING
        else -> ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
    }

    @SuppressLint("WakelockTimeout") // released when the run ends or the service goes
    private fun watch() {
        awake.acquire()
        if (watching?.isActive == true) return
        watching = scope.launch {
            // not on every step of a song's share: notifications are rate limited
            graph.player.measureStatus.map { Triple(it.running, it.done, it.total) }.distinctUntilChanged().collect { (running, _, _) ->
                if (!running) stop()
                else post()
            }
        }
    }

    @SuppressLint("MissingPermission", "NotificationPermission") // without the permission it is not shown, and the run goes on
    private fun post() {
        getSystemService(NotificationManager::class.java).notify(ID, measureNotification(this, graph.player.measureStatus.value))
    }

    private fun stop() {
        watching?.cancel()
        watching = null
        awake.release()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    companion object {
        private const val CHANNEL = "measure"
        private const val ID = 2
        const val STOP = "stop"

        fun measureNotification(context: Context, m: MeasureStatus): Notification {
            val stop = PendingIntent.getService(
                context, 0, Intent(context, MeasureService::class.java).setAction(STOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            val open = PendingIntent.getActivity(
                context, 0, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE,
            )
            val builder = Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle("Measuring loudness…")
                .setContentText("${minOf(m.done + 1, m.total)} of ${m.total} songs")
                .setProgress(m.total, m.done, false)
                .setContentIntent(open)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .addAction(Notification.Action.Builder(Icon.createWithResource(context, android.R.drawable.ic_menu_close_clear_cancel), "Stop", stop).build())
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
            return builder.build()
        }
    }
}
