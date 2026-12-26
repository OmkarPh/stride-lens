# Fitness Provider Auto-Sync — Research & Design Plan

Detailed technical plan for auto-syncing the StrideLens Timeline from **Strava**, **Samsung Health**, and **Garmin Connect**, based on official provider documentation.

---

## 1. Provider Comparison Matrix

| Dimension | Strava API v3 | Samsung Health | Garmin Connect (Activity API) |
|---|---|---|---|
| **Cloud REST API for Web?** | **Yes** (`https://www.strava.com/api/v3`) | **No** (no public cloud REST API; Android-only ecosystem) | **Yes, but Push/Webhook-only** (no arbitrary pull feed) |
| **Works on Web + Android?** | **Yes** (both) | **Android APK only** (via Google Health Connect); Web uses ZIP/GPX or Strava bridge | **Requires backend** + Developer Portal approval |
| **Auth Protocol** | OAuth 2.0 (`client_id` + `client_secret` required server-side for token exchange/refresh) | Android runtime permissions (`HealthPermission.getReadPermission(...)`) via Health Connect | OAuth 2.0 **PKCE (`S256`)** (`client_id` + `code_verifier`) |
| **Solo / Indie Approval** | **Instant** for 1 athlete ("Single Player Mode"), self-serve up to **10** athletes; formal review for >10 | **Google Health Connect:** open Android SDK (Play Store declaration required for store distribution). **Samsung Health Data SDK:** requires corporate/business partner approval | **Business Starter:** requires application & approval on `developer.garmin.com` (several business days). **Enterprise:** paid fees |
| **Historical Backfill** | **Yes** (`GET /athlete/activities` paginates full history) | **Yes** (Health Connect reads historical `ExerciseSessionRecord`s stored on device, subject to app/OS window) | **No** on Business Starter (only new activities synced after user connects); backfill requires Enterprise tier |
| **Rate Limits / Constraints** | 200 req / 15 min, 2,000 / day overall; **100 req / 15 min, 1,000 / day** non-upload (streams). Tokens expire every **6 hours** | On-device IPC (no cloud rate limits); `ExerciseRoute` may require `ExerciseRouteRequestContract` user consent | Public HTTPS webhook must return `200 OK` within seconds; `.fit` files fetched asynchronously via ping callback |

---

## 2. Exact APIs & Architecture by Provider

### Provider A: Strava API v3 (Priority 1 — Web + Android)

#### Why a Tiny Auth Proxy Is Mandatory
Strava's `POST https://www.strava.com/oauth/token` requires `client_secret` for both initial `authorization_code` exchange and `refresh_token` renewal (access tokens expire every **6 hours**). `client_secret` must **never** be bundled into the web JS or Android APK.
- **Solution:** A minimal stateless Cloudflare Worker (or Vercel Serverless Function) with 2 endpoints:
  - `POST /strava/exchange` `{ code }` → exchanges with Strava using server env `STRAVA_CLIENT_SECRET`, returns `{ access_token, refresh_token, expires_at, athlete }`.
  - `POST /strava/refresh` `{ refresh_token }` → refreshes token using server env `STRAVA_CLIENT_SECRET`, returns `{ access_token, refresh_token, expires_at }`.
- All activity/stream fetches (`GET /api/v3/...`) happen **directly from the client** using the user's `access_token` (zero user activity data stored on our server).

#### Exact Strava Endpoints & Mapping
1. **Authorize (Web & Android):**
   - URL: `https://www.strava.com/oauth/authorize`
   - Params: `client_id`, `redirect_uri` (web origin callback or Capacitor deep link `stridelens://oauth/strava`), `response_type=code`, `approval_prompt=auto`, `scope=read,activity:read_all`
