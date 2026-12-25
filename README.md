<p align="center">
  <img src="public/app-icon-animated.svg" width="100" height="100" alt="StrideLens Icon" style="border-radius: 22px; box-shadow: 0 4px 14px rgba(0,0,0,0.15);" />
</p>

<h1 align="center">StrideLens</h1>

<p align="center">
  MCP for AI agents, 3D run flyovers &amp; stats analysis for your runs — no membership needed.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Web%20%2F%20PWA%20%7C%20Android-FF5A1F?style=flat-square&logo=android&logoColor=white" alt="Platforms" />
  <img src="https://img.shields.io/badge/Stack-React%20%2B%20TypeScript%20%2B%20Capacitor%208-119EFF?style=flat-square&logo=capacitor&logoColor=white" alt="Cross-platform Stack" />
  <img src="https://img.shields.io/badge/MCP-ChatGPT%20%7C%20Claude%20%7C%20Cursor-10A37F?style=flat-square&logo=anthropic&logoColor=white" alt="MCP Support" />
  <img src="https://img.shields.io/badge/3D%20Map-MapLibre%20GL%205.6-396CB9?style=flat-square&logo=maplibre&logoColor=white" alt="MapLibre GL" />
  <img src="https://img.shields.io/badge/Backend-Cloudflare%20Workers%20%2B%20D1-F38020?style=flat-square&logo=cloudflareworkers&logoColor=white" alt="Cloudflare Workers + D1" />
  <img src="https://img.shields.io/badge/Membership-Free-2ED47A?style=flat-square&logo=githubsponsors&logoColor=white" alt="Free" />
</p>

| <img src="docs/screenshots/timeline.jpeg" alt="Timeline — activity feed" /> | <img src="docs/screenshots/flyover.jpeg" alt="3D Flyover — Globe intro & MapLibre 3D terrain with live telemetry HUD" /> | <img src="docs/screenshots/mcp.jpeg" alt="Cloud Sync & Remote MCP — AI assistant setup for ChatGPT, Claude & editors" /> |
| :---: | :---: | :---: |
| <sub>📋 **Activity Timeline**</sub> | <sub>🌍 **3D Flyover**</sub> | <sub>🤖 **MCP**</sub> |

<table align="center">
  <tr>
    <td align="center"><video src="https://github.com/user-attachments/assets/4c75b416-24bd-4aca-b5f7-dd5c0d9ef6e0" width="260" controls></video></td>
    <td align="center"><video src="https://github.com/user-attachments/assets/f2aa0000-1017-4903-b610-1715e8cdaf3d" width="260" controls></video></td>
  </tr>
</table>

Powered by MapLibre GL JS 3D globe &amp; terrain, Esri World Imagery &amp; OpenFreeMap, Mapterhorn &amp; AWS Terrarium DEM tiles, client-side WebCodecs + Mediabunny MP4 export, and a Cloudflare Workers + D1 Remote MCP backend.

## Features

- 🤖 **Remote MCP for AI Agents:** Connect your synced runs, splits, HR zones, and athlete profile directly to **ChatGPT**, **Claude** (Web, Mobile, Desktop), **Cursor**, **VS Code**, and **Antigravity / Windsurf**.
- 🌍 **Globe Intro &amp; 3D Flyovers:** Starts with a north-up Earth spin before zooming into a Strava-style 3D chase flight (`Outdoor` with 3D building occlusion or `Satellite`).
- ⏱️ **Telemetry Overlays (HUD):** Smoothed pace, distance, elevation profile sparkline, grade, heart rate, and elapsed time.
- 📊 **Deep Running Stats &amp; Run Health:** Kilometre splits, Grade-Adjusted Pace (GAP), HR zones, Cardiac Drift, Best Efforts / PRs, Race Time Predictor, ACWR training load, and shareable run cards.
- 🔄 **Multi-Source Sync &amp; Imports:** Sync from **Garmin Personal API** and **Samsung Health Data SDK** (Android), or import `.gpx`, `.fit`, and Samsung `.zip` files.
- 🎬 **Frame-Exact MP4 Export:** 1080p / 720p 30 fps client-side WebCodecs H.264 export with Saved Videos library.
- ☁️ **Optional Google Sign-In &amp; Cloud Sync:** Local-first by default; sign in with Google for automatic cross-device D1 sync and per-user MCP access.
- 🌓 **Dark &amp; Light Mode:** Modern dark/light UI with automatic system preference detection.

