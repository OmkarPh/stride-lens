# Future Features & Roadmap

This document captures planned enhancements, user-requested capabilities, and comparative analysis against fitness platforms like Strava.

---

## 1. Background Music & Soundtracks (Planned)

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

### Additional Audio Capabilities
- **Custom Audio Upload:** Let the user drop their own `.mp3`, `.m4a`, or `.wav` track.
- **Audio Trimming & Timing:** Sync music drop or beat to the run start (transitioning after the 2 s sky intro) and fade out over the 3 s outro.
- **Client-Side Muxing:** Mediabunny already handles video muxing; its audio pipeline supports AAC audio track encapsulation directly into the MP4 container without server round-trips.

---

## 2. Interactive Overlay & Stats Editor
- Drag-and-drop HUD card repositioning on the stage canvas.
- Custom stat card creation (power meters, cadence, temperature).
- Splits & Lap Markers: Milestone popup cards as the runner hits each kilometer/mile mark.

---

## 3. Photo & Waypoint Milestones
- Injecting geotagged activity photos along the route.
- Camera pause/orbit around key summit landmarks or segment PRs.
