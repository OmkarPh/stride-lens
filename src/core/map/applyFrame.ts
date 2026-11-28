import { LngLat, type Map, type GeoJSONSource } from 'maplibre-gl';
import type { FrameState } from '../types';
import { pointFeature, setRouteProgress } from './route';

/** Applies one precomputed frame: camera, route progress, dot. See docs/DECISIONS.md D1, D6, D8. */
export function applyFrame(map: Map, s: FrameState) {
  const c = s.camera;
  const opts = map.calculateCameraOptionsFromTo(
    new LngLat(c.lon, c.lat), c.alt,
    new LngLat(c.tLon, c.tLat), c.tAlt,
  );
  map.jumpTo(opts);                       // never easeTo/flyTo: frames must be exact (D1)
  if (map.getSource('route')) {
    setRouteProgress(map, s.progress);
    (map.getSource('dot') as GeoJSONSource).setData(pointFeature([s.lon, s.lat]));
  }
}
