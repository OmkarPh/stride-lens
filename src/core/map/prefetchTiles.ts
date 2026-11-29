import { latToTileY, lonToTileX, MAPTERHORN, providerById, tileUrl, type DemChoice } from '../dem/sources';
import type { Timeline } from '../types';
import { SATELLITE_URL, type MapStyle } from './createMap';
import { getThumbnailTileUrls } from '../../ui/mobile/RouteThumbnail';

const prefetchedUrls = new Set<string>();

export function getPrefetchedTileCount(): number {
  return prefetchedUrls.size;
}

function runTileQueue(urls: string[], concurrency: number, signal?: AbortSignal) {
  const queue = urls.filter(u => !prefetchedUrls.has(u));
  if (queue.length === 0) return;
  let idx = 0;

  const next = async () => {
    while (idx < queue.length && !signal?.aborted) {
      const url = queue[idx++];
      prefetchedUrls.add(url);
      try {
        await fetch(url, { signal, mode: 'cors', cache: 'force-cache' });
      } catch {
        // Ignore aborted or individual tile errors
      }
    }
  };

  for (let w = 0; w < concurrency; w++) {
    void next();
  }
}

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

  runTileQueue(Array.from(urls).slice(0, 96), 3, signal);
}

/**
 * Silently pre-warms Timeline thumbnail tiles and Flyover satellite/DEM tiles for the most recent
 * imported/restored activities in the background, even before the user opens Flyover for them.
 */
export function prefetchActivitiesInBackground(
  activities: Array<{ thumbnailPoints?: [number, number][] }>,
): void {
  if (typeof window === 'undefined' || activities.length === 0) return;

  const urls = new Set<string>();
  const recent = activities.slice(0, 4);

  for (const act of recent) {
    const pts = act.thumbnailPoints;
    if (!pts || pts.length < 2) continue;

    for (const zLevel of ['close', 'balanced', 'wide'] as const) {
      for (const u of getThumbnailTileUrls(pts, zLevel)) {
        urls.add(u);
      }
    }

    const step = Math.max(1, Math.floor(pts.length / 8));
    for (let i = 0; i < pts.length; i += step) {
      const [lon, lat] = pts[i];
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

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

      const dx = Math.floor(lonToTileX(lon, 12));
      const dy = Math.floor(latToTileY(lat, 12));
      urls.add(tileUrl(MAPTERHORN, 12, dx, dy));
    }
  }

  const list = Array.from(urls).slice(0, 72);
  const start = () => runTileQueue(list, 2);
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
  if (ric) ric(start, { timeout: 1500 });
  else setTimeout(start, 600);
}
