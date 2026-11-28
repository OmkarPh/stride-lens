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
interface RouteState { segments: number; doneCount: number }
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

/** Adds (or replaces) the route line and the moving dot. */
export function setRoute(map: Map, track: { lon: ArrayLike<number>; lat: ArrayLike<number>; dist: ArrayLike<number> }, accent = ROUTE_COLOR) {
  const fc = segmentize(track.lon, track.lat, track.dist);
  const start = [track.lon[0], track.lat[0]];
  state.set(map, { segments: fc.features.length, doneCount: 0 });
  const existing = map.getSource('route') as GeoJSONSource | undefined;
  if (existing) {
    map.removeFeatureState({ source: 'route' });
    existing.setData(fc);
    (map.getSource('dot') as GeoJSONSource).setData(pointFeature(start));
    setRouteAccent(map, accent);
    return;
  }
  map.addSource('route', { type: 'geojson', data: fc });
  const layout = { 'line-join': 'round', 'line-cap': 'round' } as const;
  map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout,
    paint: { 'line-color': '#000000', 'line-opacity': 0.35, 'line-width': 7, 'line-blur': 1.5 } });
  map.addLayer({ id: 'route-ahead', type: 'line', source: 'route', layout,
    paint: { 'line-color': '#FFFFFF', 'line-opacity': 0.9, 'line-width': 3.5 } });
  map.addLayer({ id: 'route-done', type: 'line', source: 'route', layout,
    paint: {
      'line-color': accent, 'line-width': 5.5,
      'line-opacity': ['case', ['boolean', ['feature-state', 'done'], false], 1, 0],
    } });

  // Dot: GeoJSON point + circle layer. Not maplibregl.Marker: DOM markers are missing from video (D11).
  map.addSource('dot', { type: 'geojson', data: pointFeature(start) });
  map.addLayer({ id: 'dot-halo', type: 'circle', source: 'dot',
    paint: { 'circle-radius': 13, 'circle-color': accent, 'circle-opacity': 0.3, 'circle-pitch-alignment': 'map' } });
  map.addLayer({ id: 'dot', type: 'circle', source: 'dot',
    paint: { 'circle-radius': 6.5, 'circle-color': accent, 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2.5 } });
}

export function setRouteAccent(map: Map, accent: string) {
  if (!map.getLayer('route-done')) return;
  map.setPaintProperty('route-done', 'line-color', accent);
  map.setPaintProperty('dot', 'circle-color', accent);
  map.setPaintProperty('dot-halo', 'circle-color', accent);
}

/** Colours segments up to `progress` (0–1); only the segments that changed are touched. */
export function setRouteProgress(map: Map, progress: number) {
  const st = state.get(map);
  if (!st) return;
  const target = Math.max(0, Math.min(st.segments, Math.floor(progress * st.segments + 1e-6)));
  if (target === st.doneCount) return;
  if (target > st.doneCount) for (let k = st.doneCount; k < target; k++) map.setFeatureState({ source: 'route', id: k }, { done: true });
  else for (let k = target; k < st.doneCount; k++) map.setFeatureState({ source: 'route', id: k }, { done: false });
  st.doneCount = target;
}
