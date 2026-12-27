package com.stridelens.app

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.location.Location
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import org.json.JSONObject
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.math.*

data class NativeTrackPoint(
    val lat: Double,
    val lon: Double,
    val ele: Double,
    val time: Long,
    val accuracy: Float
)

class RunRecorderService : Service() {

    companion object {
        const val CHANNEL_ID = "stridelens_recording"
        const val NOTIF_ID = 4102

        const val ACTION_START = "com.stridelens.app.RECORDER_START"
        const val ACTION_PAUSE = "com.stridelens.app.RECORDER_PAUSE"
        const val ACTION_RESUME = "com.stridelens.app.RECORDER_RESUME"
        const val ACTION_STOP = "com.stridelens.app.RECORDER_STOP"

        @Volatile var status: String = "idle" // idle | recording | paused
        @Volatile var sport: String = "run"
        @Volatile var startTime: Long = 0L
        @Volatile var pausedAccumulatedMs: Long = 0L
        @Volatile var lastPauseAt: Long = 0L
        @Volatile var distanceMeters: Double = 0.0

        val points = CopyOnWriteArrayList<NativeTrackPoint>()
        var onPointListener: ((NativeTrackPoint) -> Unit)? = null
        var onStateListener: ((String) -> Unit)? = null

        private fun haversineMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
            val r = 6371000.0
            val dLat = Math.toRadians(lat2 - lat1)
            val dLon = Math.toRadians(lon2 - lon1)
            val a = sin(dLat / 2).pow(2) +
                cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLon / 2).pow(2)
            return 2 * r * asin(min(1.0, sqrt(a)))
        }
    }

    private lateinit var fusedClient: FusedLocationProviderClient
    private val mainHandler = Handler(Looper.getMainLooper())
    private var notifTicker: Runnable? = null
    private var largeIconBitmap: Bitmap? = null

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            if (status != "recording") return
            for (loc in result.locations) {
                handleLocation(loc)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        fusedClient = LocationServices.getFusedLocationProviderClient(this)
        largeIconBitmap = BitmapFactory.decodeResource(resources, R.mipmap.ic_launcher)
        ensureChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                sport = intent.getStringExtra("sport") ?: "run"
                startTime = System.currentTimeMillis()
                pausedAccumulatedMs = 0L
                lastPauseAt = 0L
                distanceMeters = 0.0
                points.clear()
                clearCheckpoint()
                status = "recording"
                promoteForeground()
                startLocationUpdates()
                startNotifTicker()
                onStateListener?.invoke("recording")
            }
            ACTION_PAUSE -> {
                if (status == "recording") {
                    status = "paused"
                    lastPauseAt = System.currentTimeMillis()
                    updateNotification()
                    onStateListener?.invoke("paused")
                }
            }
            ACTION_RESUME -> {
                if (status == "paused") {
                    if (lastPauseAt > 0L) {
                        pausedAccumulatedMs += (System.currentTimeMillis() - lastPauseAt)
                    }
                    lastPauseAt = 0L
                    status = "recording"
                    updateNotification()
                    onStateListener?.invoke("recording")
                }
            }
            ACTION_STOP -> {
                stopLocationUpdates()
                stopNotifTicker()
                status = "idle"
                clearCheckpoint()
                onStateListener?.invoke("idle")
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                } else {
                    @Suppress("DEPRECATION")
                    stopForeground(true)
                }
                stopSelf()
            }
        }
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        stopLocationUpdates()
        stopNotifTicker()
        super.onDestroy()
    }

    private fun handleLocation(loc: Location) {
        val acc = if (loc.hasAccuracy()) loc.accuracy else 99f
        val pt = NativeTrackPoint(
            lat = loc.latitude,
            lon = loc.longitude,
            ele = if (loc.hasAltitude()) loc.altitude else Double.NaN,
            time = if (loc.time > 0L) loc.time else System.currentTimeMillis(),
            accuracy = acc
        )

        if (acc <= 25f) {
            val prev = points.lastOrNull()
            if (prev == null) {
                points.add(pt)
                appendCheckpoint(pt)
            } else {
                val dist = haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon)
                val dt = max(0.1, (pt.time - prev.time) / 1000.0)
                if (dist >= 3.0 && !(dt <= 15.0 && dist / dt > 12.5)) {
                    points.add(pt)
                    distanceMeters += dist
                    appendCheckpoint(pt)
                }
            }
        }

        onPointListener?.invoke(pt)
    }

    @SuppressLint("MissingPermission")
    private fun startLocationUpdates() {
        val req = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1500L)
            .setMinUpdateIntervalMillis(1000L)
            .setMinUpdateDistanceMeters(2f)
            .build()
        try {
            fusedClient.requestLocationUpdates(req, locationCallback, Looper.getMainLooper())
        } catch (_: SecurityException) {
        }
    }

    private fun stopLocationUpdates() {
        try {
            fusedClient.removeLocationUpdates(locationCallback)
        } catch (_: Exception) {
        }
    }

    private fun promoteForeground() {
        val notif = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        } else {
            startForeground(NOTIF_ID, notif)
        }
    }

    private fun startNotifTicker() {
        stopNotifTicker()
        val r = object : Runnable {
            override fun run() {
                if (status == "recording" || status == "paused") {
                    updateNotification()
                    mainHandler.postDelayed(this, 1000L)
                }
            }
        }
        notifTicker = r
        mainHandler.postDelayed(r, 1000L)
    }

    private fun stopNotifTicker() {
        notifTicker?.let { mainHandler.removeCallbacks(it) }
        notifTicker = null
    }

    private fun updateNotification() {
        val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        mgr.notify(NOTIF_ID, buildNotification())
    }

    private fun buildNotification(): Notification {
        val now = System.currentTimeMillis()
        val currentPause = if (status == "paused" && lastPauseAt > 0L) max(0L, now - lastPauseAt) else 0L
        val movingSec = if (startTime > 0L) max(0L, (now - startTime - pausedAccumulatedMs - currentPause) / 1000L) else 0L
        val hh = movingSec / 3600L
        val mm = (movingSec % 3600L) / 60L
        val ss = movingSec % 60L
        val clock = if (hh > 0L) String.format("%d:%02d:%02d", hh, mm, ss) else String.format("%02d:%02d", mm, ss)
        val distKm = distanceMeters / 1000.0
        val distText = String.format("%.2f km", distKm)
        val paceText = if (distanceMeters > 30.0 && movingSec > 0L) {
            val secPerKm = (movingSec / distKm).roundToInt()
            String.format("%d:%02d /km", secPerKm / 60, secPerKm % 60)
        } else {
            "--:-- /km"
        }
        val sportLabel = when (sport) {
            "trail_run" -> "Trail Run"
            "walk" -> "Walk"
            "hike" -> "Hike"
            else -> "Run"
        }
        val title = if (status == "paused") "$sportLabel Paused" else "Live $sportLabel"
        val text = "$distText  •  $clock  •  $paceText"

        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPi = PendingIntent.getActivity(
            this, 0, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val toggleAction = if (status == "paused") ACTION_RESUME else ACTION_PAUSE
        val toggleLabel = if (status == "paused") "Resume" else "Pause"
        val toggleIntent = Intent(this, RunRecorderService::class.java).apply { action = toggleAction }
        val togglePi = PendingIntent.getService(
            this, 1, toggleIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val customView = RemoteViews(packageName, R.layout.notification_live_run).apply {
            setTextViewText(R.id.notif_distance, distText)
            setTextViewText(R.id.notif_time, clock)
            setTextViewText(R.id.notif_pace, paceText)
        }

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_stridelens)
            .setColor(0xFFFF5A1F.toInt())
            .setContentTitle(title)
            .setContentText(text)
            .setSubText(title)
            .setStyle(NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(customView)
            .setCustomBigContentView(customView)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setContentIntent(openPi)
            .addAction(0, toggleLabel, togglePi)
            .addAction(0, "Open Map", openPi)
        largeIconBitmap?.let { builder.setLargeIcon(it) }
        return builder.build()
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (mgr.getNotificationChannel(CHANNEL_ID) == null) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    "Live Run Tracking",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Shows elapsed time and distance while recording a run."
                }
                mgr.createNotificationChannel(ch)
            }
        }
    }

    private fun appendCheckpoint(pt: NativeTrackPoint) {
        try {
            val obj = JSONObject()
                .put("lat", pt.lat)
                .put("lon", pt.lon)
                .put("ele", if (pt.ele.isNaN()) JSONObject.NULL else pt.ele)
                .put("time", pt.time)
                .put("accuracy", pt.accuracy)
            File(filesDir, "active_run.jsonl").appendText(obj.toString() + "\n")
        } catch (_: Exception) {
        }
    }

    private fun clearCheckpoint() {
        try {
            File(filesDir, "active_run.jsonl").delete()
        } catch (_: Exception) {
        }
    }
}