2. **List Activities (Timeline Feed):**
   - `GET https://www.strava.com/api/v3/athlete/activities?after={lastSyncEpochSec}&per_page=50&page={n}`
   - Maps directly to `StoredActivity`:
     - `externalId`: `String(act.id)`
     - `source`: `'strava'`
     - `name`: `act.name`
     - `sport`: map `act.sport_type` (`Run` → `'run'`, `TrailRun` → `'trail_run'`, `Walk` → `'walk'`, `Hike` → `'hike'`, `Ride`/`GravelRide`/`MountainBikeRide` → `'ride'`)
     - `startTime`: `Date.parse(act.start_date)`
     - `durationSec`: `act.moving_time`
     - `distanceMeters`: `act.distance`
     - `elevationGainMeters`: `act.total_elevation_gain`
     - `avgHeartRate`: `act.average_heartrate`
     - `thumbnailPoints`: decode `act.map.summary_polyline` (Google Encoded Polyline) and downsample to `<= 48` `[lon, lat]` points
     - `hasFullStreams`: `false` initially (lazy-loaded on tap / "Generate Flyover"!)
3. **Fetch High-Res Streams (On-Demand when opening Flyover / Run Detail):**
   - `GET https://www.strava.com/api/v3/activities/{id}/streams?keys=latlng,time,altitude,distance,heartrate,velocity_smooth&key_by_type=true`
   - Converts directly into `RawArrays` (`lon`, `lat`, `ele`, `time` from `start_date + time[i] * 1000`, `hr`) and caches locally in IndexedDB (`hasFullStreams = true`).
   - Lazy-fetching streams only when a user opens a run avoids burning Strava's 100 req / 15 min & 1,000 req / day non-upload quota during timeline sync.

#### Exact Steps Needed From You (Strava)
1. Go to `https://www.strava.com/settings/api` and create an application (upload an app icon, set **Authorization Callback Domain**).
2. Copy your `Client ID` and `Client Secret`.
3. Deploy the tiny Cloudflare Worker (or Vercel function) with `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` as secrets, and set `VITE_STRAVA_CLIENT_ID` + `VITE_STRAVA_AUTH_PROXY_URL` in `.env`.
4. Note: Immediately works for your own account (**Single Player Mode** = 1 athlete). You can self-serve bump to **10 athletes** in the Strava API dashboard for beta testers, and submit for Strava App Review when opening to >10 public users.

---

### Provider B: Samsung Health via Google Health Connect (Priority 2 — Android APK)

#### Why Google Health Connect Instead of Samsung Health Data SDK
- Samsung Health has **no public Cloud REST API** for web apps.
- Samsung's native **Samsung Health Data SDK** requires a corporate/business account and **formal Samsung Partner approval** before unlocking production access.
- **Google Health Connect** (`androidx.health.connect:connect-client`) is built into Android 14+ (and installable on Android 9–13), and **Samsung Health syncs workouts + GPS routes into Health Connect** when the user enables *Samsung Health → Settings → Health Connect*.

#### Exact Health Connect APIs & Capacitor Bridge
1. **Android Permissions (`AndroidManifest.xml` + runtime prompt):**
   - `HealthPermission.getReadPermission(ExerciseSessionRecord::class)`
   - `HealthPermission.getReadPermission(HeartRateRecord::class)` (optional HR enrichment)
   - `HealthPermission.getReadPermission(DistanceRecord::class)` (optional fallback)
   - Note: `ExerciseRoute` access is evaluated per-session via `session.exerciseRouteResult`:
     - `ExerciseRouteResult.Data` → `route.routeLocations` gives `ExerciseRoute.Location(time, latitude, longitude, horizontalAccuracy, verticalAccuracy, altitude)`
     - `ExerciseRouteResult.ConsentRequired` → launch `ExerciseRouteRequestContract` to prompt user consent for that route
     - `ExerciseRouteResult.NoData` → session has no GPS route
2. **Custom Capacitor Plugin (`HealthConnectPlugin.kt` in `android/`):**
   - `checkAvailability()` → `HealthConnectClient.getSdkStatus(context)`
   - `requestPermissions()` → `PermissionController.createRequestPermissionResultContract()`
   - `readExerciseSessions({ sinceEpochMs })` → `client.readRecords(ReadRecordsRequest(ExerciseSessionRecord::class, TimeRangeFilter.between(...)))` + `readRecord` for `exerciseRouteResult` + `HeartRateRecord` slice for `[startTime, endTime]`
   - Maps directly to `ParsedActivityCandidate` (`source: 'samsung'`, `externalId: record.metadata.id`) and feeds our existing `dedup.ts` + `activitiesStore.ts`.
