# GPX Flyover

Turn a GPX track into a 3D flyover video with live stat overlays, entirely in the browser.
It uses MapLibre GL JS terrain, OpenFreeMap and Mapterhorn terrain tiles, and WebCodecs + Mediabunny export to MP4.

## Run

```sh
npm install        # uses the configured (corporate) npm registry; see docs/BUGS.md#b1
npm run dev        # http://localhost:5173
npm test           # vitest: track pipeline, timeline, formatting, line of sight
npm run build      # typecheck + production build
```

Needs a Chromium-based browser (WebCodecs H.264 encode).

## Using it

Open a `.gpx` file (or drop one anywhere), or pick a sample. In the sidebar you can choose the video
format, length (default 25 s), timing (Steady / Real pace), map style, tilt, distance, terrain
exaggeration and overlays. **Export** renders a Full HD or 720p MP4 that matches the preview frame for frame.

## Docs

Read these before changing behaviour:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): data flow, module map, units
- [docs/DECISIONS.md](docs/DECISIONS.md): design decisions and why (D1–D24); code comments reference these as `D<n>`
- [docs/BUGS.md](docs/BUGS.md): bugs, root causes and fixes (B1–B18), testing gotchas, known issues

The original product plan is [`GPX Flyover — build plan.html`](<GPX Flyover — build plan.html>).

## Status

- Done: polished web version (phases 1–4 of the plan).
- Next: Capacitor Android and iOS shells, on-device performance, overlay layout editor and presets.

## Samples

`public/samples/` holds public trail and coast routes (WTFPL) and `personal/` activities. Personal
tracks include exact start and end points; see [D19](docs/DECISIONS.md#d19) before publishing the repo.
