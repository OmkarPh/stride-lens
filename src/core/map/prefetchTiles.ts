import { latToTileY, lonToTileX, providerById, tileUrl, type DemChoice } from '../dem/sources';
import type { Timeline } from '../types';
import { SATELLITE_URL, type MapStyle } from './createMap';

/**
 * Silently pre-warms the browser/WebView HTTP cache with map & DEM tiles along the flyover route
 * while the user is viewing the preview (without moving the visible camera).
 */
export function prefetchRouteTiles(
  timeline: Timeline,
  style: MapStyle,
  dem: DemChoice | undefined,
  signal: AbortSignal,
): void {
  const frames = timeline.frames;
  if (frames.length === 0) return;

  const urls = new Set<string>();
  const step = Math.max(1, Math.floor(frames.length / 24));
  const demProvider = dem ? providerById(dem.provider) : null;
  const demZ = dem ? Math.min(12, dem.maxzoom) : 12;

  for (let i = 0; i < frames.length; i += step) {
    const f = frames[i];
    const pts: Array<[number, number]> = [
      [f.lon, f.lat],
      [f.camera.tLon, f.camera.tLat],
    ];
    for (const [lon, lat] of pts) {
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

      if (style === 'satellite') {
        for (const z of [13, 14]) {
          const tx = Math.floor(lonToTileX(lon, z));
          const ty = Math.floor(latToTileY(lat, z));
          urls.add(
            SATELLITE_URL
              .replace('{z}', String(z))
              .replace('{y}', String(ty))
              .replace('{x}', String(tx)),
          );
        }
      }

      if (demProvider) {
        const dx = Math.floor(lonToTileX(lon, demZ));
        const dy = Math.floor(latToTileY(lat, demZ));
        urls.add(tileUrl(demProvider, demZ, dx, dy));
      }
    }
  }

  const queue = Array.from(urls).slice(0, 96);
  const CONCURRENCY = 3;
  let idx = 0;

  const next = async () => {
    while (idx < queue.length && !signal.aborted) {
      const url = queue[idx++];
      try {
        await fetch(url, { signal, mode: 'cors', cache: 'force-cache' });
      } catch {
        // Ignore aborted or individual tile errors
      }
    }
  };

  for (let w = 0; w < CONCURRENCY; w++) {
    void next();
  }
}
