package com.stridelens.app

import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResultLauncher
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.contracts.ExerciseRouteRequestContract
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseRoute
import androidx.health.connect.client.records.ExerciseRouteResult
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeightRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.temporal.ChronoUnit

@CapacitorPlugin(name = "HealthConnect")
class HealthConnectPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val readRoutePermission = "android.permission.health.READ_EXERCISE_ROUTE"

    private val requiredPermissions = setOf(
        HealthPermission.getReadPermission(ExerciseSessionRecord::class),
        readRoutePermission,
        HealthPermission.getReadPermission(HeartRateRecord::class),
        HealthPermission.getReadPermission(DistanceRecord::class)
    )

    private val optionalBodyPermissions = setOf(
        HealthPermission.getReadPermission(HeightRecord::class),
        HealthPermission.getReadPermission(WeightRecord::class)
    )

    private var permissionLauncher: ActivityResultLauncher<Set<String>>? = null
    private var routeConsentLauncher: ActivityResultLauncher<String>? = null
    private var pendingPermCall: PluginCall? = null
    private var pendingRouteCall: PluginCall? = null

    override fun load() {
        super.load()
        permissionLauncher = bridge.registerForActivityResult(
            PermissionController.createRequestPermissionResultContract()
        ) { granted ->
            val call = pendingPermCall
            pendingPermCall = null
            if (call != null) {
                val missing = JSArray()
                for (p in requiredPermissions) {
                    if (!granted.contains(p)) missing.put(p)
                }
                val res = JSObject()
                res.put("granted", granted.containsAll(requiredPermissions))
                res.put("hasExercise", granted.contains(HealthPermission.getReadPermission(ExerciseSessionRecord::class)))
                res.put("hasRoute", granted.contains(readRoutePermission))
                res.put("missing", missing)
                call.resolve(res)
            }
        }

        routeConsentLauncher = bridge.registerForActivityResult(
            ExerciseRouteRequestContract()
        ) { route ->
            val call = pendingRouteCall
            pendingRouteCall = null
            if (call != null) {
                val res = JSObject()
                if (route != null) {
                    res.put("granted", true)
                    res.put("locations", serializeRoute(route))
                } else {
                    res.put("granted", false)
                    res.put("locations", JSArray())
                }
                call.resolve(res)
            }
        }
    }

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun checkAvailability(call: PluginCall) {
        val status = HealthConnectClient.getSdkStatus(context)
        val statusLabel = when (status) {
            HealthConnectClient.SDK_AVAILABLE -> "available"
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "provider_update_required"
            else -> "unavailable"
        }
        val res = JSObject()
        res.put("status", statusLabel)
        res.put("sdkStatus", status)
        call.resolve(res)
    }

    @PluginMethod
    fun openHealthConnectSettings(call: PluginCall) {
        try {
            val intent = Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
            activity.startActivity(intent)
            call.resolve()
        } catch (e: Exception) {
            val market = Intent(Intent.ACTION_VIEW).apply {
                data = Uri.parse("market://details?id=com.google.android.apps.healthdata")
            }
            activity.startActivity(market)
            call.resolve()
        }
    }

    @PluginMethod
    fun requestHealthPermissions(call: PluginCall) {
        if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
            call.reject("Health Connect is not available on this device.")
            return
        }
        val client = HealthConnectClient.getOrCreate(context)
        scope.launch {
            try {
                val allPermissions = requiredPermissions + optionalBodyPermissions
                val alreadyGranted = client.permissionController.getGrantedPermissions()
                if (alreadyGranted.containsAll(allPermissions)) {
                    val res = JSObject()
                    res.put("granted", true)
                    res.put("hasExercise", true)
                    res.put("hasRoute", true)
                    res.put("missing", JSArray())
                    call.resolve(res)
                    return@launch
                }
                activity.runOnUiThread {
                    pendingPermCall = call
                    permissionLauncher?.launch(allPermissions)
                }
            } catch (e: Exception) {
                call.reject("Failed to request Health Connect permissions: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun readUserProfile(call: PluginCall) {
        if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
            call.resolve(JSObject())
            return
        }
        val client = HealthConnectClient.getOrCreate(context)
        scope.launch {
            try {
                val granted = client.permissionController.getGrantedPermissions()
                val out = JSObject()
                val now = Instant.now()

                if (granted.contains(HealthPermission.getReadPermission(HeightRecord::class))) {
                    try {
                        val resp = client.readRecords(
                            ReadRecordsRequest(
                                HeightRecord::class,
                                timeRangeFilter = TimeRangeFilter.before(now),
                                ascendingOrder = false,
                                pageSize = 1
                            )
                        )
                        resp.records.firstOrNull()?.height?.inMeters?.let { m ->
                            if (m > 0.0) out.put("heightCm", m * 100.0)
                        }
                    } catch (_: Exception) {
                        // best-effort
                    }
                }

                if (granted.contains(HealthPermission.getReadPermission(WeightRecord::class))) {
                    try {
                        val resp = client.readRecords(
                            ReadRecordsRequest(
                                WeightRecord::class,
                                timeRangeFilter = TimeRangeFilter.before(now),
                                ascendingOrder = false,
                                pageSize = 1
                            )
                        )
                        resp.records.firstOrNull()?.weight?.inKilograms?.let { kg ->
                            if (kg > 0.0) out.put("weightKg", kg)
                        }
                    } catch (_: Exception) {
                        // best-effort
                    }
                }

                call.resolve(out)
            } catch (_: Exception) {
                call.resolve(JSObject())
            }
        }
    }

    @PluginMethod
    fun requestRouteConsent(call: PluginCall) {
        val sessionId = call.getString("sessionId")
        if (sessionId.isNullOrBlank()) {
            call.reject("Missing sessionId")
            return
        }
        activity.runOnUiThread {
            pendingRouteCall = call
            routeConsentLauncher?.launch(sessionId)
        }
    }

    @PluginMethod
    fun readExerciseSessions(call: PluginCall) {
        if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
            call.reject("Health Connect is not available on this device.")
            return
        }
        val client = HealthConnectClient.getOrCreate(context)
        val now = Instant.now()
        val defaultSince = now.minus(90, ChronoUnit.DAYS)
        val sinceMs = call.getDouble("sinceEpochMs")?.toLong()
        val since = if (sinceMs != null && sinceMs > 0L) Instant.ofEpochMilli(sinceMs) else defaultSince

        scope.launch {
            try {
                val granted = client.permissionController.getGrantedPermissions()
                if (!granted.contains(HealthPermission.getReadPermission(ExerciseSessionRecord::class))) {
                    call.reject("Health Connect exercise permission not granted.")
                    return@launch
                }

                val hasHrPerm = granted.contains(HealthPermission.getReadPermission(HeartRateRecord::class))
                val hasDistPerm = granted.contains(HealthPermission.getReadPermission(DistanceRecord::class))

                val sessionsOut = JSArray()
                var pageToken: String? = null
                do {
                    val response = client.readRecords(
                        ReadRecordsRequest(
                            recordType = ExerciseSessionRecord::class,
                            timeRangeFilter = TimeRangeFilter.between(since, now),
                            pageToken = pageToken
                        )
                    )
                    for (session in response.records) {
                        val obj = JSObject()
                        obj.put("id", session.metadata.id)
                        obj.put("title", session.title ?: "")
                        obj.put("exerciseType", session.exerciseType)
                        obj.put("startTimeMs", session.startTime.toEpochMilli())
                        obj.put("endTimeMs", session.endTime.toEpochMilli())
                        obj.put("dataOrigin", session.metadata.dataOrigin.packageName)

                        when (val routeResult = session.exerciseRouteResult) {
                            is ExerciseRouteResult.Data -> {
                                obj.put("routeStatus", "data")
                                obj.put("locations", serializeRoute(routeResult.exerciseRoute))
                            }
                            is ExerciseRouteResult.ConsentRequired -> {
                                obj.put("routeStatus", "consent_required")
                                obj.put("locations", JSArray())
                            }
                            else -> {
                                obj.put("routeStatus", "no_data")
                                obj.put("locations", JSArray())
                            }
                        }

                        if (hasDistPerm) {
                            val distResp = client.readRecords(
                                ReadRecordsRequest(
                                    recordType = DistanceRecord::class,
                                    timeRangeFilter = TimeRangeFilter.between(session.startTime, session.endTime)
                                )
                            )
                            var totalMeters = 0.0
                            for (d in distResp.records) {
                                totalMeters += d.distance.inMeters
                            }
                            obj.put("distanceMeters", totalMeters)
                        }

                        if (hasHrPerm) {
                            val hrResp = client.readRecords(
                                ReadRecordsRequest(
                                    recordType = HeartRateRecord::class,
                                    timeRangeFilter = TimeRangeFilter.between(session.startTime, session.endTime)
                                )
                            )
                            val hrArr = JSArray()
                            for (hrRec in hrResp.records) {
                                for (sample in hrRec.samples) {
                                    val sObj = JSObject()
                                    sObj.put("timeMs", sample.time.toEpochMilli())
                                    sObj.put("bpm", sample.beatsPerMinute)
                                    hrArr.put(sObj)
                                }
                            }
                            obj.put("heartRateSamples", hrArr)
                        }

                        sessionsOut.put(obj)
                    }
                    pageToken = response.pageToken
                } while (pageToken != null)

                val result = JSObject()
                result.put("sessions", sessionsOut)
                call.resolve(result)
            } catch (e: Exception) {
                call.reject("Failed to read Health Connect sessions: ${e.message}", e)
            }
        }
    }

    private fun serializeRoute(route: ExerciseRoute): JSArray {
        val arr = JSArray()
        for (loc in route.route) {
            val pt = JSObject()
            pt.put("timeMs", loc.time.toEpochMilli())
            pt.put("lat", loc.latitude)
            pt.put("lon", loc.longitude)
            val alt = loc.altitude
            if (alt != null) {
                pt.put("ele", alt.inMeters)
            }
            arr.put(pt)
        }
        return arr
    }
}
