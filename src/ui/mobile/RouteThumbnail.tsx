import type { ActivitySource } from '../../core/activity/types';

interface Props {
  points: [number, number][];
  source: ActivitySource;
  distanceMeters: number;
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

function lonToWorldX(lon: number, z: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, z);
}

function latToWorldY(lat: number, z: number): number {
  const rad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const n = Math.log(Math.tan(Math.PI / 4 + rad / 2));
  return ((1 - n / Math.PI) / 2) * TILE_SIZE * Math.pow(2, z);
}

export function RouteThumbnail({ points, source, distanceMeters }: Props) {
  const strokeColor = SOURCE_COLOR[source] ?? '#ff5a1f';
  const distKm = (distanceMeters / 1000).toFixed(2);

  if (points.length < 2) {
    return (
      <div className="m-run-thumb">
        <span className="m-thumb-badge">{distKm} km</span>
      </div>
    );
  }

  let minLon = Infinity, maxLon = -Infinity;
  let minLat = Infinity, maxLat = -Infinity;
  for (const [lon, lat] of points) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  // Pick zoom so the route bbox fits cleanly inside VIEW_W x VIEW_H with padding
  const padW = VIEW_W * 0.72;
  const padH = VIEW_H * 0.72;
  let zoom = 14;
  for (let z = 16; z >= 8; z--) {
    const dx = Math.abs(lonToWorldX(maxLon, z) - lonToWorldX(minLon, z));
    const dy = Math.abs(latToWorldY(minLat, z) - latToWorldY(maxLat, z));
    if (dx <= padW && dy <= padH) {
      zoom = z;
      break;
    }
  }

  const centerX = (lonToWorldX(minLon, zoom) + lonToWorldX(maxLon, zoom)) / 2;
  const centerY = (latToWorldY(minLat, zoom) + latToWorldY(maxLat, zoom)) / 2;
  const originX = centerX - VIEW_W / 2;
  const originY = centerY - VIEW_H / 2;

  const maxTileIdx = Math.pow(2, zoom) - 1;
  const startTileX = Math.floor(originX / TILE_SIZE);
  const endTileX = Math.floor((originX + VIEW_W) / TILE_SIZE);
  const startTileY = Math.max(0, Math.floor(originY / TILE_SIZE));
  const endTileY = Math.min(maxTileIdx, Math.floor((originY + VIEW_H) / TILE_SIZE));

  const tiles: Array<{ key: string; url: string; leftPct: number; topPct: number; wPct: number; hPct: number }> = [];
  for (let ty = startTileY; ty <= endTileY; ty++) {
    for (let tx = startTileX; tx <= endTileX; tx++) {
      const wrappedX = ((tx % (maxTileIdx + 1)) + (maxTileIdx + 1)) % (maxTileIdx + 1);
      const px = tx * TILE_SIZE - originX;
      const py = ty * TILE_SIZE - originY;
      tiles.push({
        key: `${zoom}_${tx}_${ty}`,
        url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ty}/${wrappedX}`,
        leftPct: (px / VIEW_W) * 100,
        topPct: (py / VIEW_H) * 100,
        wPct: (TILE_SIZE / VIEW_W) * 100,
        hPct: (TILE_SIZE / VIEW_H) * 100,
      });
    }
  }

  const mapped = points.map(([lon, lat]) => [
    lonToWorldX(lon, zoom) - originX,
    latToWorldY(lat, zoom) - originY,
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
      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} preserveAspectRatio="xMidYMid slice" className="m-thumb-svg">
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
        <circle cx={sx} cy={sy} r="4.5" fill="#2ed47a" stroke="#fff" strokeWidth="1.5" />
        <circle cx={ex} cy={ey} r="4.5" fill={strokeColor} stroke="#fff" strokeWidth="1.5" />
      </svg>
      <span className="m-thumb-badge">{distKm} km</span>
    </div>
  );
}
