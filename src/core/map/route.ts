import type { Map, GeoJSONSource } from 'maplibre-gl';
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';

export const ROUTE_COLOR = '#FF5A1F';

export const pointFeature = (c: number[]): Feature<Point> =>
  ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [c[0], c[1]] } });

/**
 * The route is split into short, equal-distance segments. "Done" colouring is driven by feature-state,
 * which only touches paint data. (Animating a line-gradient instead forces MapLibre to rebuild the line
 * buckets every frame, ~300 ms per frame during export.) See docs/DECISIONS.md D8 and docs/BUGS.md B12.
 */
interface RouteState { segments: number; doneCount: number; atFinish: boolean; startOpacity: number }
const state = new WeakMap<Map, RouteState>();

function segmentize(lon: ArrayLike<number>, lat: ArrayLike<number>, dist: ArrayLike<number>): FeatureCollection<LineString> {
  const n = lon.length;
  const L = dist[n - 1];
  const K = Math.max(1, Math.min(3000, Math.round(L / 8), n - 1));
  const features: Feature<LineString>[] = [];
  let j = 0;
  for (let k = 0; k < K; k++) {
    const d0 = (k / K) * L, d1 = ((k + 1) / K) * L;
    const coords: number[][] = [];
    const interp = (d: number) => {
      while (j < n - 2 && dist[j + 1] < d) j++;
      const span = dist[j + 1] - dist[j];
      const f = span > 0 ? Math.min(1, Math.max(0, (d - dist[j]) / span)) : 0;
      return [lon[j] + (lon[j + 1] - lon[j]) * f, lat[j] + (lat[j + 1] - lat[j]) * f];
    };
    coords.push(interp(d0));
    let i = j + 1;
    while (i < n && dist[i] < d1) { coords.push([lon[i], lat[i]]); i++; }
    coords.push(interp(d1));
    features.push({ type: 'Feature', id: k, properties: {}, geometry: { type: 'LineString', coordinates: coords } });
  }
  return { type: 'FeatureCollection', features };
}

function createFinishCheckerImage(): { width: number; height: number; data: Uint8Array } {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const r = size / 2;
  const border = 4.5;

  // Outer white border
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(r, r, r - 1, 0, Math.PI * 2);
  ctx.fill();

  // Inner clipped 3x3 black & white checkered circle
  ctx.save();
  ctx.beginPath();
  ctx.arc(r, r, r - border - 1, 0, Math.PI * 2);
  ctx.clip();
  const cell = (size - border * 2) / 3;
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#111827' : '#FFFFFF';
      ctx.fillRect(border + col * cell, border + row * cell, cell + 0.5, cell + 0.5);
    }
  }
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(imgData.data.buffer) };
}