## Quick Start

```sh
npm install        # install dependencies
npm run dev        # start local dev server at http://localhost:5173
npm test           # run vitest test suite
npm run build      # typecheck + production build
```

*Requires a Chromium-based browser (Chrome, Edge, Brave, Arc) supporting WebCodecs H.264 encode for video export.*

## Running on Mobile (Android Dev)

### Prerequisite: Samsung Health Data SDK (`.aar`)

The Samsung Health Data SDK binary is gitignored (`android/app/libs/*.aar`) and must be placed locally before building Android:

1. Download the **Samsung Health Data SDK v1.1.0** (`samsung-health-data-sdk-1.1.0.zip`) from Samsung Developers:
   https://developer.samsung.com/health/data/overview.html
2. Unzip the archive and copy the `.aar` into `android/app/libs/`:
   ```sh
   mkdir -p android/app/libs
   cp /path/to/1.1.0/libs/samsung-health-data-api-1.1.0.aar android/app/libs/
   ```
3. *(For local testing without Samsung partner approval)* Enable **Developer Mode** in the Samsung Health app on your phone:
   https://developer.samsung.com/health/data/guide/developer-mode.html

With an Android device connected via USB (USB debugging enabled):

```sh
# 1. Build web bundle, sync Capacitor Android project, and compile debug APK
npm run android:apk

# 2. Install (or update) and launch the debug APK on the connected device
export PATH="$HOME/Library/Android/sdk/platform-tools:$PATH"
adb install -r android/app/build/outputs/apk/debug/app-debug.apk && adb shell am start -n com.stridelens.app/.MainActivity
```

Other useful commands while developing:

```sh
adb devices             # verify connected device ID
npm run android:sync    # build web + sync assets to android/ without Gradle build
npx cap open android    # open android/ in Android Studio
```

## Android Beta Release APK (Signed)

Android requires every installable release APK to be signed. Using a consistent release keystore lets friends install updates over previous betas without uninstalling, and avoids debug-certificate warnings.

### 1. One-time: generate a release keystore & config

```sh
keytool -genkeypair -v \
  -keystore android/stridelens-release.keystore \
  -alias stridelens \
  -keyalg RSA -keysize 2048 -validity 10000
```

Create `android/keystore.properties` (already gitignored):

```properties
storeFile=../stridelens-release.keystore
storePassword=YOUR_KEYSTORE_PASSWORD
keyAlias=stridelens
keyPassword=YOUR_KEY_PASSWORD
```

### 2. Build the signed release APK

```sh
npm run android:release
```

The signed APK is output at:

```text
android/app/build/outputs/apk/release/app-release.apk
```

To install (or update) and launch the signed release APK on a USB-connected phone:

```sh
export PATH="$HOME/Library/Android/sdk/platform-tools:$PATH"
adb install -r android/app/build/outputs/apk/release/app-release.apk && adb shell am start -n com.stridelens.app/.MainActivity
```

*(If switching from a debug-signed build to a release-signed build on the same phone, uninstall the debug app first with `adb uninstall com.stridelens.app`, or signatures will mismatch.)*

To verify the signature on the generated APK:

```sh
/Users/$USER/Library/Android/sdk/build-tools/$(ls /Users/$USER/Library/Android/sdk/build-tools | tail -n 1)/apksigner verify --print-certs android/app/build/outputs/apk/release/app-release.apk
```

> **Note on sideloading & Play Protect:** Signing with your own keystore makes the APK properly signed and updatable, but Android devices will still prompt friends once to allow **"Install unknown apps"** (e.g., from WhatsApp/Drive/Files) and Play Protect may ask to scan a new sideloaded app. For Play Store distribution, run `npm run android:bundle` (`android/app/build/outputs/bundle/release/app-release.aab`) and upload to **Google Play Console → Closed / Internal testing**.

### 3. Automated GitHub Release APKs (CI)

Tagging a release (`v*`, e.g., `git tag v0.1.0 && git push origin v0.1.0`) or manually triggering **Release Android APK** in GitHub Actions builds, signs, and attaches the APK to a GitHub Release automatically via [`.github/workflows/release-apk.yml`](.github/workflows/release-apk.yml).

