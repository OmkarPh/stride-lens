import { LngLat, type Map } from 'maplibre-gl';
import type { FrameState } from '../types';
import { setRouteProgress } from './route';

/** Applies one precomputed frame: camera, route progress, synchronous dot. See docs/DECISIONS.md D1, D6, D8. */
export function applyFrame(map: Map, s: FrameState) {
  const c = s.camera;
  const opts = map.calculateCameraOptionsFromTo(
    new LngLat(c.lon, c.lat), c.alt,
    new LngLat(c.tLon, c.tLat), c.tAlt,
  );
  map.jumpTo(opts);                       // never easeTo/flyTo: frames must be exact (D1)
  if (map.getLayer('route-3d')) {
    setRouteProgress(map, s.progress, s.startOpacity ?? 1);
  }
}
