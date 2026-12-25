package com.stridelens.app

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.samsung.android.sdk.health.data.HealthDataService
import com.samsung.android.sdk.health.data.error.AuthorizationException
import com.samsung.android.sdk.health.data.error.HealthDataException
import com.samsung.android.sdk.health.data.error.ResolvablePlatformException
import com.samsung.android.sdk.health.data.permission.AccessType
import com.samsung.android.sdk.health.data.permission.Permission
import com.samsung.android.sdk.health.data.request.DataType
import com.samsung.android.sdk.health.data.request.DataTypes
import com.samsung.android.sdk.health.data.request.InstantTimeFilter
import com.samsung.android.sdk.health.data.request.Ordering
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.temporal.ChronoUnit

@CapacitorPlugin(name = "SamsungHealth")
class SamsungHealthPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val requiredPermissions: Set<Permission> by lazy {
        setOf(
            Permission.of(DataTypes.EXERCISE, AccessType.READ),
            Permission.of(DataTypes.EXERCISE_LOCATION, AccessType.READ)
        )
    }

    private val optionalProfilePermissions: Set<Permission> by lazy {
        setOf(
            Permission.of(DataTypes.USER_PROFILE, AccessType.READ),
            Permission.of(DataTypes.BODY_COMPOSITION, AccessType.READ)
        )
    }

    private fun getSamsungHealthVersionCode(): Long? {
        return try {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.packageManager.getPackageInfo(
                    SAMSUNG_HEALTH_PACKAGE,
                    PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getPackageInfo(SAMSUNG_HEALTH_PACKAGE, 0)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode
            else @Suppress("DEPRECATION") info.versionCode.toLong()
        } catch (_: Exception) {
            null
        }
    }

    private fun isSamsungHealthInstalled(): Boolean = getSamsungHealthVersionCode() != null

    private fun formatPlatformError(raw: String): String {
        if (raw.contains("too old", ignoreCase = true)) {
            val ver = getSamsungHealthVersionCode() ?: 0L
            return if (ver >= 6270000L) {
                "Samsung Health is asleep in the background. Open Samsung Health once (or Force Stop & reopen), then retry Sync."
            } else {
                "Samsung Health needs an update from Play Store or Galaxy Store to support SDK sync."
            }
        }
        return raw
    }

    @PluginMethod
    fun openSamsungHealthApp(call: PluginCall) {
        val launch = context.packageManager.getLaunchIntentForPackage(SAMSUNG_HEALTH_PACKAGE)
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(launch)
            call.resolve(JSObject().apply { put("opened", true) })
            return
        }
        try {
            val market = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$SAMSUNG_HEALTH_PACKAGE"))
            market.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(market)
            call.resolve(JSObject().apply { put("opened", true) })
        } catch (_: Exception) {
            call.resolve(JSObject().apply { put("opened", false) })
        }
    }

    @PluginMethod
    fun checkAvailability(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            val res = JSObject().apply {
                put("available", false)
                put("installed", false)
                put("hasPermissions", false)
                put("reason", "Android 10 (API 29) or higher is required for Samsung Health SDK")
            }
            call.resolve(res)
            return
        }

        if (!isSamsungHealthInstalled()) {
            val res = JSObject().apply {
                put("available", false)
                put("installed", false)
                put("hasPermissions", false)
                put("reason", "Samsung Health app is not installed on this device")
            }
            call.resolve(res)
            return
        }

        scope.launch {
            try {
                val store = HealthDataService.getStore(context)
                val granted = store.getGrantedPermissions(requiredPermissions)
                val res = JSObject().apply {
                    put("available", true)
                    put("installed", true)
                    put("hasPermissions", granted.containsAll(requiredPermissions))
                }
                call.resolve(res)
            } catch (e: ResolvablePlatformException) {
                val res = JSObject().apply {
                    put("available", true)
                    put("installed", true)
                    put("hasPermissions", false)
                    put("resolvable", e.hasResolution)
                    put("reason", formatPlatformError(e.errorMessage ?: e.message ?: "Samsung Health setup required"))
                }
                call.resolve(res)
            } catch (e: Exception) {
                val res = JSObject().apply {
                    put("available", true)
                    put("installed", true)
                    put("hasPermissions", false)
                    put("reason", formatPlatformError(e.message ?: "Failed to check Samsung Health availability"))
                }
                call.resolve(res)
            }
        }
    }

    @PluginMethod
    fun requestSamsungPermissions(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Android 10 (API 29) or higher is required for Samsung Health SDK")
            return
        }

        val act = activity
        if (act == null) {
            call.reject("No active Android activity")
            return
        }

        scope.launch {
            try {
                val store = HealthDataService.getStore(context)
                val allPermissions = requiredPermissions + optionalProfilePermissions
                val alreadyGranted = store.getGrantedPermissions(allPermissions)
                if (alreadyGranted.containsAll(allPermissions)) {
                    call.resolve(JSObject().apply { put("granted", true) })
                    return@launch
                }

                val granted = store.requestPermissions(allPermissions, act)
                call.resolve(JSObject().apply {
                    put("granted", granted.containsAll(requiredPermissions))
                })
            } catch (e: ResolvablePlatformException) {
                if (e.hasResolution) {
                    withContext(Dispatchers.Main) {
                        e.resolve(act)
                    }
                    call.reject("Samsung Health requires an update or setup. Complete the prompt and try again.")
                } else {
                    call.reject(formatPlatformError(e.errorMessage ?: e.message ?: "Samsung Health platform error"))
                }
            } catch (e: AuthorizationException) {
                call.reject(formatAuthError(e))
            } catch (e: HealthDataException) {
                call.reject(formatPlatformError(e.errorMessage ?: e.message ?: "Samsung Health error (${e.errorCode})"))
            } catch (e: Exception) {
                call.reject(formatPlatformError(e.message ?: "Failed to request Samsung Health permissions"))
            }
        }
    }

    @PluginMethod
    fun readExerciseSessions(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Android 10 (API 29) or higher is required for Samsung Health SDK")
            return
        }

        val sinceEpochMs = call.getDouble("sinceEpochMs")?.toLong()
        val startEpochMs = call.getDouble("startEpochMs")?.toLong()
        val endEpochMs = call.getDouble("endEpochMs")?.toLong()
        val inputPageToken = call.getString("pageToken")?.takeIf { it.isNotEmpty() }
        val pageSize = (call.getInt("pageSize") ?: 20).coerceIn(1, 50)

        scope.launch {
            try {
                val store = HealthDataService.getStore(context)
                val granted = store.getGrantedPermissions(requiredPermissions)
                if (!granted.containsAll(requiredPermissions)) {
                    call.reject("Samsung Health permissions not granted")
                    return@launch
                }

                val sessionsArray = JSArray()
                var skippedNoRoute = 0

                val builder = DataTypes.EXERCISE.readDataRequestBuilder
                    .setOrdering(Ordering.DESC)
                    .setPageSize(pageSize)
                if (startEpochMs != null && endEpochMs != null) {
                    builder.setInstantTimeFilter(
                        InstantTimeFilter.of(Instant.ofEpochMilli(startEpochMs), Instant.ofEpochMilli(endEpochMs))
                    )
                } else if (sinceEpochMs != null) {
                    builder.setInstantTimeFilter(InstantTimeFilter.since(Instant.ofEpochMilli(sinceEpochMs)))
                }
                if (inputPageToken != null) {
                    builder.setPageToken(inputPageToken)
                }

                val response = store.readData(builder.build())
                for (point in response.dataList) {
                    val uid = point.uid ?: continue
                    val topType = point.getValue(DataType.ExerciseType.EXERCISE_TYPE)
                    val topTitle = point.getValue(DataType.ExerciseType.CUSTOM_TITLE)
                    val sessions = point.getValue(DataType.ExerciseType.SESSIONS) ?: continue

                    for ((idx, session) in sessions.withIndex()) {
                        val sessionId = if (sessions.size == 1) uid else "$uid-$idx"
                        val startMs = (session.startTime ?: point.startTime)?.toEpochMilli() ?: continue
                        val endMs = (session.endTime ?: point.endTime)?.toEpochMilli() ?: startMs

                        val exerciseTypeName = (session.exerciseType ?: topType)?.name ?: "UNDEFINED"
                        val route = session.route ?: emptyList()
                        if (route.size < 2) {
                            skippedNoRoute++
                            continue
                        }
                        val locationsArray = JSArray()
                        for (loc in route) {
                            val ts = loc.timestamp?.toEpochMilli() ?: startMs
                            val obj = JSObject().apply {
                                put("timeMs", ts.toDouble())
                                put("lat", loc.latitude.toDouble())
                                put("lon", loc.longitude.toDouble())
                                loc.altitude?.let { put("ele", it.toDouble()) }
                            }
                            locationsArray.put(obj)
                        }

                        val hrArray = JSArray()
                        val logs = session.log ?: emptyList()
                        for (log in logs) {
                            val hr = log.heartRate ?: continue
                            if (hr <= 0f) continue
                            val ts = log.timestamp?.toEpochMilli() ?: startMs
                            val obj = JSObject().apply {
                                put("timeMs", ts.toDouble())
                                put("bpm", hr.toDouble())
                            }
                            hrArray.put(obj)
                        }

                        val title = session.customTitle?.takeIf { it.isNotBlank() }
                            ?: topTitle?.takeIf { it.isNotBlank() }
                            ?: ""

                        val item = JSObject().apply {
                            put("id", sessionId)
                            put("title", title)
                            put("exerciseType", exerciseTypeName)
                            put("startTimeMs", startMs.toDouble())
                            put("endTimeMs", endMs.toDouble())
                            put("distanceMeters", (session.distance ?: 0f).toDouble())
                            put("elevationGainMeters", (session.altitudeGain ?: 0f).toDouble())
                            put("calories", session.calories.toDouble())
                            put("locations", locationsArray)
                            put("heartRateSamples", hrArray)
                        }
                        sessionsArray.put(item)
                    }
                }

                val result = JSObject().apply {
                    put("sessions", sessionsArray)
                    put("skippedNoRoute", skippedNoRoute)
                    response.pageToken?.takeIf { it.isNotEmpty() }?.let { put("nextPageToken", it) }
                }
                call.resolve(result)
            } catch (e: ResolvablePlatformException) {
                call.reject(formatPlatformError(e.errorMessage ?: e.message ?: "Samsung Health setup required"))
            } catch (e: AuthorizationException) {
                call.reject(formatAuthError(e))
            } catch (e: HealthDataException) {
                call.reject(formatPlatformError(e.errorMessage ?: e.message ?: "Failed to read Samsung Health exercises"))
            } catch (e: Exception) {
                call.reject(formatPlatformError(e.message ?: "Failed to read Samsung Health exercises"))
            }
        }
    }

    @PluginMethod
    fun readUserProfile(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.resolve(JSObject())
            return
        }

        scope.launch {
            try {
                val store = HealthDataService.getStore(context)
                val granted = store.getGrantedPermissions(optionalProfilePermissions)
                val out = JSObject()

                val userProfilePerm = Permission.of(DataTypes.USER_PROFILE, AccessType.READ)
                if (granted.contains(userProfilePerm)) {
                    try {
                        val resp = store.readData(DataTypes.USER_PROFILE.readDataRequestBuilder.build())
                        val point = resp.dataList.firstOrNull()
                        if (point != null) {
                            point.getValue(DataType.UserProfileDataType.HEIGHT)?.let { h ->
                                if (h > 0f) out.put("heightCm", if (h <= 3f) (h * 100f).toDouble() else h.toDouble())
                            }
                            point.getValue(DataType.UserProfileDataType.WEIGHT)?.let { w ->
                                if (w > 0f) out.put("weightKg", w.toDouble())
                            }
                            point.getValue(DataType.UserProfileDataType.DATE_OF_BIRTH)?.takeIf { it.isNotBlank() }?.let { dob ->
                                out.put("birthDate", dob.trim())
                            }
                        }
                    } catch (_: Exception) {
                        // best-effort
                    }
                }

                val bodyCompPerm = Permission.of(DataTypes.BODY_COMPOSITION, AccessType.READ)
                if (granted.contains(bodyCompPerm)) {
                    try {
                        val req = DataTypes.BODY_COMPOSITION.readDataRequestBuilder
                            .setOrdering(Ordering.DESC)
                            .setPageSize(1)
                            .build()
                        val resp = store.readData(req)
                        val point = resp.dataList.firstOrNull()
                        if (point != null) {
                            point.getValue(DataType.BodyCompositionType.WEIGHT)?.let { w ->
                                if (w > 0f) out.put("weightKg", w.toDouble())
                            }
                            point.getValue(DataType.BodyCompositionType.HEIGHT)?.let { h ->
                                if (h > 0f) out.put("heightCm", if (h <= 3f) (h * 100f).toDouble() else h.toDouble())
                            }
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

    private fun formatAuthError(e: AuthorizationException): String {
        val detail = e.errorMessage ?: e.message ?: e.errorCode.toString()
        return if (
            detail.contains("policy", ignoreCase = true) ||
            detail.contains("developer", ignoreCase = true)
        ) {
            "Developer Mode isn't enabled in Samsung Health. Turn it on in Samsung Health > Settings > About Samsung Health and retry."
        } else {
            "Samsung Health authorization failed ($detail). Please check permissions and retry."
        }
    }

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    companion object {
        private const val SAMSUNG_HEALTH_PACKAGE = "com.sec.android.app.shealth"
    }
}
