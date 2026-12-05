import { useId } from 'react';
import type { ActivitySource } from '../../core/activity/types';
import { useStore } from '../../state/store';
import { distUnit, formatDistanceValue } from '../../core/util/units';

export type ThumbnailZoom = 'close' | 'balanced' | 'wide';
export type ThumbnailMapStyle = 'outdoor' | 'satellite';

const THUMB_ZOOM_FILL: Record<ThumbnailZoom, number> = {
  close: 0.84,
  balanced: 0.60,
  wide: 0.38,
};

interface Props {
  points: [number, number][];
  source: ActivitySource;
  distanceMeters: number;
  zoomLevel?: ThumbnailZoom;
  mapStyle?: ThumbnailMapStyle;
}

const SOURCE_COLOR: Record<ActivitySource, string> = {
  strava: '#ff5a1f',
  samsung: '#2196f3',
  garmin: '#00a8ff',
  gpx_manual: '#ff5a1f',
};

const TILE_SIZE = 256;
const VIEW_W = 360;
const VIEW_H = 128;

export const THUMBNAIL_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}';
export const THUMBNAIL_SATELLITE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

function lonToWorldX(lon: number, z: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, z);
}

function latToWorldY(lat: number, z: number): number {
  const rad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const n = Math.log(Math.tan(Math.PI / 4 + rad / 2));
  return ((1 - n / Math.PI) / 2) * TILE_SIZE * Math.pow(2, z);
}

function computeThumbnailLayout(
  points: [number, number][],
  zoomLevel: ThumbnailZoom = 'close',
  mapStyle: ThumbnailMapStyle = 'outdoor',
) {
  let minLon = Infinity, maxLon = -Infinity;
  let minLat = Infinity, maxLat = -Infinity;
  for (const [lon, lat] of points) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const fill = THUMB_ZOOM_FILL[zoomLevel] ?? 0.84;
  const targetW = VIEW_W * fill;
  const targetH = VIEW_H * fill;
  let zoom = 14;
  let bestDiff = Infinity;
  for (let z = 16; z >= 8; z--) {
    const dx = Math.max(1, Math.abs(lonToWorldX(maxLon, z) - lonToWorldX(minLon, z)));
    const dy = Math.max(1, Math.abs(latToWorldY(minLat, z) - latToWorldY(maxLat, z)));
    const s = Math.min(targetW / dx, targetH / dy);
    // Prefer integer zoom where continuous scale stays closest to 1.0 (sharpest tiles)
    const diff = Math.abs(Math.log2(s));
    if (diff < bestDiff) {
      bestDiff = diff;
      zoom = z;
    }
  }

  const dxZ = Math.max(1, Math.abs(lonToWorldX(maxLon, zoom) - lonToWorldX(minLon, zoom)));
  const dyZ = Math.max(1, Math.abs(latToWorldY(minLat, zoom) - latToWorldY(maxLat, zoom)));
  const scale = Math.max(0.5, Math.min(2.0, Math.min(targetW / dxZ, targetH / dyZ)));

  const centerX = (lonToWorldX(minLon, zoom) + lonToWorldX(maxLon, zoom)) / 2;
  const centerY = (latToWorldY(minLat, zoom) + latToWorldY(maxLat, zoom)) / 2;
  const spanW = VIEW_W / scale;
  const spanH = VIEW_H / scale;
  const originX = centerX - spanW / 2;
  const originY = centerY - spanH / 2;

  const maxTileIdx = Math.pow(2, zoom) - 1;
  const startTileX = Math.floor(originX / TILE_SIZE);
  const endTileX = Math.floor((originX + spanW) / TILE_SIZE);
  const startTileY = Math.max(0, Math.floor(originY / TILE_SIZE));
  const endTileY = Math.min(maxTileIdx, Math.floor((originY + spanH) / TILE_SIZE));

  const baseUrl = mapStyle === 'satellite' ? THUMBNAIL_SATELLITE_URL : THUMBNAIL_TILE_URL;
  const tiles: Array<{ key: string; url: string; leftPct: number; topPct: number; wPct: number; hPct: number }> = [];
  for (let ty = startTileY; ty <= endTileY; ty++) {
    for (let tx = startTileX; tx <= endTileX; tx++) {
      const wrappedX = ((tx % (maxTileIdx + 1)) + (maxTileIdx + 1)) % (maxTileIdx + 1);
      const px = (tx * TILE_SIZE - originX) * scale;
      const py = (ty * TILE_SIZE - originY) * scale;
      tiles.push({
        key: `${mapStyle}_${zoomLevel}_${zoom}_${tx}_${ty}`,
        url: baseUrl
          .replace('{z}', String(zoom))
          .replace('{x}', String(wrappedX))
          .replace('{y}', String(ty)),
        leftPct: (px / VIEW_W) * 100,
        topPct: (py / VIEW_H) * 100,
        wPct: ((TILE_SIZE * scale) / VIEW_W) * 100,
        hPct: ((TILE_SIZE * scale) / VIEW_H) * 100,
      });
    }
  }

  return { zoom, scale, originX, originY, tiles };
}

