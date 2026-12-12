# Stride Lens — Build Plan, Status & Roadmap

**Last Updated:** 2026-12-12  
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
- **Pending / Enhancements:**
  - Enable `SHOW_EXTRA_PROVIDERS = true` when ready to expose Strava & Health Connect in release builds.
  - Automatic background/on-launch provider sync (currently triggered manually).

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
  - **Remote MCP (`/api/mcp`):** Per-user encrypted Bearer tokens (`mcp_token_enc` + rotation) and 6 tools: `list_activities`, `get_activity_details`, `get_training_load`, `get_fitness_summary`, `get_race_predictions`, `compare_runs`.
  - **Client UI (`CloudSyncPage.tsx`):** AI client setup cards (Claude, ChatGPT, etc.), unified **Sync Now**, and collapsed **Advanced** section (Custom Backend URL).
- **Pending / Enhancements:**
  - Automatic background activity push after new imports/syncs (deletes, renames, profile, and HR zones already auto-sync; full activity push currently uses **Sync Now**).
  - Optional custom domain and cleanup of legacy `api/` Vercel stubs.

### D. Running Analytics, Stats & Shareable Cards
- **Implemented:**
  - Per-run **Splits & Grade-Adjusted Pace (GAP)**, **Heart Rate Zones** breakdown, **Cardiac Drift**, sliding-window **Best Efforts / PRs**, **Race Predictor**, **ACWR Training Load / Overtraining alerts**, and **Shareable Run Cards** (`RunCardSheet.tsx`).
- **Pending / Enhancements:**
  - Workout notes, RPE, and shoe/gear tagging.
  - Long-term fitness / VO2max trend charts.

### E. 3D Flyover Studio & Video Export
- **Implemented:**
  - MapLibre 3D terrain flyover (`Outdoor` / `Satellite`), stabilized park-lap camera & post-clamp smoothing, customizable overlays & aspect ratios, client-side MP4 export (`mediabunny`), and **Saved Videos** library (`SavedVideosSheet.tsx`).
- **Pending / Future Enhancements (`docs/ROADMAP.md`):**
  - **Background Music & Soundtracks:** Client-side audio muxing with preset tracks.
  - **Interactive Route Milestones:** Animated km/mi split callouts and peak/summit pauses during playback.
  - **Overlay & Media Editor:** Drag-and-drop HUD positioning, geotagged photo callouts, and start/end route trimming.

### F. Mobile UX, Header & Diagnostics
- **Implemented:**
  - **Header Share + Account Pill (`HeaderAccountButton.tsx`, `shareApp.ts`):** Share invite button left of Log in / Account across all 5 mobile tabs.
  - **Fixed Close Route Thumbnails (`RouteThumbnail.tsx`, `prefetchTiles.ts`):** Locked to `0.84` close framing; removed unused zoom selector.
  - **BottomSheet & Diagnostics (`BottomSheet.tsx`, `DevDiagnosticsSheet.tsx`):** Nested-scroll fix so scrolling **Recent Events** doesn't dismiss the sheet; Copy & Clear Logs icons with inline confirmation.

---

## 2. Pending Release / Checkpoint Tasks

1. **Android APK Verification:** Run `JAVA_HOME=/Library/Java/JavaVirtualMachines/jdk-21.jdk/Contents/Home ./android/gradlew -p android installDebug && adb shell monkey -p com.stridelens.app -c android.intent.category.LAUNCHER 1` to test the latest local changes (header Share icon, fixed Close thumbnails, Google-only `AuthSheet`) on device.
2. **Git Checkpoint:** Commit and push the current uncommitted batch (`HeaderAccountButton.tsx`, `shareApp.ts`, `RouteThumbnail.tsx`, `prefetchTiles.ts`, `TimelineTab.tsx`, `SettingsTab.tsx`, `activitiesStore.ts`, `logger.ts`, `AuthSheet.tsx`, `docs/AUTH_PLAN.md`, `docs/BUILD_PLAN.md`) once verified.
