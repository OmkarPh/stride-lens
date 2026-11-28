/**
 * Elevation tile providers (D23). Both use Terrarium encoding, so MapLibre and our sampler decode them the same way.
 *
 * - Mapterhorn: Copernicus GLO-30 worldwide (z ≤ 12, 512 px), plus 0.25–10 m national data in
 *   much of Europe, the USA, Canada, Japan and NZ (z13–z17, only where covered; elsewhere 404).
 * - AWS (Mapzen) Terrain Tiles: the fallback. Mostly SRTM 30 m (real detail ends at about z12) outside US/EU.
 */
export interface DemProvider {
  id: 'mapterhorn' | 'aws';
  url: string;                 // {z}/{x}/{y} template
  tileSize: 256 | 512;
  baseMaxZoom: number;         // zoom that exists everywhere
  attribution: string;         // drawn into the video
}

export const MAPTERHORN: DemProvider = {
  id: 'mapterhorn',
  url: 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp',
  tileSize: 512,
  baseMaxZoom: 12,
  attribution: 'Terrain: © Mapterhorn (Copernicus GLO-30 and national sources)',
};

export const AWS_TERRAIN: DemProvider = {
  id: 'aws',
  url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  tileSize: 256,
  baseMaxZoom: 15,
  attribution: 'Terrain: Mapzen Terrain Tiles (SRTM, 3DEP, EU-DEM and others)',
};

/** Highest Mapterhorn zoom we ask for. Each level beyond 12 quadruples the tiles per frame; z14 is about 5 m/px. */
export const DEM_ZOOM_CAP = 14;

/** Which provider and max zoom a track should use. Stored in LoadInfo and applied to the map per track. */
export interface DemChoice { provider: DemProvider['id']; maxzoom: number }

export const providerById = (id: DemProvider['id']) => (id === 'aws' ? AWS_TERRAIN : MAPTERHORN);

export const tileUrl = (p: DemProvider, z: number, x: number, y: number) =>
  p.url.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));

export const lonToTileX = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z;
export const latToTileY = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};

async function exists(url: string): Promise<boolean> {
  try { return (await fetch(url, { method: 'HEAD' })).ok; } catch { return false; }
}

/**
 * Picks the DEM for a bbox: Mapterhorn if reachable, at the highest zoom (≤ DEM_ZOOM_CAP) whose tiles
 * exist at the centre and all four corners, so the whole route has the same detail. Falls back to AWS.
 */
export async function chooseDem(bbox: [number, number, number, number]): Promise<DemChoice> {
  const [w, s, e, n] = bbox;
  const pts: [number, number][] = [[(w + e) / 2, (s + n) / 2], [w, s], [w, n], [e, s], [e, n]];
  const all = (z: number) => Promise.all(pts.map(([lon, lat]) =>
    exists(tileUrl(MAPTERHORN, z, Math.floor(lonToTileX(lon, z)), Math.floor(latToTileY(lat, z))))))
    .then(r => r.every(Boolean));
  // probe every zoom at once (one round trip), then take the highest contiguous one
  const zooms: number[] = [];
  for (let z = MAPTERHORN.baseMaxZoom; z <= DEM_ZOOM_CAP; z++) zooms.push(z);
  const ok = await Promise.all(zooms.map(all));
  if (!ok[0]) return { provider: 'aws', maxzoom: AWS_TERRAIN.baseMaxZoom };
  let k = 0;
  while (k + 1 < ok.length && ok[k + 1]) k++;
  return { provider: 'mapterhorn', maxzoom: zooms[k] };
}
