import { useEffect, useRef, useState } from 'react';
import type { Map } from 'maplibre-gl';
import { createMap, setDemSource } from '../core/map/createMap';
import { providerById } from '../core/dem/sources';
import { setPreviewMap } from '../core/map/previewMap';
import { projectRunnerDot, setRoute, setRouteAccent, setRouteExaggeration } from '../core/map/route';
import { prefetchRouteTiles } from '../core/map/prefetchTiles';
import { applyFrame } from '../core/map/applyFrame';
import { drawOverlays, type ProfileCache } from '../core/overlays/render';
import { MAP_CSS_SCALE, OUTPUT_SIZES } from '../core/overlays/schema';
import { FPS, effectiveExaggeration, useStore } from '../state/store';
import { useKeepScreenOn } from '../core/wakeLock';
import { EmptyState } from './EmptyState';

/** Pause on the final frame before the preview loops back to the start. */
const LOOP_PAUSE_S = 0.8;

export function Stage() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const mapDivRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<Map | null>(null);
  const lastDrawnRef = useRef(-1);
  const [mapReady, setMapReady] = useState(0);
  const [avail, setAvail] = useState({ w: 0, h: 0 });
  const [fps, setFps] = useState(0);

  const status = useStore(s => s.status);
  const track = useStore(s => s.track);
  const timeline = useStore(s => s.timeline);
  const layout = useStore(s => s.layout);
  const setLayout = useStore(s => s.setLayout);
  const style = useStore(s => s.settings.style);
  const introStyle = useStore(s => s.settings.introStyle);
  const settings = useStore(s => s.settings);
  const playing = useStore(s => s.playing);
  const exporting = useStore(s => s.exporting);
  useKeepScreenOn('preview', playing);
  useKeepScreenOn('export', exporting);
  const exaggeration = effectiveExaggeration(settings, track);
  const [tipDismissed, setTipDismissed] = useState(false);

  useEffect(() => {
    setTipDismissed(false);
  }, [track]);

  const nPts = track?.ele.length ?? 0;
  let eleMin = Infinity, eleMax = -Infinity;
  if (track) {
    for (let i = 0; i < nPts; i++) {
      if (track.ele[i] < eleMin) eleMin = track.ele[i];
      if (track.ele[i] > eleMax) eleMax = track.ele[i];
    }
  }
  const totalGain = track?.gain[nPts - 1] ?? 0;
  const eleDiff = nPts > 0 ? Math.max(eleMax - eleMin, totalGain) : 0;
  const showElevationTip = status === 'ready' && track && eleDiff >= 60 && !layout.profile && !tipDismissed && layout.stats.length <= 3;

  const outPx = OUTPUT_SIZES[layout.aspect];
  const out = { w: outPx.w * MAP_CSS_SCALE, h: outPx.h * MAP_CSS_SCALE };   // map size in CSS px (D7)
  const scale = avail.w && avail.h ? Math.min(avail.w / out.w, avail.h / out.h) : 0;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelRatio = Math.max(1, Math.min(2, scale * dpr));

  // measure available space
  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(([e]) => setAvail({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // (re)create the map when the style changes
  useEffect(() => {
    let cancelled = false, created: Map | null = null;
    createMap(mapDivRef.current!, { mode: 'preview', style, exaggeration, pixelRatio }).then(m => {
      created = m;
      if (cancelled) { m.remove(); return; }
      mapRef.current = m;
      setPreviewMap(m);
      // dev hook for browser testing; use this store, not a dynamic import (see docs/BUGS.md gotchas)
      if (import.meta.env.DEV) (window as unknown as { __flyover: unknown }).__flyover = { map: m, store: useStore };
      setMapReady(r => r + 1);
    });
    return () => { cancelled = true; created?.remove(); mapRef.current = null; setPreviewMap(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [style]);

  const dem = useStore(s => s.loadInfo?.dem);
  // per-track DEM provider and max zoom (D23); before the exaggeration effect so it keeps the new value
  useEffect(() => { if (mapRef.current && dem) setDemSource(mapRef.current, dem); }, [dem?.provider, dem?.maxzoom, mapReady]);
  useEffect(() => {
    mapRef.current?.setTerrain({ source: 'dem', exaggeration });
    if (mapRef.current) setRouteExaggeration(mapRef.current, exaggeration);
  }, [exaggeration, mapReady]);
  useEffect(() => { if (!exporting) mapRef.current?.setPixelRatio(pixelRatio); }, [pixelRatio, mapReady, exporting]);
  useEffect(() => { mapRef.current?.resize(); }, [out.w, out.h, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setProjection({ type: introStyle === 'globe' ? 'globe' : 'mercator' });
    if (introStyle === 'globe') {
      map.setSky({
        'sky-color': '#0b1020',
        'horizon-color': '#1e3a5f',
        'fog-color': '#1a2744',
        'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 4, 1, 7, 0],
      });
    }
    lastDrawnRef.current = -1;
  }, [introStyle, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !track) return;
    setRoute(map, track, useStore.getState().layout.accent, exaggeration);
    lastDrawnRef.current = -1;
  }, [track, mapReady]);
  useEffect(() => { if (mapRef.current) setRouteAccent(mapRef.current, layout.accent); }, [layout.accent, mapReady]);

  useEffect(() => {
    if (!timeline || !mapReady || exporting) return;
    const ac = new AbortController();
    const timer = setTimeout(() => prefetchRouteTiles(timeline, style, dem, ac.signal), 250);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [timeline, style, dem, mapReady, exporting]);

  // render + playback loop
  useEffect(() => {
    let raf = 0, last = performance.now(), pos = useStore.getState().frame;
    let lastDrawn = -1, lastKey = '', endHold = 0;
    let fpsCount = 0, fpsT = last;
    const cache: { current?: ProfileCache } = {};
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const st = useStore.getState();
      if (st.exporting) { lastDrawn = -1; return; }   // the exporter drives the map meanwhile
      const tl = st.timeline, tr = st.track, map = mapRef.current, cv = canvasRef.current;
      if (!tl || !tr || !cv) return;
      const n = tl.frames.length;
      const dt = (now - last) / 1000; last = now;
      if (st.playing) {
        if (st.frame !== Math.floor(pos)) { pos = st.frame; endHold = 0; }   // frame changed elsewhere (scrub, keys)
        // Loop: hold the last frame briefly, then restart from the beginning (preview only).
        if (pos >= n - 1) {
          endHold += dt;
          if (endHold >= LOOP_PAUSE_S) { pos = 0; endHold = 0; }
        } else pos = Math.min(n - 1, pos + dt * FPS);
        const f = Math.floor(pos);
        if (f !== st.frame) st.setFrame(f);
      } else { pos = st.frame; endHold = 0; }
      const f = Math.min(n - 1, Math.floor(pos));
      const key = `${cv.width}x${cv.height}|${JSON.stringify(st.layout)}|${st.settings.style}|${tl.frames.length}|${tl.frames[0]?.camera.alt}`;
      if (lastDrawnRef.current === -1) { lastDrawn = -1; lastDrawnRef.current = 0; }
      if (f === lastDrawn && key === lastKey) return;
      lastDrawn = f; lastKey = key;
      const fr = tl.frames[f];
      if (map) applyFrame(map, fr);
      const ctx = cv.getContext('2d')!;
      drawOverlays(ctx, st.layout, fr, tr, cv.width, cv.height, cache,
        { satellite: st.settings.style === 'satellite', plannedTime: !tr.hasTime,
          terrain: providerById(st.loadInfo?.dem.provider ?? 'mapterhorn').attribution,
          runnerDot: map ? projectRunnerDot(map, fr) : undefined });
      fpsCount++;
      if (now - fpsT > 500) { setFps(st.playing ? Math.round(fpsCount * 1000 / (now - fpsT)) : 0); fpsCount = 0; fpsT = now; }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mapReady]);

  const dispW = Math.round(out.w * scale), dispH = Math.round(out.h * scale);
  const empty = status === 'empty' || status === 'error' && !track;

  return (
    <div className="stage" ref={wrapRef}>
      <div className="frame" style={{ width: dispW, height: dispH }} data-empty={empty || undefined}>
        <div
          ref={mapDivRef}
          className="map-virtual"
          style={{ width: out.w, height: out.h, transform: `scale(${scale})` }}
        />
        <canvas
          ref={canvasRef}
          className="overlay"
          width={Math.max(1, Math.round(dispW * dpr))}
          height={Math.max(1, Math.round(dispH * dpr))}
          style={{ width: dispW, height: dispH, visibility: timeline ? 'visible' : 'hidden' }}
        />
        {fps > 0 && <div className="fps">{fps} fps</div>}
        {status === 'loading' && <div className="busy"><span className="spinner" />{useStore.getState().message}</div>}
        {showElevationTip && (
          <div className="profile-tip" role="status">
            <div className="profile-tip-text">
              <span className="profile-tip-icon">⛰️</span>
              <span>Nice climb (+{Math.round(eleDiff)} m)! Add elevation graph?</span>
            </div>
            <div className="profile-tip-actions">
              <button
                className="btn sm primary"
                onClick={() => setLayout({ profile: true, profileUserOverride: true })}
              >
                Include
              </button>
              <button
                className="btn sm ghost"
                title="Dismiss"
                aria-label="Dismiss elevation tip"
                onClick={() => setTipDismissed(true)}
              >
                ✕
              </button>
            </div>
          </div>
        )}
        {!empty && timeline && (
          <div className="preview-note" aria-hidden>
            Preview may jitter while tiles load — exported video is always smooth
          </div>
        )}
        {empty && <EmptyState />}
      </div>
    </div>
  );
}