export function getThumbnailTileUrls(points: [number, number][], zoomLevel: ThumbnailZoom = 'close'): string[] {
  if (points.length < 2) return [];
  return computeThumbnailLayout(points, zoomLevel).tiles.map(t => t.url);
}

export function RouteThumbnail({ points, source, distanceMeters, zoomLevel = 'close', mapStyle = 'outdoor' }: Props) {
  const units = useStore(s => s.layout.units);
  const uid = useId().replace(/:/g, '');
  const checkerId = `checker-${uid}`;
  const strokeColor = SOURCE_COLOR[source] ?? '#ff5a1f';
  const distLabel = `${formatDistanceValue(distanceMeters, units, 2)} ${distUnit(units)}`;

  if (points.length < 2) {
    return (
      <div className="m-run-thumb">
        <span className="m-thumb-badge">{distLabel}</span>
      </div>
    );
  }

  const { zoom, scale, originX, originY, tiles } = computeThumbnailLayout(points, zoomLevel, mapStyle);

  const mapped = points.map(([lon, lat]) => [
    (lonToWorldX(lon, zoom) - originX) * scale,
    (latToWorldY(lat, zoom) - originY) * scale,
  ] as const);

  const d = mapped.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [sx, sy] = mapped[0];
  const [ex, ey] = mapped[mapped.length - 1];

  return (
    <div className="m-run-thumb">
      <div className="m-thumb-tiles" aria-hidden>
        {tiles.map(t => (
          <img
            key={t.key}
            src={t.url}
            alt=""
            loading="lazy"
            decoding="async"
            style={{
              position: 'absolute',
              left: `${t.leftPct}%`,
              top: `${t.topPct}%`,
              width: `${t.wPct}%`,
              height: `${t.hPct}%`,
              maxWidth: 'none',
              pointerEvents: 'none',
            }}
          />
        ))}
      </div>
      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} preserveAspectRatio="xMidYMid meet" className="m-thumb-svg">
        <defs>
          <pattern id={checkerId} width="6" height="6" patternUnits="userSpaceOnUse">
            <rect width="6" height="6" fill="#ffffff" />
            <rect width="3" height="3" fill="#111827" />
            <rect x="3" y="3" width="3" height="3" fill="#111827" />
          </pattern>
        </defs>
        <path
          d={d}
          fill="none"
          stroke="rgba(255,255,255,0.85)"
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={d}
          fill="none"
          stroke={strokeColor}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={sx} cy={sy} r="5.2" fill="#2ed47a" stroke="#ffffff" strokeWidth="2" />
        <circle cx={ex} cy={ey} r="6.2" fill={`url(#${checkerId})`} stroke="#ffffff" strokeWidth="2" />
      </svg>
      <span className="m-thumb-badge">{distLabel}</span>
    </div>
  );
}
