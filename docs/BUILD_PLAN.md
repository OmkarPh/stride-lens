# Stride Lens — Build Plan, Status & Roadmap

**Last Updated:** 2026-12-25  
**Platforms:** Web / PWA (Vite + React + TypeScript), Android (Capacitor 8)  
**Backend:** Cloudflare Workers + D1 (`worker/stridelens-api` at `https://stridelens-api.stridelens.workers.dev`)

---

## 1. Current Implementation Status

### A. Activity Ingestion & Provider Sync
- **Implemented:**
  - **File Parsers:** `.gpx`, `.fit` (`fit-file-parser`), and Samsung Health GDPR `.zip`/JSON archives.
  - **Garmin Personal API (`src/core/sync/garminPersonal.ts`):** Activity list + `.fit` stream downloads, API key expiry alerts, weight sync (`/weight-service/weight/range/{start}/{end}`), and configured HR zones sync (`/biometric-service/heartRateZones/v2`). *(Note: Garmin Personal API does not expose `height` or `birthDate`.)*
  - **Samsung Health Data SDK (`SamsungHealthPlugin.kt`, `src/core/sync/samsungSdk.ts`):** Batched exercise, GPS route, and HR sync, plus `USER_PROFILE` & `BODY_COMPOSITION` (`heightCm`, `weightKg`, `birthDate`).
  - **Health Connect & Strava (`HealthConnectPlugin.kt`, `healthConnect.ts`, `strava.ts`):** Implemented (including `READ_HEIGHT`/`READ_WEIGHT` and Strava athlete weight), currently hidden behind `SHOW_EXTRA_PROVIDERS = false` in `src/core/sync/featureFlags.ts` (`SHOW_SAMSUNG_HEALTH = true`).
  - **Automatic Provider & Cloud Sync (`src/ui/mobile/MobileShell.tsx`):** Incremental provider sync runs on app open (>5 min), every >10 min while visible, and on tab/app resume.
- **Pending / Enhancements:**
  - Enable `SHOW_EXTRA_PROVIDERS = true` when ready to expose Strava & Health Connect in release builds.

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
  - **Header Share + Account Pill (`HeaderAccountButton.tsx`, `shareApp.ts`):** Share invite button left of Log in / Account across all 5 mobile tabs.
  - **Fixed Close Route Thumbnails (`RouteThumbnail.tsx`, `prefetchTiles.ts`):** Locked to `0.84` close framing; removed unused zoom selector.
  - **BottomSheet & Diagnostics (`BottomSheet.tsx`, `DevDiagnosticsSheet.tsx`):** Nested-scroll fix so scrolling **Recent Events** doesn't dismiss the sheet; Copy & Clear Logs icons with inline confirmation.

### G. Play Store Release Prep
- **Implemented:**
  - **`.aab` Bundle & Samsung Gating (`package.json`, `featureFlags.ts`):** `npm run android:bundle` builds the signed release `.aab` with `VITE_DISABLE_SAMSUNG_HEALTH=true` (hiding direct Samsung Health SDK connect until Samsung Partner approval), while `android:apk` and `android:release` keep Developer Mode Samsung Health enabled for friends.
  - **Account & Cloud Data Deletion (`worker/stridelens-api`, `authStore.ts`, `SettingsTab.tsx`, `public/privacy.html`):** Added `DELETE /api/auth/account` (deletes `activities`, `user_profiles`, and `users` rows in D1), **Settings → Delete My Account** confirmation sheet, and `privacy.html#delete-account`.
  - **Feature Graphic Generator (`scripts/generate-feature-graphic.mjs`):** `npm run playstore:graphic` renders `public/feature-graphic.png` (`1024×500`, 24-bit RGB PNG) from `CONFIG` (headline, subtext, pills, and `docs/screenshots/`).
- **Pending:**
  - Deploy `worker/stridelens-api` (`npx wrangler deploy`) so `DELETE /api/auth/account` is live.
  - Remove unused `android.permission.health.READ_*` permissions in `AndroidManifest.xml` for v1 (or enable Health Connect and submit Play's declaration).
  - Once Play Console account verification completes: upload `.aab` + `public/feature-graphic.png` + `public/icon-512.png` + `docs/screenshots/*.jpeg` to **Closed testing** (`12+` testers × `14` continuous days) before applying for Production.

---

## 2. Pending Release / Checkpoint Tasks

1. **Worker & Bundle Release:** Deploy `worker/stridelens-api` (`npx wrangler deploy`), clean up unused Health Connect permissions in `AndroidManifest.xml` (if keeping `SHOW_EXTRA_PROVIDERS = false`), and run `npm run android:bundle` for Play Console + `npm run android:release` for friend APK sharing.
2. **Future Milestones:** Native Android Google One-Tap (`serverClientId`), ChatGPT App Directory domain verification (`/.well-known/openai-apps-challenge`), `z=1..12` preview tile prefetching, Samsung Health Partner approval, and `SHOW_EXTRA_PROVIDERS = true`.
