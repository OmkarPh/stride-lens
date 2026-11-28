# Architecture

GPX file in, 3D flyover MP4 out, entirely in the browser. No server.

```
GPX text ──parseGpx (main thread, needs DOMParser)──▶ RawArrays
   │
   ▼  comlink → track.worker
buildTrack (pipeline.ts) ──▶ Track            clean · resample · smooth · stats   (once per file)
   │
   ▼  worker.plan(settings)
buildTimeline (build.ts) ──▶ Timeline         one FrameState per video frame      (on every setting change)
   │
   ├──▶ Stage (preview): applyFrame(map, frame) + drawOverlays(canvas)   at 30 fps in rAF
   └──▶ exportVideo:     applyFrame → wait idle → map canvas + overlays → Mediabunny H.264 → MP4
```

**The key rule:** each frame is a pure function of its frame index. Everything time-dependent (camera,
dot position, route progress, stats) is precomputed into `Timeline.frames[k]`. Preview and export draw
the same frames, so the exported video matches the scrubber exactly. See [D1](DECISIONS.md#d1).

## Module map

| Path | Role |
|---|---|
| `src/core/gpx/parse.ts` | GPX → `RawArrays` (togeojson + Garmin HR fallback), `prettyName` |
| `src/core/track/pipeline.ts` | `buildTrack`: spike removal, elevation source choice, resampling, smoothing, stats, `displaySpeed` |
| `src/core/track/smooth.ts` | Moving average, median, zero-phase exponential, unwrap, running max |
| `src/core/dem/sources.ts` | DEM providers (Mapterhorn, AWS fallback) and `chooseDem` per-track zoom probe (D23) |
| `src/core/dem/sampler.ts` | Fetches Terrarium tiles (either provider) for the track bbox and samples elevation bilinearly |
| `src/core/timeline/build.ts` | `buildTimeline`: camera path, heading, altitude, line-of-sight lift, intro/outro, per-frame stats |
| `src/core/map/createMap.ts` | MapLibre setup: OpenFreeMap style, terrain, hillshade or satellite, sky |
| `src/core/map/route.ts` | Route line as segmented features + feature-state progress, moving dot |
| `src/core/map/applyFrame.ts` | Frame → `jumpTo` camera + route progress + dot |
| `src/core/map/previewMap.ts` | Registry for the single live map (export reuses it) |
| `src/core/overlays/*` | Layout schema (zod), stat formatting, canvas overlay renderer |
| `src/core/export/encode.ts` | Frame-exact export loop with Mediabunny |
| `src/workers/*` | Comlink worker holding the `Track` and DEM sampler |
| `src/state/store.ts` | Zustand store, settings/layout schemas, persisted prefs (idb-keyval), debounced replanning |
| `src/ui/*` | React UI: Stage (map + overlay canvas), Transport, Sidebar, ExportDialog, EmptyState |

## Data units

- `Track` arrays share one index: 1 s steps for timed tracks, 10 m steps for untimed routes.
- Distances and altitudes are metres. Camera and target altitudes in `FrameState` are in rendered
  metres, which means **terrain elevation × exaggeration**, because that's what MapLibre draws.
- The timeline planner works in a local flat projection (`localProjection`, metres east and north of
  the bbox centre) and converts back to lon/lat per frame.

## Map size vs output size

The map element is laid out at `OUTPUT_SIZES[aspect] × MAP_CSS_SCALE` (0.5) CSS pixels and CSS-scaled to
fit the preview. Export sets `pixelRatio = preset.scale / 0.5`, so the canvas is exactly the output size.
See [D7](DECISIONS.md#d7).

## Related docs

- [DECISIONS.md](DECISIONS.md): why things are done this way
- [BUGS.md](BUGS.md): problems we hit, root causes, and fixes
- [THEME.md](THEME.md): color theme, design tokens, HUD overlay styling, and 3D map layer aesthetics
- [ROADMAP.md](ROADMAP.md): planned features, music/soundtrack presets, and product roadmap
