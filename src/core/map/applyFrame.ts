import { LngLat, type Map, type GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import type { FrameState } from '../types';
import { pointFeature, setRouteProgress } from './route';

const EMPTY_DOT: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Applies one precomputed frame: camera, route progress, dot. See docs/DECISIONS.md D1, D6, D8. */
export function applyFrame(map: Map, s: FrameState) {
  const c = s.camera;
  const opts = map.calculateCameraOptionsFromTo(
    new LngLat(c.lon, c.lat), c.alt,
    new LngLat(c.tLon, c.tLat), c.tAlt,
  );
  map.jumpTo(opts);                       // never easeTo/flyTo: frames must be exact (D1)
  if (map.getSource('route')) {
    setRouteProgress(map, s.progress, s.startOpacity ?? 1);
    const dotSource = map.getSource('dot') as GeoJSONSource | undefined;
    if (dotSource) {
      dotSource.setData(s.hideDot ? EMPTY_DOT : pointFeature([s.lon, s.lat]));
    }
  }
}
