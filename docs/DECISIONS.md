# Design decisions

Each entry records **what** we do, **why**, and **what we tried or rejected**. Code that depends on a
decision links back here with a comment like `// D8`. When you change one of these, update its entry
rather than adding a contradicting one. Mark superseded text as such.

Index: [D1 Pure frames](#d1) · [D2 Stack](#d2) · [D3 Resampling](#d3) · [D4 Elevation source](#d4) ·
[D5 Untimed routes](#d5) · [D6 Chase camera](#d6) · [D7 Half-size map](#d7) · [D8 Route progress](#d8) ·
[D9 Export loop](#d9) · [D10 Canvas overlays](#d10) · [D11 Dot as layer](#d11) · [D12 Intro/outro](#d12) ·
[D13 Auto exaggeration](#d13) · [D14 Display pace](#d14) · [D15 Stop detection](#d15) ·
[D16 Line of sight](#d16) · [D17 State & prefs](#d17) · [D18 Worker split](#d18) · [D19 Samples & privacy](#d19) ·
[D20 Activity names](#d20) · [D21 Stat definitions](#d21) · [D22 Satellite look](#d22) · [D23 Terrain source](#d23) · [D24 Sky & fog](#d24) ·
[D25 Camera modes: Cinematic vs Chase](#d25) · [D26 Strava-style overlay layout & auto elevation profile](#d26)

> **App-level, Auth, Sync & Release Decisions:** See [BUILD_PLAN.md](BUILD_PLAN.md), [AUTH_PLAN.md](AUTH_PLAN.md), [MCP_SYNC_PLAN.md](MCP_SYNC_PLAN.md), [PROVIDER_SYNC_PLAN.md](PROVIDER_SYNC_PLAN.md), and [LIVE_TRACKING_PLAN.md](LIVE_TRACKING_PLAN.md).

---

<a id="d1"></a>
## D1. Every frame is a pure function of its frame index

- **What:** `buildTimeline` precomputes a `FrameState` for every video frame: camera position and
  target, dot position, route progress and stats. Preview and export only *apply* frames.
- **Why:** the export must match the preview exactly, and export runs slower than real time (it waits
  for tiles). Nothing may depend on wall-clock time, previous frames or animation easing. MapLibre
  `easeTo`/`flyTo` are never used, only `jumpTo` (`applyFrame.ts`).
- **Consequence:** any "held" or "smoothed" display value must be derived from the frame index. For
  example, the 2 Hz pace hold samples frame `k − k % 15`, not "last displayed value" ([D14](#d14)).

<a id="d2"></a>
## D2. Stack: browser only, free tile sources, WebCodecs

- MapLibre GL JS 5 with the OpenFreeMap "liberty" vector style. No API key; tiles are cacheable for years.
- Terrain: Mapterhorn Terrarium tiles, with AWS `elevation-tiles-prod` as the fallback ([D23](#d23)).
  MapLibre and our own planning sampler use the same source.
- Satellite: Esri World Imagery (`server.arcgisonline.com/.../tile/{z}/{y}/{x}`), maxzoom 19 (sub-metre resolution worldwide).
  CORS was verified to work (`Access-Control-Allow-Origin: *`), which is required because the canvas is read back for export ([D22](#d22)).
  (Formerly EOX Sentinel-2 cloudless, replaced due to z14 blurriness).
- Encoding: WebCodecs H.264 through Mediabunny (`CanvasSource` → MP4 `BufferTarget`, `fastStart: 'in-memory'`).
- Fonts are bundled with `@fontsource/*` (Inter, Archivo, Oswald). Canvas text needs the fonts loaded
  before drawing, and there's no CDN dependency at export time.
- Attribution required by OSM, OpenMapTiles, Mapterhorn, and Esri is drawn concisely into the video by the overlay renderer
  (`© OpenStreetMap · © OpenMapTiles · © Mapterhorn` in vector, `© OpenStreetMap · © Mapterhorn · © Esri, Maxar` in satellite).
  This keeps the font crisp and legible without aggressive shrinking. The MapLibre DOM attribution control is disabled.

<a id="d3"></a>
## D3. Resample tracks onto a uniform grid; distance from raw points

- **What:** after cleaning, tracks are resampled every 1 s (timed) or every 10 m (untimed), and every
  stat array shares that index.
- **Why:** smoothing windows and stats become simple index windows, and frame → sample lookup is a
  `fractionalIndex` on a monotonic array.
- **Distance:** `dist` is the raw point-to-point cumulative distance, interpolated, *not* recomputed
  from the smoothed positions. Smoothing cuts the corners of switchbacks: the Squamish loop read 11.6 km
  instead of 12.7 km ([B5](BUGS.md#b5)).
- **Smoothing:** positions get a light 3-sample moving average. Elevation gets median-5 plus MA-15
  (MA-5 untimed). All filters are centered, so they're zero-phase and add no lag.

<a id="d4"></a>
## D4. Elevation: trust GPX unless it disagrees with the DEM

- GPX elevation is used if it's present and has no jumps over 100 m between points.
- It's then compared with the DEM at about 200 points. If the median offset is over 40 m, we use DEM
  elevation instead. This catches ellipsoid heights and bad barometers: the Chennai run reported
  −112 m at sea level ([B9](BUGS.md#b9)).
- `Track.elevationSource` records the choice, and the Sidebar shows "elevation from terrain data".

<a id="d5"></a>
## D5. Untimed routes get synthetic time from a planned pace

- Planned routes (no `<time>`) get timestamps from `plannedPaceSecPerKm` (default 6:00/km, slider in
  the Sidebar, shown only for untimed tracks).
- The pace/speed/time cards are labelled "· PLAN" so assumed numbers never look measured.
- Changing the pace reloads the track (time is baked in during `buildTrack`). Other settings only replan.
- Possible improvement: grade-adjusted pace (Tobler/Naismith) instead of a constant pace.

<a id="d6"></a>
## D6. Chase camera: calm path, look-ahead heading, clearance-only lift

All in `buildTimeline` (`src/core/timeline/build.ts`):

- **Calm path:** the route is resampled every 25 m and smoothed twice with a moving average of
  clamp(3% of length, 200–1500 m). The camera follows this path, not the jittery track.
- **Heading:** toward the path point 400 m ahead (or from 400 m behind near the end), unwrapped, then
  passed twice through a zero-phase exponential filter (~0.9 s). This avoids camera swings on switchbacks.
- **Target:** the dot blended 70/30 with the point 150 m ahead, so the runner sits slightly low in frame.
  The target altitude is the DEM × exaggeration (rendered height).
- **Distance:** `D = clamp(bbox diagonal × 0.25, 1200, 4000) × distanceScale`. The camera sits `D·sin(pitch)`
  behind and `D·cos(pitch)` above the smoothed target height.
- **Altitude:** baseline = smoothed target height + `D·cos(pitch)`. Only the *extra* lift needed (terrain
  clearance of 150 m under the camera, plus line of sight, see [D16](#d16)) is passed through a ±1.5 s
  running max and two moving averages. The camera therefore rises before a ridge instead of popping up.
  *Rejected:* smoothing the full altitude. It raised the whole flight and flattened the tilt to about
  50° ([B6](BUGS.md#b6)).
- **MapLibre:** `centerClampedToGround: false` and `calculateCameraOptionsFromTo(camera, alt, target, tAlt)`
  give exact camera placement. MapLibre's default clamps the centre to the terrain surface, which
  fights the planner.

<a id="d7"></a>
## D7. The map renders at half the output size in CSS pixels

- **What:** `MAP_CSS_SCALE = 0.5`. A 1080×1920 video uses a 540×960 CSS-pixel map with
  `pixelRatio 2`. The preview CSS-scales that element to fit and sets `pixelRatio = scale × dpr`.
- **Why:** MapLibre picks tile zoom by CSS size. Half size means one zoom level lower, so about 4× fewer
  tiles per frame (faster export, less network). Labels and line widths also stay legible when the video
  is watched on a phone. At full CSS size, labels were tiny.
- Export sets `pixelRatio = preset.scale / MAP_CSS_SCALE` (2 for 1080p, 1.33 for 720p) and restores it afterwards.

<a id="d8"></a>
## D8. Route progress = segmented features + feature-state (not `line-gradient`)

- **What:** `setRoute` splits the route into K ≤ 3000 equal-distance LineString features (about 8 m
  each, `id = k`). The "done" layer's opacity is `feature-state.done`. `setRouteProgress` only touches
  segments whose state changed.
- **Why:** the first version animated `line-gradient` with `setPaintProperty` each frame. That forces
  MapLibre to rebuild line buckets, costing **about 300 ms per frame** during export ([B12](BUGS.md#b12)).
  Feature-state only updates paint data. Export went to about 14 ms per frame.
- Layers, bottom to top: `route-casing` (dark blur), `route-ahead` (white), `route-done` (accent), `dot-halo`, `dot`.
- Line widths stay bold so the path reads clearly on satellite and in export: casing 18 / ahead 9 /
  done 13 (px). Start/finish markers and the runner dot are sized to match.

<a id="d9"></a>
## D9. Export reuses the warm preview map

- **What:** `ExportDialog` takes the live map from `previewMap.ts`, raises its pixel ratio ([D7](#d7)) and
  runs `exportVideo`. The Stage render loop pauses while `exporting` is true.
- **Warm-up:** first visits every 15th frame and waits for `idle`, so tiles are cached (the first 20% of
  the progress bar). Then, per frame: `applyFrame` → `waitForIdle` (10 s timeout, so a missing tile
  never hangs export) → draw map canvas → draw overlays → `video.add`.
- **Why not an offscreen map:** a fresh map starts with a cold tile cache and pays the style, sprite and
  glyph load again. Reuse cut warm-up to about 2 s.
- **Result:** a 25 s 1080p export takes about 13 s (warm-up 2.3 s + about 14 ms per frame), down from about 3.5 min.
- `preserveDrawingBuffer: true` is required so `drawImage(map.getCanvas())` reads a complete frame.

<a id="d10"></a>
## D10. Overlays are drawn on a canvas, not with DOM/CSS

- The same `drawOverlays(ctx, …)` paints the preview overlay canvas and each export frame, so what
  you see is what you export.
- Numbers use fixed-width digit layout (`drawTabular`) so cards don't jitter as values change. `fitFont`
  shrinks text to fit cards. The elevation profile `Path2D` is cached per track and size.
- Auto layout (`placeWidgets`): portrait puts 3 columns of cards plus the profile at the bottom;
  landscape puts up to 4 per row with the profile on the right. A drag/resize editor is a later phase.

<a id="d11"></a>
## D11. The moving dot is a GeoJSON circle layer, not `maplibregl.Marker`

DOM markers aren't part of the WebGL canvas, so they'd be missing from the exported video.

<a id="d12"></a>
## D12. Intro and outro: overview shots

- 2 s intro and 3 s outro (`INTRO_S`, `OUTRO_S`).
- The overview camera is at 45° pitch, at `D0 = max(1.6·D, 1.05·extent / (2·tan(vfov/2)·min(1, aspect)))`,
  so the whole route fits the narrow side of the frame.
- The intro eases (cubic) from the overview into the chase camera. The outro eases back out while
  orbiting 30°.
- *Superseded:* `fitBounds` and then `cameraForBounds − 0.7 zoom`. Pitched bounds fitting either sat too
  close or about 11 km out, with the route invisible ([B4](BUGS.md#b4), [B7](BUGS.md#b7)).

<a id="d13"></a>
## D13. Auto terrain exaggeration

Relief under 80 m → 2×; under 300 m → 1.6×; otherwise 1.3×. Flat routes need more to read as 3D; hilly
routes need less, or slopes hide the route ([D16](#d16)). The user can override with 1–3× (slider).

<a id="d14"></a>
## D14. Pace and speed cards show smoothed, video-scaled, 2 Hz values

GPS pace changes by 30–60 s/km from second to second, and a 25 s video skips several seconds of
activity per frame, so a raw pace card flickers every frame.

1. **`Track.paceSpeed`** (`displaySpeed` in `pipeline.ts`): distance over *moving* time across a centered
   window of ±200 m (at least ±20 s), then an MA-31. Distance accumulated during stops (GPS drift) is
   excluded. During a stop the value is 0 and the card shows `--:--`.
2. **Video scaling** (`paceForVideo` in `build.ts`): the window grows to ± the route metres covered per
   second of video. A 10 km run in 21 s uses about ±475 m, so the card shows the trend, not every surge.
3. **2 Hz hold:** the value updates every 15 frames, like a watch. It's sampled at `k − k % 15`, so it
   stays a pure function of the frame index ([D1](#d1)).

Result on the Chennai run (7:57 average moving pace): 7:37–8:25 with about 6 s change per update,
versus 6:52–10:23 with jumps up to about 17 min/km before.

`Track.speed` (about 10 s, net displacement) is still used for stop detection ([D15](#d15)).

<a id="d15"></a>
## D15. Stop detection uses net displacement, not path length

`Track.speed` = haversine distance between *smoothed* positions ±5 samples apart / Δt. Stops are runs
below 0.5 m/s lasting more than 10 s. Path length (cumulative raw distance) fails because GPS jitter while
standing still zig-zags at about 1–2 m/s, so stops were never detected. A unit test with ±1.5 m jitter
caught this ([B14](BUGS.md#b14)).

<a id="d16"></a>
## D16. Line-of-sight lift keeps the runner visible over terrain

- **What:** for every frame, `sightlineAltitude` samples the ground at 32 points from the dot (and from the
  route point 100 m ahead) to the camera. For a sample at fraction u, the sightline height is
  `oAlt + u·(camAlt − oAlt)`, so the camera needs `camAlt ≥ oAlt + (g + margin − oAlt)/u`. The margin is 25 m,
  ramping in over the first 25% so the ground right next to the dot doesn't demand absurd heights. The
  result feeds the same "extra lift" smoothing as terrain clearance ([D6](#d6)). It's capped at
  `tAlt + 4D`.
- **Why:** on descents away from the camera, the slope behind the runner rises toward the camera. When
  the exaggerated grade is steeper than the camera's elevation angle (90° − pitch, so 28° at 62°), the
  hill hides the route ([B15](BUGS.md#b15)).
- **Trade-off:** raising the camera makes the view more top-down. On Karjat, the median effective tilt
  drops 61°→56° at 1.3× and 60°→39° at 3×. Moving the camera closer wouldn't help, because the
  blocker is usually the slope right behind the dot. Rotating the camera sideways onto the downhill
  side could keep the tilt and is a possible future improvement.

<a id="d17"></a>
## D17. State, settings and persistence

- Zustand store (`src/state/store.ts`). `Settings` and `Layout` are zod schemas. Invalid or old saved prefs fall
  back to defaults, so a schema change never breaks startup.
- Prefs (settings + layout) persist to IndexedDB with idb-keyval, key `flyover:prefs`. Note that a
  browser profile used for testing keeps old prefs. The last file isn't persisted.
- **Independent camera controls:** Distance multiplier (`distanceCinematic` vs `distanceChase`) and tilt
  (`pitchCinematic` vs `pitchChase`) are stored independently per camera mode and cached locally, so switching
  between Cinematic and Chase restores each mode's preferred framing.
- Replanning is debounced by 120 ms and sequenced (`planSeq`), so stale worker results are dropped. The
  current frame keeps its fractional position when the frame count changes.
- Defaults: 28 s, distance mode ("Steady"), pitch 50° (cinematic) / 62° (chase), distance 1.1×, exaggeration auto, satellite style, 9:16.

<a id="d18"></a>
## D18. Worker split

- `parseGpx` runs on the main thread because `DOMParser` isn't available in workers. It outputs flat typed
  arrays (`toRawArrays`) for cheap transfer.
- The comlink worker (`track.worker.ts`) creates the DEM sampler for the bbox (Terrarium, zoom ≤ 12,
  ≤ 64 tiles, decoded via OffscreenCanvas), builds the `Track` and keeps it. Replans send only settings.

<a id="d19"></a>
## D19. Samples and privacy

- `public/samples/*.gpx` are public trail and coast routes (WTFPL, see the license file).
- `public/samples/personal/*.gpx` are the user's own activities. They're committed by explicit choice
  (2026-11-27). They include exact start and end points, which can reveal home locations. Trim the ends
  or remove them before pushing anywhere public.
- The sample list lives in `src/ui/samples.ts` (grouped: Personal, Trail & coast).

<a id="d20"></a>
## D20. Friendly activity names

Device exports such as `20260802_171348.gpx` or generic track names become
"Evening activity · Aug 2, 2026" (`prettyName` in `parse.ts`), using the first timestamp's local time of day.

<a id="d21"></a>
## D21. Stat definitions

- **Spikes:** points implying more than 60 m/s, or duplicate timestamps, are dropped before resampling.
- **Grade:** elevation change over ±50 m of distance (only if the span is over 20 m), then MA-5.
- **Climb (gain):** 3 m hysteresis, so elevation noise doesn't accumulate.
- **Moving time:** elapsed time minus stops ([D15](#d15)).
- **Grade display:** never shows "−0.0".
- **Heart rate:** MA-3, from `<hr>` / `gpxtpx:hr` or any element whose local name is `hr` (Garmin `ns3:hr`).

<a id="d22"></a>
## D22. Satellite view: sub-metre Esri World Imagery with hillshade

- **Problem:** satellite terrain originally looked flat and blurry with EOX Sentinel-2 cloudless (10 m/px, native
  maxzoom 14), because the chase camera renders at about z15–16, causing 2–4× pixel upscaling.
- **What:** switched to Esri World Imagery (`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`),
  configured with `maxzoom: 19`. Resolution is sub-metre (down to 0.3–1 m/px) with verified CORS (`Access-Control-Allow-Origin: *`)
  so WebCodecs MP4 canvas export continues working without tainting.
- A light hillshade layer (`hillshade-exaggeration: 0.28`) is drawn over the imagery to emphasize 3D ridges and terrain relief.
- **Future options recorded:** if users need proprietary topographic styles or customized satellite layers, MapTiler
  Cloud (via a "Bring Your Own Key" setting) and USGS NAIP (for US-only routes) can be added as selectable alternatives.

<a id="d23"></a>
## D23. Terrain source: Mapterhorn, with the best zoom available per track

- **Problem:** AWS (Mapzen) terrain tiles are mostly SRTM 30 m outside the US and EU, and at chase zoom
  they look smooth and blobby. Ridges and gullies are lost.
- **What:** terrain and hillshade use [Mapterhorn](https://mapterhorn.com) (`tiles.mapterhorn.com/{z}/{x}/{y}.webp`,
  Terrarium-encoded, 512 px, CORS `*`, no key). It covers the world with Copernicus GLO-30 up to z12,
  plus 0.25–10 m national data at z13–17 where available (much of Europe, the USA, Canada, Japan and NZ).
  Outside those areas, z13+ returns 404.
- **Per-track zoom:** the worker (`chooseDem`, `src/core/dem/sources.ts`) sends HEAD requests for the
  bbox centre and four corners at z12–`DEM_ZOOM_CAP` (14), all in parallel. It picks the highest
  zoom where every probe exists at that level and all lower ones. The result (`LoadInfo.dem`) is applied
  to the map with `setDemSource`, which re-creates the `dem` and `dem-hs` sources and the hillshade layer,
  because MapLibre can't change a source's tiles in place.
- **Fallback:** if Mapterhorn z12 isn't reachable, or the sampler loads 0 tiles, we use AWS (256 px,
  maxzoom 15). The attribution drawn into the video follows the provider (`DemProvider.attribution`).
- **Results:** Diamond Head (z14) shows clearly sharper crater ridges than AWS. Squamish and Finlayson
  get z14. Karjat and other India tracks stay at z12 (GLO-30). That's only slightly smoother than AWS,
  because no better open DEM exists there.
- **Rejected:** capping at z15–17 (each level quadruples the tiles per frame, and z14 is already about
  5 m/px at 512 px). We also tried `hillshade-method: 'igor'` (MapLibre 5.6), which made no visible difference.

<a id="d24"></a>
## D24. Sky and fog: fog only at the horizon

- **Problem:** the top half of every video had a whitish haze. MapLibre's distance fog (`fog-ground-blend: 0.35`,
  `horizon-fog-blend: 0.6`, pale `fog-color`) blended terrain toward white from about a third of the way to the horizon.
- **What:** `fog-ground-blend: 1` (fog only right at the horizon) and `horizon-fog-blend: 0.1`. The sky gradient
  stays, so the horizon is still soft and doesn't show a hard edge.
- **Trade-off:** distant terrain is a little less "atmospheric", but the route and terrain read much more clearly.

<a id="d25"></a>
## D25. Camera modes: Cinematic (default) vs Chase

- **Problem:** the original camera (now called **Chase mode**, [D6](#d6)) sits close to the ground (~0.25·D)
  and turns dynamically to follow the trail heading. On fast-paced 25 s video exports of 10–25 km routes,
  the rapid ground movement and repeated yawing on switchbacks caused disorienting motion sickness and obscured
  the broader mountain and valley terrain (demonstrated on the Karjat video).
- **What:** introduced two selectable camera modes in the Sidebar:
  1. **Cinematic (new default):** balanced scenic perspective (~0.38·diag, pitch ~45°–55°). The camera actively
     glides forward along the route with the runner, with the target smoothed over ~2.5 s and the heading looking
     1,200 m ahead with a heavy 3.0 s exponential filter. This avoids switchback spinning while preserving a clear,
     dynamic sense of flight over the terrain.
  2. **Chase (with jitter prevention):** the original 3rd-person follow camera, upgraded with:
     - Expanded lookahead (650 m vs 400 m) and stronger damping (1.6 s vs 0.9 s) to eliminate snappy yawing.
     - Centered moving-average target and lateral camera smoothing to remove raw GPS coordinate micro-vibration.
     - Widened 2.2 s vertical altitude smoothing to eliminate ridge bounce.
- **Pure function parity:** both modes compute deterministic `FrameState[]` arrays, maintaining exact frame parity
  between preview and export ([D1](#d1)).

<a id="d26"></a>
## D26. Strava-style overlay layout & auto elevation profile

- **Top 3-card layout (Strava style):** by default, `stats` contains `['pace', 'elevation', 'distance']`.
  When `stats.length <= 3`, the cards are placed at the top of the frame directly below the title
  in a single horizontal row, leaving the central and lower 3D map uncluttered.
- **Elevation profile auto-detection:** the elevation profile chart stays at the bottom. When loading a track,
  if the elevation difference (`maxEle - minEle` or total climb) is $\ge 60\text{ m}$, the elevation profile
  is enabled by default. On flatter routes ($< 60\text{ m}$), it is disabled by default.
- **User override persistence:** if the user explicitly toggles the elevation profile or clicks the prompt,
  `profileUserOverride: true` is set and persisted in `idb-keyval` (`flyover:prefs`). Subsequent GPX loads respect
  the user's override.
- **Catchy elevation tip:** if the user has overridden the profile to off on a route with $\ge 60\text{ m}$ climb,
  an interactive badge appears at the bottom where the elevation graph would have been:
  *"⛰️ Nice climb (+X m)! Add elevation graph? [Include] [✕]"*. Clicking Include re-enables the graph and updates
  the override.
- **Multi-row fallback:** if the user selects more than 3 stat cards (4–6), cards move to the bottom stacked
  in two rows directly above the elevation profile (or right above attribution at the very bottom if profile is disabled).
- **Final Pace on completion & zoom-out:** when the runner completes the route (the final finish transition frames and all outro zoom-out frames),
  the pace card changes its label to **"FINAL PACE"** (or `"FINAL SPEED"`) and displays the true overall average pace computed from
  total distance and total moving time (`totalDist / totalMoving`, or elapsed time if untimed/no stops), rather than the momentary rolling pace
  of the final stretch.

<a id="d27"></a>
## D27. Mobile Shell UX, Bottom Toasts & Clean Header

- **4-tab bottom navigation (`<= 768px`):** Mobile viewports switch from the desktop sidebar layout to a 4-tab native shell (`Timeline`, `Flyover`, `Upload`, `Settings`) while sharing the same `<Stage />`, `<Transport />`, and `<ExportDialog />` components.
- **Clean Timeline header:** Removed the redundant top-right `Accounts` pill from the Timeline header since `Settings` is already one tap away in the bottom navigation bar. Header uses symmetrical `12px` vertical/horizontal padding (plus `env(safe-area-inset-top)`) around the `38×38px` StrideLens icon and `24px` title.
- **Bottom-anchored toasts:** Transient status notifications (e.g., *"Imported 21 runs"*, *"Cleared all runs"*) anchor at the bottom of the viewport (`bottom: calc(74px + env(safe-area-inset-bottom))`), just above the bottom navigation bar, so they never obscure the header or require top-of-screen reach.
- **Confirmed debug clear:** `Settings → Clear All Runs` requires an explicit confirmation bottom sheet before wiping IndexedDB activities and GPS streams.
- **Native Android tap feel:** Disabled WebView's default blue tap highlight (`-webkit-tap-highlight-color: transparent`) across `.m-shell`, added `touch-action: manipulation`, and applied smooth `scale(0.97)` / `scale(0.92)` active press transitions on buttons, tiles, and navbar items.

<a id="d28"></a>
## D28. Timeline Thumbnails: Raster Tile Caching Now & Future MapLibre `liberty` Snapshot Option

- **Current implementation (`RouteThumbnail.tsx` + `prefetchTiles.ts`):**
  - Timeline cards render key-less **Esri `World_Topo_Map`** `256×256` raster JPEG tiles inside `<img>` tags behind a true-aspect-ratio (`360:128`) SVG route polyline (`preserveAspectRatio="xMidYMid meet"`).
  - Supports three configurable route-framing zoom levels (**`Close`** `0.90` fill default, **`Balanced`** `0.72` fill, **`Wide`** `0.54` fill) in `Settings → App Preferences → Thumbnail Zoom`.
  - Background pre-warming (`prefetchActivitiesInBackground`) caches tiles for all three zoom levels (plus Flyover satellite & DEM tiles) via `cache: 'force-cache'` in the browser/WebView HTTP cache on app restore and activity import, avoiding duplicate bitmap storage in IndexedDB and keeping the SVG route vector-sharp.
- **Why it differs visually from Flyover Outdoor:** Flyover's Outdoor map uses **OpenFreeMap `liberty` vector tiles (`.pbf`)** rendered in WebGL via MapLibre GL (with hillshade and 3D buildings), whereas `<img>` tags can only display raster tiles.
- **Future path for 100% parity with Flyover Outdoor:**
  1. Maintain **one shared hidden offscreen MapLibre `Map` instance** (`style: STYLE_URL`, `preserveDrawingBuffer: true`, sized `360×128` at `2×` DPR) in a background sequential queue.
  2. For each newly imported activity (or lazily when missing), `jumpTo` / `fitBounds` the route at `Close`, `Balanced`, and `Wide` framing, wait for `idle`, composite or keep the SVG overlay separate, and capture `canvas.toBlob('image/webp', 0.85)`.
  3. Store the resulting 3 WebP blobs in IndexedDB (`stridelens:thumb:<id>:<zoom>`) and render them as local object URLs in `RouteThumbnail.tsx`. This keeps WebGL context count at 1, gives 100% visual parity with Flyover's Outdoor map, and works offline (~150–240 KB per run across 3 zoom variants).

<a id="d29"></a>
## D29. Static-Elevation 3D Route Ribbon (`Route3DLayer`), Origin-Shifted Precision & Edge Anti-Aliasing

- **Why custom WebGL (`src/core/map/route3d.ts`) instead of MapLibre line layer:** MapLibre's terrain-drape FBO on mobile WebView washed out/desaturated the route line except on occasional frames. `Route3DLayer` renders a screen-space extruded `TRIANGLE_STRIP` ribbon (`a_pos`, `a_prev`, `a_next`, `a_side`) directly in 3D using static `track.ele * exaggeration + 2.0` heights computed once on track load.
- **Eliminating shimmer & snapping on already-covered segments:**
  1. **Origin-shifted Float32 VBO coordinates (`coords[0]`):** Raw Mercator coordinates (`~0.7`) lose precision in `Float32` WebGL buffers, causing 3–6 m vertex snapping during camera motion. `buildStaticVertices()` subtracts `this.origin = coords[0]` in `Float64` before packing the `Float32Array`, and `render()` shifts column 3 (`m[12..15]`) of `options.defaultProjectionData.mainMatrix` in `Float64` on the CPU into `this.shiftedMatrix`, giving ~1000× more vertex precision without dynamic `bufferSubData` uploads.
  2. **1-pixel `smoothstep` edge anti-aliasing in `FRAG_SRC`:** `VERT_SRC` passes `v_side` (`-1..+1`) and `u_widthPx` (`mediump float` in both shaders so GLSL ES 1.00 precision matches across desktop and mobile GPUs). `FRAG_SRC` computes `distFromEdgePx = (1.0 - abs(v_side)) * (u_widthPx * 0.5)` and `smoothstep(0.0, 1.0, distFromEdgePx)` with premultiplied alpha (`gl.ONE, gl.ONE_MINUS_SRC_ALPHA`), eliminating diagonal stair-step shimmer.

<a id="d30"></a>
## D30. Fitness Provider Auto-Sync (Garmin Personal API, Health Connect, Strava OAuth)

- **Garmin Personal API Key (`src/core/sync/garminPersonal.ts`):**
  - Uses Garmin's free self-serve Personal Tier (`personal.connectapi.garmin.com` / `.cn`): exchanges `Authorization: ApiKey <key>` at `/personalapitoken-service/personal-api/personal-api-key/token` for a 24h JWT bearer token (with `decodeJwtExpMs` caching).
  - Lists activities via `/activitylist-service/activities/search/activities` and lazy-downloads `.FIT` / `.ZIP` streams via `/download-service/files/activity/{id}` into `parseFitBuffer()`.
  - `hydrateMissingGarminStreams()` sequentially hydrates missing `.FIT` thumbnails & map tiles in the background right after sync and on app restore.
  - Detects key expiration via `401`/`403` (`GarminKeyExpiredError`) and surfaces an **Update Key** prompt + **Edit Key** button in Settings.
  - On Android APK, requests run through native `CapacitorHttp` (bypassing WebView CORS); on Web/iOS PWA, requests route through `VITE_GARMIN_PROXY_URL` (`/garmin/*` stateless CORS passthrough on Cloudflare Worker `stridelens-strava-auth.stridelens.workers.dev`).
- **Android Health Connect (`HealthConnectPlugin.kt` + `src/core/sync/healthConnect.ts`):**
  - Uses `androidx.health.connect:connect-client:1.1.0` (`minSdkVersion = 26`) to read `ExerciseSessionRecord`, `ExerciseRoute` (with `ExerciseRouteRequestContract`), `HeartRateRecord`, and `DistanceRecord`.
  - Note: Samsung Health itself does not backfill history or write `ExerciseRoute` GPS tracks to Health Connect, so Health Connect + Strava are currently gated behind `SHOW_EXTRA_PROVIDERS = false` in `src/core/sync/featureFlags.ts` for the initial Garmin-focused release.
- **Strava API v3 (`src/core/sync/strava.ts` + `worker/strava-auth/`):**
  - Implemented full OAuth 2.0 flow, Cloudflare Worker `/strava/exchange`, `/strava/refresh`, `/strava/callback` (`stridelens://oauth/strava` Android deep link), polyline thumbnails, and lazy stream hydration. Hidden behind `SHOW_EXTRA_PROVIDERS = false` until a paid Strava developer subscription is active.

<a id="d31"></a>
## D31. GitHub Pages PWA Distribution, Signed Release APK & First-Visit Install UX

- **GitHub Pages PWA (`.github/workflows/deploy-pwa.yml`):**
  - Builds with `VITE_BASE=/stride-lens/` and `VITE_GARMIN_PROXY_URL=https://stridelens-strava-auth.stridelens.workers.dev` on every push to `master`, serving at `https://omkarph.github.io/stride-lens/`.
  - `vite.config.ts` uses `process.env.VITE_BASE || '/'`, and `index.html` + `public/manifest.json` use relative `./` paths so both `/` (Android/local) and `/stride-lens/` (GitHub Pages) resolve cleanly.
- **Web-Only `+ Get App` & First-Visit Install Sheet (`TimelineTab.tsx`):**
  - Shown only when `!Capacitor.isNativePlatform() && !isStandalone`. Auto-opens once on first phone browser visit (`stridelens:install_prompt_seen`), providing iPhone Safari PWA steps, Android Release APK link + Play Protect `More details → Install anyway` steps, and `beforeinstallprompt` Web PWA install.
- **Android Release Signing:**
  - Dedicated per-app release keystore (`android/stridelens-release.keystore`, alias `stridelens`, gitignored) + `android/keystore.properties`, wired to `npm run android:release` and `.github/workflows/release-apk.yml`.
- **Default Social Video Length:**
  - Default `durationS` updated to `29 s` in `src/state/store.ts` and made editable (`10–90 s`) in `SettingsTab.tsx`.