/** Adds (or replaces) the route line, start/finish markers, and the moving dot. */
export function setRoute(map: Map, track: { lon: ArrayLike<number>; lat: ArrayLike<number>; dist: ArrayLike<number> }, accent = ROUTE_COLOR) {
  const fc = segmentize(track.lon, track.lat, track.dist);
  const start = [track.lon[0], track.lat[0]];
  const finish = [track.lon[track.lon.length - 1], track.lat[track.lat.length - 1]];
  state.set(map, { segments: fc.features.length, doneCount: 0, atFinish: false, startOpacity: 0 });

  const shadowW: ['interpolate', ['linear'], ['zoom'], number, number, number, number, number, number] =
    ['interpolate', ['linear'], ['zoom'], 11, 10, 14, 15, 16, 20];
  const casingW: ['interpolate', ['linear'], ['zoom'], number, number, number, number, number, number] =
    ['interpolate', ['linear'], ['zoom'], 11, 8, 14, 13, 16, 17];
  const doneW: ['interpolate', ['linear'], ['zoom'], number, number, number, number, number, number] =
    ['interpolate', ['linear'], ['zoom'], 11, 5, 14, 9, 16, 12];

  const existing = map.getSource('route') as GeoJSONSource | undefined;
  if (existing) {
    map.removeFeatureState({ source: 'route' });
    existing.setData(fc);
    (map.getSource('route-start') as GeoJSONSource | undefined)?.setData(pointFeature(start));
    if (map.getLayer('route-start')) {
      map.setPaintProperty('route-start', 'circle-opacity', 0);
      map.setPaintProperty('route-start', 'circle-stroke-opacity', 0);
    }
    (map.getSource('route-finish') as GeoJSONSource | undefined)?.setData(pointFeature(finish));
    if (map.getLayer('route-finish')) map.setPaintProperty('route-finish', 'icon-opacity', 0);
    if (map.getLayer('dot')) {
      map.setPaintProperty('dot', 'circle-opacity', 1);
      map.setPaintProperty('dot', 'circle-stroke-opacity', 1);
    }
    if (map.getLayer('dot-halo')) map.setPaintProperty('dot-halo', 'circle-opacity', 0.3);
    (map.getSource('dot') as GeoJSONSource).setData(pointFeature(start));
    if (map.getLayer('route-shadow')) map.setPaintProperty('route-shadow', 'line-width', shadowW);
    if (map.getLayer('route-casing')) map.setPaintProperty('route-casing', 'line-width', casingW);
    if (map.getLayer('route-done')) map.setPaintProperty('route-done', 'line-width', doneW);
    setRouteAccent(map, accent);
    return;
  }
  map.addSource('route', { type: 'geojson', data: fc });
  const layout = { 'line-join': 'round', 'line-cap': 'round' } as const;
  const doneOpacity: ['case', ['boolean', ['feature-state', 'done'], false], number, number] = [
    'case', ['boolean', ['feature-state', 'done'], false], 1, 0,
  ];
  // 3-layer opaque zoom-scaled stack: dark outer edge -> crisp white casing -> vivid accent core (D8).
  map.addLayer({
    id: 'route-shadow', type: 'line', source: 'route', layout,
    paint: { 'line-color': '#0B0D11', 'line-width': shadowW, 'line-opacity': doneOpacity },
  });
  map.addLayer({
    id: 'route-casing', type: 'line', source: 'route', layout,
    paint: { 'line-color': '#FFFFFF', 'line-width': casingW, 'line-opacity': doneOpacity },
  });
  map.addLayer({
    id: 'route-done', type: 'line', source: 'route', layout,
    paint: {
      'line-color': accent, 'line-width': doneW,
      'line-opacity': doneOpacity,
    },
  });

  // Start (green circle + white border, revealed smoothly after intro zoom) & Finish (checkered circle, revealed at end)
  map.addSource('route-start', { type: 'geojson', data: pointFeature(start) });
  map.addLayer({
    id: 'route-start', type: 'circle', source: 'route-start',
    paint: {
      'circle-radius': 9, 'circle-color': '#2ED47A', 'circle-opacity': 0,
      'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 3, 'circle-stroke-opacity': 0,
    },
  });

  if (!map.hasImage('finish-checker')) {
    map.addImage('finish-checker', createFinishCheckerImage());
  }
  map.addSource('route-finish', { type: 'geojson', data: pointFeature(finish) });
  map.addLayer({
    id: 'route-finish',
    type: 'symbol',
    source: 'route-finish',
    layout: {
      'icon-image': 'finish-checker',
      'icon-size': 0.48,
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
    paint: {
      'icon-opacity': 0,
    },
  });

  // Dot: GeoJSON point + circle layer. Not maplibregl.Marker: DOM markers are missing from video (D11).
  map.addSource('dot', { type: 'geojson', data: pointFeature(start) });
  map.addLayer({
    id: 'dot-halo', type: 'circle', source: 'dot',
    paint: { 'circle-radius': 16, 'circle-color': accent, 'circle-opacity': 0.3, 'circle-pitch-alignment': 'map' },
  });
  map.addLayer({
    id: 'dot', type: 'circle', source: 'dot',
    paint: { 'circle-radius': 8.5, 'circle-color': accent, 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 3 },
  });
}

export function setRouteAccent(map: Map, accent: string) {
  if (!map.getLayer('route-done')) return;
  map.setPaintProperty('route-done', 'line-color', accent);
  map.setPaintProperty('dot', 'circle-color', accent);
  map.setPaintProperty('dot-halo', 'circle-color', accent);
}

/** Colours segments up to `progress` (0–1); manages start reveal and swaps cursor to finish marker at the end. */
export function setRouteProgress(map: Map, progress: number, startOpacity = 1) {
  const st = state.get(map);
  if (!st) return;
  const target = Math.max(0, Math.min(st.segments, Math.floor(progress * st.segments + 1e-6)));
  if (target !== st.doneCount) {
    if (target > st.doneCount) for (let k = st.doneCount; k < target; k++) map.setFeatureState({ source: 'route', id: k }, { done: true });
    else for (let k = target; k < st.doneCount; k++) map.setFeatureState({ source: 'route', id: k }, { done: false });
    st.doneCount = target;
  }
  if (Math.abs(startOpacity - st.startOpacity) > 0.005 || (startOpacity === 0 && st.startOpacity !== 0) || (startOpacity === 1 && st.startOpacity !== 1)) {
    st.startOpacity = startOpacity;
    if (map.getLayer('route-start')) {
      map.setPaintProperty('route-start', 'circle-opacity', startOpacity);
      map.setPaintProperty('route-start', 'circle-stroke-opacity', startOpacity);
    }
  }
  const atFinish = progress >= 0.995;
  if (atFinish !== st.atFinish) {
    st.atFinish = atFinish;
    if (map.getLayer('route-finish')) map.setPaintProperty('route-finish', 'icon-opacity', atFinish ? 1 : 0);
    if (map.getLayer('dot')) {
      map.setPaintProperty('dot', 'circle-opacity', atFinish ? 0 : 1);
      map.setPaintProperty('dot', 'circle-stroke-opacity', atFinish ? 0 : 1);
    }
    if (map.getLayer('dot-halo')) map.setPaintProperty('dot-halo', 'circle-opacity', atFinish ? 0 : 0.3);
  }
}