Add these 4 repository secrets in **GitHub → Settings → Secrets and variables → Actions** for signed release APKs (if omitted, CI falls back to an unsigned debug APK):

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `base64 -i android/stridelens-release.keystore \| tr -d '\n'` |
| `ANDROID_KEYSTORE_PASSWORD` | Your keystore password |
| `ANDROID_KEY_ALIAS` | `stridelens` |
| `ANDROID_KEY_PASSWORD` | Your key password |

## Fitness Data Providers — Research & Implementation Status

| Provider | Status | Platforms | Auth / Mechanism | Notes & Findings |
| --- | --- | --- | --- | --- |
| **Garmin Connect** | **Active** | PWA + Android APK | Garmin Personal API Key (JWT) | Syncs activities & `.FIT` files directly via `garminPersonal.ts` (CORS-friendly on both web/PWA and native Android). |
| **Samsung Health** | **Active** (APKs & PWA) | Android APK (SDK) / PWA (ZIP) | Samsung Health Data SDK 1.1.0 | Reads `DataTypes.EXERCISE` + `ExerciseLocation` + `ExerciseLog` on-device via `SamsungHealthPlugin.kt` (requires **Developer Mode** in Samsung Health until partner approval; disabled in Play Store `android:bundle` `.aab` builds, while `.zip` import works everywhere). |
| **Strava** | Implemented (Hidden) | PWA + Android APK | OAuth 2.0 + Worker proxy | Code in `src/core/sync/strava.ts`, gated behind `SHOW_EXTRA_PROVIDERS = false` in `featureFlags.ts`. Single-player mode works with own Strava API app; public multi-user requires Strava approval. |
| **Google Health Connect** | Removed (v1) | — | — | Removed from v1 builds for clean Play Store submission (recoverable from git history when ready to ship with Play's Health Connect declaration). |
| **Fitbit (Google Health API)** | Not implemented | PWA + Android APK | Google OAuth 2.0 (`health.googleapis.com`) | Legacy Fitbit Web API (`api.fitbit.com`) is deprecated/shut down. Replacement **Google Health API** supports TCX GPS export (`exportExerciseTcx`), is self-service for ≤100 test users, and requires OAuth verification + CASA security assessment for >100 public users. |
| **Amazfit (Zepp Health)** | Not implemented | — | None available | No public cloud REST API or OAuth for reading workouts/GPS; Zepp OS SDK is watch-only. Users can manually export GPX/FIT/TCX from Zepp or sync via Strava. |
| **Intervals.icu** | Dropped | — | — | Considered as a bridge for Samsung Health, but dropped because it requires users to install/configure an extra third-party sync app (e.g. Health Sync). |

## Using It

Open a `.gpx` file (or drag and drop one anywhere on the window), or select a preloaded sample route. In the sidebar you can customize:
- **Format:** 9:16 (Stories/Reels/Shorts), 16:9 (Landscape), 1:1 (Square), 4:5 (Feed).
- **Video duration:** Default 29 s (10–90 s with 1 s precision).
- **Timing:** Steady (distance-paced) vs. Real pace (time-paced).
- **Camera & Map:** Globe vs. Area intro, Satellite vs. Outdoor vector map (with 3D building path occlusion), Cinematic vs. Chase camera, Tilt angle, Distance scale (default 1.10×), and Terrain exaggeration.
- **Overlays:** Title, visible stat cards (up to 6), elevation profile toggle, units (metric/imperial), font, card background opacity, and 8 accent color themes.

Click **Export** to render a Full HD MP4 video with a 3-second overview outro showing your final activity stats.

## Documentation

- [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md): Current implementation status, Play Store release prep, and roadmap.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): Data flow, pipeline architecture, and module map.
- [docs/DECISIONS.md](docs/DECISIONS.md): Architectural decisions and rationale (`D1`–`D24`).
- [docs/THEME.md](docs/THEME.md): Color theme tokens, dark/light mode specs, and icon asset guide.
- [docs/ROADMAP.md](docs/ROADMAP.md): Product roadmap, music/soundtrack presets, and Strava comparison.
- [docs/BUGS.md](docs/BUGS.md): Bug post-mortems, root causes, and resolved fixes (`B1`–`B18`).
- [`StrideLens — build plan.html`](<StrideLens — build plan.html>): The original product specification and interactive design plan.

## Samples

`public/samples/` contains public trail and coast routes (WTFPL) and `personal/` activities. Personal tracks include exact GPS coordinates; see [D19](docs/DECISIONS.md#d19) before publishing.
