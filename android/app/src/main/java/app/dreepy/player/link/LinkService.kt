package app.dreepy.player.link

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.ServiceCompat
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

/** Keeps the link with a paired computer while the app is in the background, with a notification that can turn it off. */
class LinkService : Service() {
    private val link by lazy { (application as DreepyApp).graph.link }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var watching: Job? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val channel = NotificationChannel(CHANNEL, "Computer link", NotificationManager.IMPORTANCE_LOW)
        channel.setShowBadge(false)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == OFF) {
            link.setEnabled(false)
            return START_NOT_STICKY
        }
        try {
            val n = notification(text(link.state.value))
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
            else startForeground(ID, n)
        } catch (e: IllegalStateException) {
            Log.w("Dreepy", "no link service", e)
            stopSelf()
            return START_NOT_STICKY
        } catch (e: SecurityException) {
            Log.w("Dreepy", "no link service", e)
            stopSelf()
            return START_NOT_STICKY
        }
        // a system restart starts it with no screen: listen again
        if (intent == null) link.resume()
        if (watching?.isActive != true) watching = scope.launch {
            link.state.map(::text).distinctUntilChanged().collect { post(it) }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        scope.cancel()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    private fun text(s: LinkState): String {
        val here = s.computers.firstOrNull { it.connected }
        return when {
            here != null -> "Connected to ${here.name}"
            s.pairing -> "Waiting to pair"
            else -> "Waiting for ${s.computers.firstOrNull()?.name ?: "a computer"}"
        }
    }

    @SuppressLint("MissingPermission", "NotificationPermission") // without the permission it is not shown
    private fun post(text: String) = getSystemService(NotificationManager::class.java).notify(ID, notification(text))

    private fun notification(text: String): Notification {
        val off = PendingIntent.getService(
            this, 0, Intent(this, LinkService::class.java).setAction(OFF),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE,
        )
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Dreepy")
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(Notification.Action.Builder(null, "Turn off", off).build())
            .build()
    }

    private companion object {
        const val CHANNEL = "link"
        const val ID = 3
        const val OFF = "off"
    }
}
