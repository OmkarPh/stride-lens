# Live Run Tracking ("Record Run") — Implementation Plan

Detailed technical design for native + web GPS run recording in **Stride Lens** (`com.stridelens.app`).

---

## 1. Architecture Overview

| Layer | Web / Desktop | Android (Capacitor 8) |
|---|---|---|
| **Location Provider** | `navigator.geolocation.watchPosition` (`enableHighAccuracy: true`) + Screen Wake Lock API | Native `RunRecorderService` (`ForegroundService`, `foregroundServiceType="location"`) using `FusedLocationProviderClient` |
| **Screen-off / Pocket** | Works while browser tab is active | **Full screen-off & pocket tracking** via persistent Android notification (`🏃 Recording · 3.42 km · 17:12`) |
| **Crash Recovery** | Periodic `idb-keyval` snapshot every 5s | Append-only JSONL/CSV checkpoint in `context.filesDir/active_run.jsonl` + `idb-keyval` |
| **Bridge** | `src/core/recording/runRecorder.ts` | `RunRecorderPlugin.kt` streaming `locationPoint` & `stateChange` events to JS |

---

## 2. Core Data Model & GPS Engine

### 2.1 `src/core/recording/runRecorder.ts`
- **Noise & Jitter Filtering:**
  - Reject fixes with `accuracy > 25` meters.
  - Reject impossible speed spikes (`deltaDist / deltaSec > 12.0 m/s` for running/walking).
  - Ignore stationary GPS drift (`deltaDist < 3.0 m`) when adding distance/points.
- **Metrics Calculation:**
  - **Distance:** Cumulative Haversine meters over accepted trackpoints.
  - **Moving / Elapsed Time:** Active timer excluding `paused` intervals.
  - **Current Pace:** Rolling 25-second window (`windowDist / windowSec`), smoothed so pace doesn't flicker wildly.
  - **Avg Pace:** `movingSec / (distanceMeters / 1000)`.
  - **Elevation Gain:** Smoothed altitude deltas (`>= 3m` hysteresis) to avoid GPS vertical jitter inflation.
- **Export to Stride Lens Activity:**
  - Converts recorded points directly into `RawArrays` (`lon`, `lat`, `ele`, `time`, `hr: NaN[]`) and calls `summarizeRawArrays(arrays, { ..., durationSec: activeMovingSec })` from `src/core/activity/dedup.ts` so saved distance, elevation gain (`> 3m` hysteresis), and avg pace match existing Timeline/Stats calculations 100% (passing `durationSec: activeMovingSec` ensures paused time isn't counted in moving duration). Then saves via `activitiesStore.addActivities(...)` + triggers Cloud Sync.

### 2.2 `src/state/recordingStore.ts`
- Zustand store managing:
  - `status`: `'idle' | 'acquiring' | 'recording' | 'paused'`
  - `sport`: `'run' | 'trail_run' | 'walk' | 'hike' | 'ride'`
  - `startTime`, `pausedAccumulatedMs`, `lastPauseAt`
  - `points`: `{ lat, lon, ele, time, accuracy }[]`
  - `distanceMeters`, `elevationGainMeters`, `currentPaceSecPerKm`, `gpsAccuracyMeters`
  - Actions: `openRecorder()`, `startRun()`, `pauseRun()`, `resumeRun()`, `finishRun(name)`, `discardRun()`, `recoverInterruptedRun()`

---

## 3. Native Android Implementation

### 3.1 Gradle Dependency (`android/app/build.gradle`)
Add Google Play Services Location for `FusedLocationProviderClient` (best accuracy + battery fusion):
```groovy
implementation "com.google.android.gms:play-services-location:21.3.0"
```

### 3.2 `AndroidManifest.xml`
```xml
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_LOCATION" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
```
Register `<service android:name=".RunRecorderService" android:foregroundServiceType="location" android:exported="false" />`.

### 3.3 `RunRecorderService.kt` & `RunRecorderPlugin.kt`
- **`RunRecorderService.kt`:**
  - Starts foreground notification channel (`stridelens_recording`, low importance so it doesn't chime every second).
  - Notification shows live distance + elapsed time + **Pause / Resume** action button (`PendingIntent`).
  - Requests `LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1500L)` with `minUpdateDistanceMeters = 2f`.
  - Appends each accepted point to `filesDir/active_run.jsonl` so even if Android kills the WebView, zero points are lost.
- **`RunRecorderPlugin.kt`:**
  - `@PluginMethod checkAndRequestPermissions()` (Location + Android 13+ Notification).
  - `@PluginMethod start(sport)`, `pause()`, `resume()`, `stop()`, `getActiveRun()`.
  - Emits `notifyListeners("onTrackPoint", ...)` to keep the MapLibre route and HUD updated in real time.

---

## 4. UI Screens (`src/ui/mobile/RecordRunView.tsx`)

1. **Ready / GPS Lock Screen:**
   - Full-screen MapLibre map centered on user's live GPS dot.
   - Top bar: Back button + GPS Accuracy pill (`Strong GPS · ±4m` / `Searching...`) + Sport selector (`Run`, `Trail`, `Walk`).
   - Bottom sheet: Big orange **Start Run** button.
2. **Active Recording Screen:**
   - Live orange route polyline + pulsing blue location marker + Re-center button.
   - 2×2 / 3-col HUD: **Distance (km)**, **Duration**, **Current Pace (/km)**, **Avg Pace**, **Ele Gain (m)**.
   - Bottom control: **Pause** button (plus lockscreen notification mirror).
3. **Paused Screen:**
   - Amber `PAUSED` badge.
   - Controls: **Resume** (orange), **Finish** (green/primary), **Discard** (destructive confirm).
4. **Finish & Save Sheet:**
   - Editable run title (auto-generated e.g. `Morning Run · 27 Dec`), Sport tag, final stats summary.
   - **Save & Launch 3D Flyover** (primary) + **Save to Timeline**.

### 4.1 Offline Surrounding-Area Tile Pre-Warming
- On initial GPS lock in Pre-Start (while the runner is about to tap **Start Run**), pre-warm a ~3–5 km radius around `[lon, lat]` across zooms `13–15` into the WebView / Cache Storage HTTP cache (`~1–2 MB` of OpenFreeMap vector tiles).
- If mobile data drops mid-run, surrounding roads, parks, and trails remain visible offline alongside the live GPS route polyline.

---

## 5. Google Play Console Checklist (When Shipping This Update)
- In **Play Console → App content → Foreground service**, declare **Location** (`FOREGROUND_SERVICE_LOCATION`) for outdoor run/fitness tracking.
- Upload a ~15-second screen recording showing: user tapping **Start Run** → persistent notification appearing → locking/unlocking or pausing/stopping the run.
- No `ACCESS_BACKGROUND_LOCATION` is needed because recording is strictly user-initiated and shows an ongoing Foreground Service notification.
