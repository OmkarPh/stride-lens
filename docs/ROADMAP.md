# Product Roadmap & Future Features

This document captures prioritized enhancements, technical architecture plans, and competitive analysis against fitness platforms like Strava.

---

## ⭐️ Top Priority: Activity Timeline & Fitness Provider Sync

Transform GPX Flyover from a single-file drop tool into a **personal activity hub**: athletes connect their fitness accounts once, browse all their runs in a rich chronological timeline (like Strava), view route previews and key stats, and generate a 3D flyover video with one click.

```
┌────────────────────────────────────────────────────────────────────────┐
│                        FITNESS PROVIDERS                               │
│                                                                        │
│   ┌──────────────┐       ┌──────────────────┐       ┌──────────────┐   │
│   │  Strava API  │       │  Samsung Health  │       │    Garmin    │   │
│   │ (OAuth 2.0)  │       │ (Strava / Export)│       │(Strava / FIT)│   │
│   └──────┬───────┘       └────────┬─────────┘       └──────┬───────┘   │
└──────────┼────────────────────────┼────────────────────────┼───────────┘
           ▼                        ▼                        ▼
┌────────────────────────────────────────────────────────────────────────┐
│                   LOCAL-FIRST ACTIVITY SYNC ENGINE                     │
│                                                                        │
│   • Token manager (OAuth PKCE / lightweight proxy)                     │
│   • Activity indexer & streams normalizer → RawArrays                  │
│   • IndexedDB storage (`flyover:activities`) - 100% private & offline  │
└──────────────────────────────────┬─────────────────────────────────────┘
                                   ▼
┌────────────────────────────────────────────────────────────────────────┐
│                      TIMELINE FEED (HOME PAGE)                         │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ 🏃 Morning Trail Run                [Strava]   Yesterday, 7:15 AM│  │
│  │ 🗺️ [ Mini Polyline Thumbnail ]                                   │  │
│  │ 📏 10.42 km    ⏱️ 52:14 (5:01/km)    ⛰️ +284 m    ❤️ 158 bpm     │  │
│  │                                          [ Generate Flyover 🎬 ] │  │
│  └──────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

### 1. Fitness Provider Integration Strategy

#### A. Strava (Native OAuth 2.0 REST API)
* **Status:** Most open, standardized, and developer-friendly fitness API.
* **Capabilities:**
  * `GET /athlete/activities`: Fetches chronological run/ride feed with summary polylines, timestamps, distance, time, elevation, and average pace.
  * `GET /activities/{id}/streams`: Fetches high-resolution streams (`latlng`, `altitude`, `time`, `distance`, `heartrate`, `velocity_smooth`) that convert directly into our internal `RawArrays` without needing GPX serialization.
* **Architecture:** OAuth 2.0 with PKCE or a lightweight proxy (Cloudflare Worker / Vercel Serverless) for client secret token exchange; tokens and activity cache stored securely in IndexedDB on the user's browser.

#### B. Samsung Health
* **Status:** Samsung does not offer a public Cloud REST API for third-party web apps (its SDK is local Android-only).
* **Supported Sync Paths:**
  1. **Strava Auto-Bridge (Zero setup):** Samsung Health has a native 1-click toggle in the mobile app (*Settings > Connected Services > Strava*). Every Galaxy Watch workout syncs automatically to Strava, which immediately flows into our timeline.
  2. **Direct GPX Export:** Samsung Health allows exporting any workout as a `.gpx` file (*Workout > 3 dots > Export to GPX*).
  3. **Bulk JSON/ZIP Importer:** Client-side parser for Samsung Health's *"Download Personal Data"* GDPR archive, extracting coordinates and heart rate directly from raw workout JSON.
  4. **Health Connect (Future Mobile Native):** When packaged as an Android app via Capacitor, sync directly with Samsung Health via Google Health Connect.

#### C. Garmin Connect
* **Supported Sync Paths:**
  1. **Strava Auto-Bridge:** Most Garmin users already sync automatically to Strava via Garmin Connect.
  2. **Garmin FIT / GPX Importer:** Drag-and-drop support for `.fit` files directly from Garmin watches or Garmin Connect web exports (via client-side `fit-decoder`).
  3. **Garmin Health API:** Direct enterprise OAuth sync for developer accounts.

---

### 2. Timeline UI & User Experience

When opening GPX Flyover without an active video loaded, the Home View displays a **Timeline Activity Feed**:

1. **Provider Connect Bar:** One-click connect buttons ("Connect Strava", "Import Samsung Health", "Connect Garmin") with status pills ("● Connected as Omkar").
2. **Activity Cards:**
   * **Route Preview:** Fast 2D Canvas / SVG polyline thumbnail of the run.
   * **Run Header:** Title, sport icon (Run, Trail Run, Ride, Hike), date, and provider badge.
   * **Telemetry Highlights:** Distance (km/mi), moving time, average pace, elevation gain, and average heart rate.
   * **Instant Action:** Primary **[ Generate Flyover 🎬 ]** button that:
     1. Fetches detailed streams for that activity.
     2. Instantly plans the 3D camera flight and terrain.
     3. Transitions straight into the interactive 3D stage ready for playback or export.
3. **Filter & Search:** Filter by date range, sport type (Running, Cycling, Hiking), minimum distance, or connected provider.
4. **Fallback:** The drag-and-drop GPX zone remains prominently available for offline files.

---

### 3. Implementation Plan & Milestones

| Phase | Milestone | Scope & Deliverables |
|---|---|---|
| **Phase 1** | **Activity Store & Local Database** | Design `ActivitySummary` and `ActivityStream` schemas. Create `flyover:activities` IndexedDB store for caching synced workouts locally. |
| **Phase 2** | **Timeline Feed UI** | Build the Home Timeline component with polyline thumbnails, stat chips, and "Generate Flyover" triggers replacing the blank empty state. |
| **Phase 3** | **Strava OAuth & Sync** | Implement Strava OAuth 2.0 flow, token refresh, and background feed sync (`/athlete/activities` + `/activities/{id}/streams`). |
| **Phase 4** | **Samsung Health & Garmin Importers** | Add client-side `.fit` parser and Samsung Health JSON/ZIP parser for direct file drag-and-drop into the timeline. |
| **Phase 5** | **Sync Filters & Search** | Add date filtering, distance thresholds, and multi-provider tagging. |

---

## 🎵 2. Background Music & Soundtracks (Planned)

### Competitive Analysis: Strava Flyover vs. GPX Flyover
* **Does Strava have native music?**
  **No.** Strava's built-in 3D Flyover feature generates completely **silent video**. When athletes share Strava flyovers to social media (Instagram Stories, TikTok, YouTube Shorts), they must manually screen-record the playback and add music using external video editors (CapCut, InShot) or in-app social media audio pickers.
* **GPX Flyover Opportunity:**
  Native, client-side soundtrack embedding into the exported MP4 file. Users can export a ready-to-post video with synced audio right from the browser—no third-party editor required.

### Curated Preset Soundtracks

| Preset Name | Genre & Mood | BPM / Energy | Best Suited For |
|---|---|---|---|
| **Subway Sprint** | Upbeat Arcade / Funky Breakbeat | ~140–165 BPM | Fast 5K/10K road runs, tempo workouts, city routes |
| **Epic Ridge** | Cinematic Drone / Orchestral Swell | Dynamic build | Alpine trail ultras, mountain peak ascents, dramatic terrain |
| **Lo-Fi Sunset** | Chillhop / Dusty Boom-Bap | ~80–90 BPM | Easy recovery runs, golden hour strolls, relaxed rides |
| **Neon Cadence** | Synthwave / 80s Arpeggiator | ~120–135 BPM | Night runs, urban marathons, tech/futuristic aesthetic |
| **Gravel Wander** | Uplifting Acoustic / Indie Folk | Warm & Driving | Trail runs, forest gravel grinders, bikepacking |
| **Heartbeat & Wind**| Minimal Atmospheric SFX | Natural rhythm | Immersive outdoor flight with subtle ambient mountain breeze |

---

## 📍 3. Interactive Route Milestones & Splits
* **Kilometer / Mile Splits:** Pop-up milestone cards displaying split times as the runner passes each km/mi mark.
* **Peak & Summit Callouts:** Camera pause or slow-orbit around peak elevation points or user-designated POIs.
* **Segment Highlights:** Visual flair when crossing key uphill segments.

---

## 🎨 4. Interactive Overlay & Media Editor
* **Drag-and-Drop HUD Editor:** Reposition stat cards anywhere on the video stage.
* **Geotagged Photo Integration:** Extract timestamps/coordinates from photos taken during the run and show picture-in-picture callouts along the route.
* **Start/End Trimming:** Trim sliders to cut unwanted GPS drift before/after the workout.
