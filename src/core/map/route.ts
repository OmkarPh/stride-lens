import type { Map, GeoJSONSource } from 'maplibre-gl';
import type { Feature, Point } from 'geojson';
import { Route3DLayer, type Route3DTrack } from './route3d';

export const ROUTE_COLOR = '#FF5A1F';

export const pointFeature = (c: number[]): Feature<Point> =>
  ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [c[0], c[1]] } });

interface RouteState {
  layer: Route3DLayer;
  atFinish: boolean;
  startOpacity: number;
}
const state = new WeakMap<Map, RouteState>();

function createFinishCheckerImage(): { width: number; height: number; data: Uint8Array } {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const r = size / 2;
  const border = 4.5;

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(r, r, r - 1, 0, Math.PI * 2);
  ctx.fill();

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

/** Projects the runner's current (lon, lat) to normalized [0..1] map coordinates synchronously. */
export function projectRunnerDot(
  map: Map,
  frame: { lon: number; lat: number; progress: number; hideDot?: boolean },
): { nx: number; ny: number } | undefined {
  if (frame.hideDot || frame.progress >= 0.995) return undefined;
  const el = map.getContainer();
  const w = el.clientWidth, h = el.clientHeight;
  if (!w || !h) return undefined;
  const pt = map.project([frame.lon, frame.lat]);
  return { nx: pt.x / w, ny: pt.y / h };
}

/** Adds (or replaces) the static-elevation 3D route ribbon and start/finish markers. */
export function setRoute(map: Map, track: Route3DTrack, accent = ROUTE_COLOR, exaggeration = 1) {
  const start = [track.lon[0], track.lat[0]];
  const finish = [track.lon[track.lon.length - 1], track.lat[track.lat.length - 1]];
  const prev = state.get(map);
  if (prev) {
    prev.atFinish = false;
    prev.startOpacity = 0;
    prev.layer.setTrack(track, accent, exaggeration);
    prev.layer.setProgress(0);
    (map.getSource('route-start') as GeoJSONSource | undefined)?.setData(pointFeature(start));
    if (map.getLayer('route-start')) {
      map.setPaintProperty('route-start', 'circle-opacity', 0);
      map.setPaintProperty('route-start', 'circle-stroke-opacity', 0);
    }
    (map.getSource('route-finish') as GeoJSONSource | undefined)?.setData(pointFeature(finish));
    if (map.getLayer('route-finish')) map.setPaintProperty('route-finish', 'icon-opacity', 0);
    return;
  }

  // Insert route & markers before 3D buildings (fill-extrusion) so buildings occlude the path behind/between them.
  const beforeBuilding = map.getStyle().layers.find(l => l.type === 'fill-extrusion')?.id;

  const layer = new Route3DLayer();
  layer.setTrack(track, accent, exaggeration);
  layer.setProgress(0);
  state.set(map, { layer, atFinish: false, startOpacity: 0 });
  map.addLayer(layer, beforeBuilding);

  map.addSource('route-start', { type: 'geojson', data: pointFeature(start) });
  map.addLayer({
    id: 'route-start', type: 'circle', source: 'route-start',
    paint: {
      'circle-radius': 9, 'circle-color': '#2ED47A', 'circle-opacity': 0,
      'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 3, 'circle-stroke-opacity': 0,
    },
  }, beforeBuilding);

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
  }, beforeBuilding);
}

export function setRouteAccent(map: Map, accent: string) {
  const st = state.get(map);
  if (st) st.layer.setAccent(accent);
}

export function setRouteExaggeration(map: Map, exaggeration: number) {
  const st = state.get(map);
  if (st) st.layer.setExaggeration(exaggeration);
}

/** Updates the 3D ribbon progress (0–1), start-marker reveal, and swaps to finish marker at the end. */
export function setRouteProgress(map: Map, progress: number, startOpacity = 1) {
  const st = state.get(map);
  if (!st) return;
  st.layer.setProgress(progress);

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
  }
}
