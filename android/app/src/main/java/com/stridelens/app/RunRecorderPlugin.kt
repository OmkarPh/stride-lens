package com.stridelens.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.IntentSender
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.android.gms.common.api.ResolvableApiException
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.LocationSettingsRequest
import com.google.android.gms.location.Priority

@CapacitorPlugin(
    name = "RunRecorder",
    permissions = [
        Permission(
            alias = "location",
            strings = [Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION]
        ),
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS]
        )
    ]
)
class RunRecorderPlugin : Plugin() {

    private var pendingLocationEnableCall: PluginCall? = null
    private var locationSettingsLauncher: ActivityResultLauncher<IntentSenderRequest>? = null

    override fun load() {
        locationSettingsLauncher = bridge.registerForActivityResult(
            ActivityResultContracts.StartIntentSenderForResult()
        ) { result ->
            val call = pendingLocationEnableCall
            pendingLocationEnableCall = null
            call?.resolve(JSObject().put("enabled", result.resultCode == Activity.RESULT_OK))
        }
        RunRecorderService.onPointListener = { pt ->
            val obj = JSObject()
                .put("lat", pt.lat)
                .put("lon", pt.lon)
                .put("ele", if (pt.ele.isNaN()) JSObject.NULL else pt.ele)
                .put("time", pt.time)
                .put("accuracy", pt.accuracy.toDouble())
            notifyListeners("onTrackPoint", obj)
        }
        RunRecorderService.onStateListener = { next ->
            notifyListeners("onStateChange", JSObject().put("status", next))
        }
    }

    private fun hasLocation(): Boolean {
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun hasNotifications(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    @PluginMethod
    override fun checkPermissions(call: PluginCall) {
        call.resolve(
            JSObject()
                .put("location", hasLocation())
                .put("notifications", hasNotifications())
        )
    }

    @PluginMethod
    override fun requestPermissions(call: PluginCall) {
        if (hasLocation() && hasNotifications()) {
            call.resolve(JSObject().put("location", true).put("notifications", true))
            return
        }
        val aliases = mutableListOf<String>()
        if (!hasLocation()) aliases.add("location")
        if (!hasNotifications() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            aliases.add("notifications")
        }
        requestPermissionForAliases(aliases.toTypedArray(), call, "permissionsCallback")
    }

    @PermissionCallback
    private fun permissionsCallback(call: PluginCall) {
        val locGranted = hasLocation() || getPermissionState("location") == PermissionState.GRANTED
        val notifGranted = hasNotifications() || getPermissionState("notifications") == PermissionState.GRANTED
        call.resolve(
            JSObject()
                .put("location", locGranted)
                .put("notifications", notifGranted)
        )
    }

    @PluginMethod
    fun ensureLocationEnabled(call: PluginCall) {
        val req = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1500L).build()
        val settingsReq = LocationSettingsRequest.Builder()
            .addLocationRequest(req)
            .setAlwaysShow(true)
            .build()

        LocationServices.getSettingsClient(context)
            .checkLocationSettings(settingsReq)
            .addOnSuccessListener {
                call.resolve(JSObject().put("enabled", true))
            }
            .addOnFailureListener { ex ->
                if (ex is ResolvableApiException && locationSettingsLauncher != null) {
                    try {
                        pendingLocationEnableCall = call
                        val isr = IntentSenderRequest.Builder(ex.resolution).build()
                        locationSettingsLauncher?.launch(isr)
                    } catch (_: IntentSender.SendIntentException) {
                        pendingLocationEnableCall = null
                        call.resolve(JSObject().put("enabled", false))
                    }
                } else {
                    try {
                        context.startActivity(
                            Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        )
                    } catch (_: Exception) {
                    }
                    call.resolve(JSObject().put("enabled", false))
                }
            }
    }

    @PluginMethod
    fun getCurrentPosition(call: PluginCall) {
        if (!hasLocation()) {
            call.reject("Location permission not granted")
            return
        }
        try {
            LocationServices.getFusedLocationProviderClient(context)
                .getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)
                .addOnSuccessListener { loc ->
                    if (loc == null) {
                        call.resolve(JSObject().put("found", false))
                    } else {
                        call.resolve(
                            JSObject()
                                .put("found", true)
                                .put("lat", loc.latitude)
                                .put("lon", loc.longitude)
                                .put("ele", if (loc.hasAltitude()) loc.altitude else Double.NaN)
                                .put("time", if (loc.time > 0L) loc.time else System.currentTimeMillis())
                                .put("accuracy", if (loc.hasAccuracy()) loc.accuracy.toDouble() else 99.0)
                        )
                    }
                }
                .addOnFailureListener {
                    call.resolve(JSObject().put("found", false))
                }
        } catch (e: SecurityException) {
            call.reject("Location permission denied", e)
        }
    }

    @PluginMethod
    fun start(call: PluginCall) {
        val sport = call.getString("sport") ?: "run"
        val intent = Intent(context, RunRecorderService::class.java).apply {
            action = RunRecorderService.ACTION_START
            putExtra("sport", sport)
        }
        ContextCompat.startForegroundService(context, intent)
        call.resolve(JSObject().put("started", true))
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        val intent = Intent(context, RunRecorderService::class.java).apply {
            action = RunRecorderService.ACTION_PAUSE
        }
        context.startService(intent)
        call.resolve()
    }

    @PluginMethod
    fun resume(call: PluginCall) {
        val intent = Intent(context, RunRecorderService::class.java).apply {
            action = RunRecorderService.ACTION_RESUME
        }
        context.startService(intent)
        call.resolve()
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        val snapshot = buildStatusPayload()
        val intent = Intent(context, RunRecorderService::class.java).apply {
            action = RunRecorderService.ACTION_STOP
        }
        context.startService(intent)
        call.resolve(snapshot)
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        call.resolve(buildStatusPayload())
    }

    private fun buildStatusPayload(): JSObject {
        val arr = JSArray()
        for (pt in RunRecorderService.points) {
            arr.put(
                JSObject()
                    .put("lat", pt.lat)
                    .put("lon", pt.lon)
                    .put("ele", if (pt.ele.isNaN()) JSObject.NULL else pt.ele)
                    .put("time", pt.time)
                    .put("accuracy", pt.accuracy.toDouble())
            )
        }
        return JSObject()
            .put("status", RunRecorderService.status)
            .put("sport", RunRecorderService.sport)
            .put("startTime", RunRecorderService.startTime)
            .put("pausedAccumulatedMs", RunRecorderService.pausedAccumulatedMs)
            .put("lastPauseAt", RunRecorderService.lastPauseAt)
            .put("points", arr)
    }
}
