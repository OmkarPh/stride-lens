# Stride Lens — Build Plan, Status & Roadmap

**Last Updated:** 2026-12-27  
**Platforms:** Web / PWA (Vite + React + TypeScript), Android (Capacitor 8)  
**Backend:** Cloudflare Workers + D1 (`worker/stridelens-api` at `https://stridelens-api.stridelens.workers.dev`)

---

## 1. Current Implementation Status

### A. Activity Ingestion & Provider Sync
- **Implemented:**
  - **File Parsers & Folder Import:** `.gpx`, `.fit` (`fit-file-parser`), and Samsung Health GDPR `.zip` or uncompressed export folders (`parseSamsungHealthEntries` in `samsungZip.ts`, `FolderPickerPlugin.kt` via Android SAF `ACTION_OPEN_DOCUMENT_TREE` defaulting to `primary:Download/Samsung Health`, and `<input webkitdirectory>` on desktop web). `UploadTab.tsx` uses a split **Samsung Health Export** card (**Pick Folder** / **Pick .ZIP**) and a centered **Importing Workouts** progress dialog.
  - **GPX / FIT Export:** Run Detail **Export** dialog encodes runs back to `.gpx` or binary `.fit` (`src/core/activity/exporters.ts`), saving to `Downloads/StrideLens/` on Android.
  - **Garmin Personal API (`src/core/sync/garminPersonal.ts`):** Activity list + `.fit` stream downloads, API key expiry alerts, weight sync (`/weight-service/weight/range/{start}/{end}`), and configured HR zones sync (`/biometric-service/heartRateZones/v2`). *(Note: Garmin Personal API does not expose `height` or `birthDate`.)*
  - **Samsung Health Data SDK (`SamsungHealthPlugin.kt`, `src/core/sync/samsungSdk.ts`):** Batched exercise, GPS route, and HR sync, plus `USER_PROFILE` & `BODY_COMPOSITION` (`heightCm`, `weightKg`, `birthDate`). Disabled in Play Store `.aab` bundles via `VITE_DISABLE_SAMSUNG_HEALTH=true` while awaiting Samsung Partner approval.
  - **Strava (`src/core/sync/strava.ts`):** OAuth + Cloudflare Worker proxy implemented behind `SHOW_EXTRA_PROVIDERS = false` in `src/core/sync/featureFlags.ts` (hidden because Strava Standard Tier requires a paid developer subscription and restricts AI/LLM usage).
  - **Health Connect:** Removed from v1 builds (code and `android.permission.health.READ_*` manifest permissions stripped so Play Store `.aab` bundles require no Health Connect declaration).
  - **Automatic Provider & Cloud Sync (`src/ui/mobile/MobileShell.tsx`):** Incremental provider sync runs on app open (>5 min), every >10 min while visible, and on tab/app resume.
- **Pending / Enhancements:**
  - Complete **Live Run Tracking** (`docs/LIVE_TRACKING_PLAN.md` — `src/core/recording/`, `recordingStore.ts`, `RunRecorderPlugin.kt`, `RunRecorderService.kt`, FAB on Timeline) — currently in progress.
  - Enable `SHOW_EXTRA_PROVIDERS = true` / `SHOW_SAMSUNG_HEALTH` when Samsung Partner SDK or Strava requirements are met.

### B. Optional Auth, Google Sign-In & Athlete Profile
- **Implemented (`docs/AUTH_PLAN.md`):**
  - **100% Optional Auth (Prerequisite for Cloud Sync & MCP):** Full offline/logged-out experience for Timeline, imports, Stats, and 3D Flyovers. Signing in with Google is required to access **Cloud Sync & MCP** (opening `CloudSyncPage` while signed out opens `AuthSheet.tsx` first and continues automatically after sign-in).
  - **Google Sign-In Only (Web OAuth):** `/api/auth/google/start` & `/callback` on Cloudflare Worker; both Web/PWA and Android Chrome Custom Tabs use Web OAuth (returning to Android via `stridelens://auth/callback`), with Google profile photo passed via signed JWT `avatarUrl` (`UserAvatar.tsx`, not stored in D1).
  - **Athlete Profile (`src/core/activity/athleteProfile.ts`):** Non-destructive field-level merge of `heightCm`, `weightKg`, and `birthDate` across providers, displayed in `AuthSheet.tsx` with inline pencil **Edit**, auto-seeding HR zone age when still at default `25`.
