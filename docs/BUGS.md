# Bug log

Problems we hit, what caused them, and how they were fixed. Newest last. Each entry links to the
decision it produced, if any. Add an entry whenever a fix wasn't obvious from the diff.

Format: **Symptom** · **Root cause** · **Fix** · **Verified by**

---

<a id="b1"></a>
## B1. `npm install` returned 403
- **Symptom:** every package fetch failed with 403.
- **Root cause:** npm is configured for the corporate Artifact Registry
  (`us-central1-npm.pkg.dev/d-glbl-dpe-mgmt/npm-all/`) and the auth token had expired.
- **Fix:** the user refreshed credentials. **Don't** switch to the public registry without approval.

<a id="b2"></a>
## B2. TypeScript error on the DEM source `tiles` array
- **Root cause:** a readonly tuple was inferred for `tiles`.
- **Fix:** type the source as `RasterDEMSourceSpecification` (`createMap.ts`).

<a id="b3"></a>
## B3. Scrubber thumb in the wrong place
- **Root cause:** `<input type=range>` with a fractional value range.
- **Fix:** an integer range `0..frames−1`, step 1 (`Transport.tsx`).

<a id="b4"></a>
## B4. Overview camera too close
- **Root cause:** `fitBounds` with pitch doesn't account for the tilted frustum.
- **Fix (superseded by B7):** `cameraForBounds` − 0.7 zoom. Now replaced by the `D0` formula ([D12](DECISIONS.md#d12)).

<a id="b5"></a>
## B5. Distance too short (11.6 km vs 12.7 km on the Squamish loop)
- **Root cause:** distance was recomputed from smoothed positions, and smoothing cuts switchback corners.
- **Fix:** interpolate the raw cumulative distance onto the resample grid ([D3](DECISIONS.md#d3)). It now reads 12.63 km.

<a id="b6"></a>
## B6. Chase camera too high (effective pitch about 50° instead of 62°)
- **Root cause:** running max and smoothing were applied to the whole altitude, so the peak need lifted
  long stretches.
- **Fix:** baseline from the smoothed target height, and only the extra lift above the baseline is
  max-filtered and smoothed ([D6](DECISIONS.md#d6)).

<a id="b7"></a>
## B7. Intro overview about 11 km away; the route line invisible
- **Fix:** the new `D0` fit formula at 45° pitch ([D12](DECISIONS.md#d12)), plus a thicker route with a dark casing ([D8](DECISIONS.md#d8)).

<a id="b8"></a>
## B8. Console spam: "Image … could not be loaded"
- **Root cause:** the OpenFreeMap liberty style references icons missing from its sprite.
- **Fix:** a `styleimagemissing` handler adds a blank 1×1 image (`createMap.ts`).

<a id="b9"></a>
## B9. Chennai run elevations of −112 m
- **Root cause:** bad GPS/barometer elevations in the file (the city is at about 5–15 m).
- **Fix:** a median GPX-vs-DEM offset over 40 m switches the track to DEM elevation ([D4](DECISIONS.md#d4)).

<a id="b10"></a>
## B10. Titles like "20260802_171348"
- **Fix:** `prettyName` → "Evening activity · Aug 2, 2026" ([D20](DECISIONS.md#d20)).

<a id="b11"></a>
## B11. No heart rate from the Garmin Connect export (Karjat)
- **Root cause:** togeojson only reads `hr` / `gpxtpx:hr`; Garmin writes `ns3:hr`.
- **Fix:** a fallback that matches the `hr` element by `localName` per `<trkpt>` (`parse.ts`). It now shows 169 bpm.

<a id="b12"></a>
## B12. Export very slow (90 s for a 10 s video; 3.5 min for 25 s 1080p)
- **Ruled out:** GPU occlusion and the HTTP cache (OpenFreeMap tiles are `max-age` 10 years).
- **Contributing causes:** a fresh offscreen map with a cold cache, and a full-CSS-size map loading
  4× the tiles.
- **Root cause:** animating `line-gradient` with `setPaintProperty` rebuilds line buckets, costing
  **about 300 ms per frame**. Found by timing `idle` / `draw` / `encode` per frame (dev log `[export] ms/frame`).
- **Fix:** segmented route + feature-state ([D8](DECISIONS.md#d8)), reusing the preview map ([D9](DECISIONS.md#d9)), the
  half-size map ([D7](DECISIONS.md#d7)).
- **Verified:** 25 s 1080p in 12.8 s (warm-up 2.3 s, about 14 ms per frame). The output MP4 matches the preview.

<a id="b13"></a>
## B13. Pace card flickers every frame
- **Root cause:** a ±4 s instantaneous speed sampled once per frame, while each frame skips about 5 s of activity.
- **Fix:** windowed moving-time pace, a video-scaled window and a 2 Hz hold ([D14](DECISIONS.md#d14)).
- **Verified:** Chennai 7:37–8:25 (was 6:52–10:23), with 2 updates per second.

<a id="b14"></a>
## B14. Stops not detected under GPS jitter
- **Symptom:** a unit test with ±1.5 m jitter and a 60 s pause showed pace about 2.3 m/s during the pause.
- **Root cause:** speed came from cumulative *path* distance; jitter zig-zags add about 1.5 m/s.
- **Fix:** net displacement of smoothed positions ([D15](DECISIONS.md#d15)), and stop-time distance
  excluded from the display pace.
- **Test:** `display pace › is steady on a noisy steady run and ignores pauses`.

<a id="b15"></a>
## B15. Route hidden behind mountains on descents (Karjat)
- **Symptom:** the route was visible while climbing, but a hill blocked it on the way down.
- **Root cause:** the camera only kept clearance above the ground directly under itself, never checking the
  sightline. On descents, the exaggerated slope behind the runner was steeper than the camera's 28°
  elevation angle.
- **Measured:** 116 of 630 frames had the dot hidden at 3× exaggeration (88 even at 1.3×).
- **Fix:** line-of-sight lift ([D16](DECISIONS.md#d16)). Now 0 hidden frames. The first version (40 m
  margin) lowered the median tilt to 40°, so the margin was tuned to 25 m.
- **Test:** `line of sight › raises the camera over a ridge…`.

<a id="b16"></a>
## B16. Satellite terrain looked flat and blurry
- **Root cause:** 10 m Sentinel-2 imagery upscaled at the chase zoom (about z15–16), and no relief shading.
- **Fix:** hillshade over the imagery plus slight contrast ([D22](DECISIONS.md#d22)). The imagery stays soft
  until a sub-metre source is chosen.

<a id="b17"></a>
## B17. Play ignored a frame set just before it
- **Symptom:** `setFrame(n−30); setPlaying(true)` played from the old position.
- **Root cause:** the Stage loop's local `pos` only synced from the store while paused.
- **Fix:** while playing, any store frame different from `floor(pos)` is treated as an external jump.
  The preview now loops: it holds the last frame for 0.8 s (`LOOP_PAUSE_S`), then restarts from frame 0.

<a id="b18"></a>
## B18. "color expected, undefined found" after switching the DEM
- **Symptom:** switching terrain source per track (D23) threw a style validation error and dropped hillshade.
- **Root cause:** `setDemSource` copied hillshade paint properties with `getPaintProperty`. Properties never
  set come back `undefined`, and `addLayer` rejects them.
- **Fix:** copy only defined values (`createMap.ts`).
- **Verified:** Diamond Head switches to Mapterhorn z14 with hillshade intact and 0 console errors.

---

## Dev and testing gotchas

- **Playwright and the store:** `await import('/src/state/store.ts')` in `page.evaluate` loads a *separate*
  module instance (different URL than Vite's), so changes don't reach the UI. Use `window.__flyover.store`
  (dev only; set by `Stage.tsx` once the map exists) or drive the UI (the Samples `<select>`).
- **Persisted prefs** in the test browser profile (idb `flyover:prefs`) carry over between runs.
  Check the Sidebar before comparing numbers (for example, exaggeration was left at 3×).
- **`clearFadeHold` TypeError** (one per track load): it comes from the EOX `sat` raster source's tile
  cache in MapLibre when the camera jumps from the world view to the track. We isolated it by wrapping each
  source cache's `update`. Rendering continues normally. This is a MapLibre bug, not caused by our code.
  (Earlier notes blamed HMR; that was wrong.)
- **Playwright downloads** land in `.playwright-mcp/` next to the repo. Exported test videos go in
  `~/Downloads/exported-vids`.

## Known, not yet fixed

- JS bundle about 1.1 MB (mostly MapLibre); there's a Vite chunk-size warning.
- OpenFreeMap style warnings "Expected value to be of type number, but found null" are harmless.
- MapLibre warning "cannot calculate elevation if elevation maxzoom > source.maxzoom" is harmless.
- No favicon (404 in the console).
- `@turf/*` dependencies are installed but unused.