3. **Web Fallback:** On Web (where Health Connect doesn't exist), keep the existing **Samsung Health ZIP/GPX importer** and **Strava Auto-Bridge** guidance.

#### Exact Steps Needed From You (Samsung Health / Health Connect)
1. **On your phone (for dev/beta):** Enable *Samsung Health → Settings → Health Connect → Allow all / Exercise & Routes*. No partner approval needed for local/sideloaded APK testing!
2. **Before Google Play Store release:** Google Play requires submitting a **Health Connect Permissions Declaration** in Play Console (explaining why StrideLens reads `ExerciseSessionRecord` and `ExerciseRoute`) and a privacy policy URL.

---

### Provider C: Garmin Connect Activity API (Priority 3 — Backend + Approval Required)

#### Why Garmin Is Last
- **No self-serve instant sandbox for apps:** Requires applying for **Business Starter Access** on `developer.garmin.com` (multi-day review; **Personal Tier** is restricted to your own single account).
- **No historical backfill on Starter:** Users connecting Garmin start with an empty feed; only **newly synced** workouts after connection are pushed. Historical backfill requires the paid **Enterprise** tier.
- **Mandatory Push/Webhook Backend:** Garmin does not support client-side polling of an activity list. Garmin pushes JSON summaries or `.fit` file ping notifications to a **public HTTPS webhook**, which must respond `HTTP 200` within a few seconds, queue the job asynchronously, download the `.fit` file, parse it (we already have `fit-file-parser`!), and store it for the app to fetch.

#### Exact Garmin OAuth 2.0 PKCE & API Endpoints
1. **Authorization (PKCE `S256`, `code_verifier` 43–128 chars):**
   - `https://connect.garmin.com/oauth2Confirm` (`client_id`, `redirect_uri`, `code_challenge`, `code_challenge_method=S256`; no custom `scope` param — permissions are configured in the Garmin Developer Portal).
2. **Token Exchange & Refresh:**
   - `POST https://connectapi.garmin.com/di-oauth2-service/oauth/token`
3. **User Identity & Disconnect:**
   - `GET https://apis.garmin.com/wellness-api/rest/user/id`
   - `DELETE https://apis.garmin.com/wellness-api/rest/user/registration`
4. **Data Ingestion (Webhook):**
   - Register public HTTPS callback URLs in Garmin Developer Portal for Activity Summaries + Activity Files (`.fit` ping → async fetch → parse with `fit-file-parser` → store in backend DB/object storage → StrideLens polls our own backend for new activities).

#### Exact Steps Needed From You (Garmin)
1. Apply at `https://developer.garmin.com/` for **Garmin Connect Developer Program — Business Starter Access** (requires app description, privacy policy, and use-case review).
2. Once approved, provision a persistent backend + database/queue (e.g., Cloudflare Worker + D1/Queues or Supabase/Fly.io) to receive Garmin's HTTPS webhooks and store `.fit` / parsed activities for the app to sync.
3. Until Garmin approves your Business Starter app, keep StrideLens's existing **Garmin `.fit` / `.gpx` file importer** + **Strava Auto-Bridge** (Garmin Connect → Strava → StrideLens) as the recommended path.

---

## 3. Current Implementation Status

1. **Garmin Personal API Key — Implemented & Active (`src/core/sync/garminPersonal.ts`):**
   - Pulls activity summaries + `.FIT`/`.ZIP` streams via `personal.connectapi.garmin.com` (native `CapacitorHttp` on Android; Cloudflare Worker `/garmin/*` CORS passthrough on Web/iOS PWA).
   - Includes background `.FIT` thumbnail/tile hydration (`hydrateMissingGarminStreams`) and `401`/`403` key-expiry prompts.
2. **Strava OAuth + Cloudflare Worker — Implemented (`SHOW_EXTRA_PROVIDERS = false`):**
   - Complete client + `worker/strava-auth/` proxy implemented; hidden in UI because Strava requires a paid Strava subscription on the developer account.
3. **Android Health Connect — Implemented (`SHOW_EXTRA_PROVIDERS = false`):**
   - `HealthConnectPlugin.kt` + `src/core/sync/healthConnect.ts` implemented; hidden in UI because Samsung Health does not backfill history or write `ExerciseRoute` GPS tracks to Health Connect.

---

## 4. Provider Policy Constraints & Strategy (2026 Notes)

### Strava API v3 (Standard Tier)
- **Developer Paid Subscription Required:** The Strava account owning the API application **must** have an active paid Strava subscription (exempt only if approved for the 10,000+ athlete Extended Access Tier). End users connecting to Stride Lens can still use **free** Strava accounts.
- **Athlete Limits:** Starts at 1 athlete; self-serve upgrade up to **10 athletes** in the API dashboard; formal Strava review required for >10 athletes (up to 9,999 in Standard Tier).
- **No AI / LLM Usage:** Strava's API Agreement prohibits feeding Strava API data into AI/LLM models or pipelines.
  - *Compliant handling:* If Strava sync is enabled in the future, exclude `source === 'strava'` activities from the MCP server responses (`worker/mcp/`), while still rendering 3D flyovers, splits, GAP, HR zones, and PRs locally in the app.
- **7-Day Caching Cap:** Strava API data may not be cached/stored long-term beyond 7 days (keep Strava-synced runs device-local or TTL-limited in Cloud Sync).
- **User-Owned Exports Exempt:** `.fit` / `.gpx` files manually exported by the user (e.g., from Strava "Export Original" or their watch) are user-owned files and have no Strava API restrictions.

### Samsung Health
- **Play Store Builds (`VITE_DISABLE_SAMSUNG_HEALTH=true`):** Direct Samsung Health Data SDK is disabled in Play Store `.aab` bundles (`npm run android:bundle`) until Samsung Health Partner SDK approval is granted.
- **APK / Dev Builds:** Direct SDK remains enabled in APK builds (`npm run android:apk`) for Samsung Health Developer Mode testing.
- **Universal Workaround (Folder + `.zip` Import):**
  - **Android:** `FolderPickerPlugin.kt` uses `Intent.ACTION_OPEN_DOCUMENT_TREE` (zero extra Play Store storage permissions) with `EXTRA_INITIAL_URI` defaulting to `primary:Download/Samsung Health`. Note: `ACTION_OPEN_DOCUMENT_TREE` only selects folders; `.zip` files must use the standard file picker (`<input type="file">` with `*/*` on native Android so `.zip`/`.fit`/`.gpx` aren't greyed out by strict MIME filtering).
  - **Desktop Web:** `<input type="file" webkitdirectory multiple />` works across Chrome, Edge, Safari macOS, and Firefox (browsers do not allow specifying a default local path).
  - **iOS (Web & Future Native App):** iOS WebKit does **not** support `webkitdirectory` folder picking in the browser (use `.zip` on iOS web). When shipping a native iOS Capacitor app in the future, implement `UIDocumentPickerViewController(forOpeningContentTypes: [.folder])` in `FolderPickerPlugin.swift` (or keep `.zip` as primary on iOS since Samsung Health is Android-only).

### Brand & Trademark Guidelines (Play Store / App Store)
- **Samsung Health & Garmin Logos:** Do **not** bundle official trademarked Samsung Health or Garmin Connect logos/badges until official partner SDK/API approval is granted (to avoid Google Play Trademark/Impersonation rejections and comply with Garmin's Developer Brand Guidelines). Use plain text brand names (`"Samsung Health"`, `"Garmin"`) and generic icons until approved.

### Garmin Connect
- **Live Today:** Garmin Personal API Key (`garminPersonal.ts`) works immediately for all users on both Android and Web with no AI/MCP restrictions.
- **Future:** Apply for Garmin Business Starter OAuth2 + Webhook API once user base grows, so users don't need to generate Personal API keys manually.