- **Pending / Future Enhancements:**
  - **Native Android Google One-Tap / Credential Manager:** Add an Android OAuth Client ID (`com.stridelens.app` + SHA-1 fingerprints) and `serverClientId` for a 1-tap native sign-in bottom sheet.

### C. Cloud Sync & Remote MCP (`worker/stridelens-api`)
- **Prerequisite:** Requires **Google Sign-In** (gated in UI via `AuthSheet.tsx`; cross-device sync, MCP token provisioning, and auto-sync of deletes/renames/profile/HR zones are tied to the signed-in user's account).
- **Implemented:**
  - **Cloudflare D1 Sync (`/api/sync`):** Incremental signature-based push (`POST`), pull (`GET`), single/batch/all deletion (`DELETE`), rename sync, and `hrZoneConfig` + `athleteProfile` persistence in `user_profiles`.
  - **Automatic Cloud Sync (`src/state/activitiesStore.ts`, `src/ui/mobile/MobileShell.tsx`):** Debounced auto-push (`1200ms`, serialized via `cloudPushInFlight`) whenever new runs are added/imported; auto-pull + push on Google sign-in, app open (>5 min), and periodic/resume (>10 min).
  - **Remote MCP (`/api/mcp`):** Per-user encrypted Bearer tokens (`mcp_token_enc` + rotation) and 6 tools: `list_activities`, `get_activity_details`, `get_training_load`, `get_fitness_summary`, `get_race_predictions`, `compare_runs`.
  - **Client UI (`CloudSyncPage.tsx`):** Verified setup guides for **ChatGPT (Web & Mobile)** (opening `chatgpt.com/plugins` in external browser on Android), **Claude.ai (Web)**, **Claude (Mobile)**, **Claude Desktop**, **Cursor**, **Antigravity / Windsurf**, and **VS Code**, unified **Sync Now**, and collapsed **Advanced** section (Custom Backend URL).
- **Pending / Enhancements:**
  - **ChatGPT App Directory / Claude Marketplace Publishing:** Add `/.well-known/openai-apps-challenge`, Privacy Policy & Terms pages, and complete OpenAI organization KYC/KYB verification.
  - Optional custom domain and cleanup of legacy `api/` Vercel stubs.

### D. Running Analytics, Stats & Shareable Cards
- **Implemented:**
  - Per-run **Splits & Grade-Adjusted Pace (GAP)**, **Heart Rate Zones** breakdown, **Cardiac Drift**, sliding-window **Best Efforts / PRs**, **Race Predictor**, **ACWR Training Load / Overtraining alerts**, and **Shareable Run Cards** (`RunCardSheet.tsx`).
- **Pending / Enhancements:**
  - Workout notes, RPE, and shoe/gear tagging.
  - Long-term fitness / VO2max trend charts.

### E. 3D Flyover Studio & Video Export
- **Implemented:**
  - **Globe Intro (`src/core/timeline/build.ts`, `Stage.tsx`, `Sidebar.tsx`):** Default `Globe` intro (`Area` vs `Globe` toggle) with a 4.0s sequence: `40°` West → East north-up spin with `10°` 3D tilt at `14,000,000 m`, followed by logarithmic zoom and delayed yaw into the run's chase orientation, using MapLibre `setProjection('globe')` and atmospheric `setSky(...)`.
  - **3D Building Path Occlusion (`src/core/map/route.ts`):** `route-3d`, `route-start`, and `route-finish` are inserted before `fill-extrusion` layers so 3D buildings naturally occlude the path behind/between them in Outdoor mode.
  - MapLibre 3D terrain flyover (`Outdoor` / `Satellite`), stabilized park-lap camera & post-clamp smoothing, customizable overlays & aspect ratios, client-side MP4 export (`mediabunny`), and **Saved Videos** library (`SavedVideosSheet.tsx`).
- **Pending / Future Enhancements (`docs/ROADMAP.md`):**
  - **Low/Mid-Zoom Tile Prefetching (`prefetchTiles.ts`):** Prefetch `z=1..12` tiles in addition to `z=13..14` so real-time preview stays crisp during the fast Globe zoom-in (MP4 export already waits for all tiles via `waitForIdle`).
  - **Background Music & Soundtracks:** Client-side audio muxing with preset tracks.
  - **Interactive Route Milestones:** Animated km/mi split callouts and peak/summit pauses during playback.
  - **Overlay & Media Editor:** Drag-and-drop HUD positioning, geotagged photo callouts, and start/end route trimming.

### F. Mobile UX, Header & Diagnostics
- **Implemented:**
  - **Unified Web & Mobile Shell (`App.tsx`, `mobile.css`):** `MobileShell` now renders on both mobile and desktop/laptop web (centered `720px` column on `>= 769px` viewports).
  - **Stats Tab Defaults (`StatsTab.tsx`):** Defaults to `All Time` and persists selected period tab across restarts.
  - **Header Share + Account Pill (`HeaderAccountButton.tsx`, `shareApp.ts`):** Share invite button left of Log in / Account across all 5 mobile tabs.
  - **Fixed Close Route Thumbnails (`RouteThumbnail.tsx`, `prefetchTiles.ts`):** Locked to `0.84` close framing; removed unused zoom selector.
  - **BottomSheet & Diagnostics (`BottomSheet.tsx`, `DevDiagnosticsSheet.tsx`):** Nested-scroll fix so scrolling **Recent Events** doesn't dismiss the sheet; Copy & Clear Logs icons with inline confirmation.

### G. Play Store Release & Closed Testing
- **Implemented:**
  - **`.aab` Bundle & Samsung Gating (`package.json`, `featureFlags.ts`):** `npm run android:bundle` builds the signed release `.aab` with `VITE_DISABLE_SAMSUNG_HEALTH=true` (hiding direct Samsung Health SDK connect until Samsung Partner approval), while `android:apk` and `android:release` keep Developer Mode Samsung Health enabled for friends.
  - **Account & Cloud Data Deletion (`worker/stridelens-api`, `authStore.ts`, `SettingsTab.tsx`, `public/privacy.html`):** `DELETE /api/auth/account` deployed to `https://stridelens-api.stridelens.workers.dev`, paired with **Settings → Delete My Account** (with optional local-runs deletion checkbox enabled by default) and `privacy.html#delete-account`.
  - **Play Store Graphics (`scripts/generate-feature-graphic.mjs`, `scripts/generate-playstore-screenshots.mjs`):** Generated `public/feature-graphic.png` (`1024×500`) and 4 `1080×1920` (9:16) store screenshots in `docs/screenshots/playstore/`.
  - **Closed Testing Live:** `com.stridelens.app` (**Stride Lens**) approved on Google Play Closed Testing (`v1.0` / `versionCode 1`), `12+` opted-in testers reached, and 14-day countdown active (`stridelens-testers@googlegroups.com`). `versionCode 2` (`1.0.1`) `.aab` & `.apk` built with folder import updates.
- **Pending:**
  - Complete the 14-day Closed Testing window and submit **Apply for production** on Google Play Console.
  - When releasing Live Run Tracking (`FOREGROUND_SERVICE_LOCATION`), complete Play Console's Foreground Service declaration + demo video.

---

## 2. Pending / Next Milestones

1. **Production Access:** Complete 14-day Closed Testing window and apply for Production on Google Play Console.
2. **Live Run Tracking:** Finish `RecordRunView`, Timeline FAB, and native Android `RunRecorderService` (`docs/LIVE_TRACKING_PLAN.md`).
3. **Future Enhancements:** Native Android Google One-Tap (`serverClientId`), ChatGPT App Directory domain verification (`/.well-known/openai-apps-challenge`), `z=1..12` preview tile prefetching, Samsung Health Partner approval, and `SHOW_EXTRA_PROVIDERS = true`.
