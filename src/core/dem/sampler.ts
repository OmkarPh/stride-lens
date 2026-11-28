/** Fetches Terrarium DEM tiles for a bounding box and samples them with bilinear interpolation.
 *  Used by the worker for the elevation check (D4) and camera planning (D6, D16). Provider: D23. */
import { type DemProvider, latToTileY, lonToTileX, tileUrl } from './sources';

async function loadTile(p: DemProvider, z: number, x: number, y: number): Promise<Float32Array | null> {
  try {
    const res = await fetch(tileUrl(p, z, x, y));
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob());   // PNG or WebP
    const S = p.tileSize;
    const c = new OffscreenCanvas(S, S);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0, S, S);
    const px = ctx.getImageData(0, 0, S, S).data;
    const out = new Float32Array(S * S);
    for (let i = 0; i < out.length; i++) {
      out[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;   // terrarium → metres
    }
    return out;
  } catch {
    return null;
  }
}

export interface DemSampler {
  sample(lon: number, lat: number): number;   // NaN where no tile
  zoom: number;
  tiles: number;
}

/**
 * bbox padded by padM metres; zoom starts at maxZoom (planning needs ~20–40 m, so ≤ 12) and is
 * reduced until at most maxTiles tiles are needed.
 */
export async function createDemSampler(
  provider: DemProvider, bbox: [number, number, number, number], padM = 5000, maxTiles = 64, maxZoom = 12,
): Promise<DemSampler> {
  const S = provider.tileSize;
  const padLat = padM / 111_320;
  const padLon = padM / (111_320 * Math.cos(((bbox[1] + bbox[3]) / 2) * Math.PI / 180));
  const [w, s, e, n] = [bbox[0] - padLon, bbox[1] - padLat, bbox[2] + padLon, bbox[3] + padLat];

  let z = maxZoom;
  let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
  for (; z >= 6; z--) {
    x0 = Math.floor(lonToTileX(w, z)); x1 = Math.floor(lonToTileX(e, z));
    y0 = Math.floor(latToTileY(n, z)); y1 = Math.floor(latToTileY(s, z));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= maxTiles) break;
  }
  const tiles = new Map<string, Float32Array | null>();
  const jobs: Promise<void>[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    jobs.push(loadTile(provider, z, x, y).then(t => { tiles.set(`${x}/${y}`, t); }));
  }
  await Promise.all(jobs);

  const px = (gx: number, gy: number): number => {
    const tx = Math.floor(gx / S), ty = Math.floor(gy / S);
    const t = tiles.get(`${tx}/${ty}`);
    if (!t) return NaN;
    return t[(gy - ty * S) * S + (gx - tx * S)];
  };

  return {
    zoom: z,
    tiles: [...tiles.values()].filter(Boolean).length,
    sample(lon, lat) {
      const fx = lonToTileX(lon, z) * S - 0.5, fy = latToTileY(lat, z) * S - 0.5;
      const ix = Math.floor(fx), iy = Math.floor(fy), dx = fx - ix, dy = fy - iy;
      const a = px(ix, iy), b = px(ix + 1, iy), c = px(ix, iy + 1), d = px(ix + 1, iy + 1);
      return (a * (1 - dx) + b * dx) * (1 - dy) + (c * (1 - dx) + d * dx) * dy;
    },
  };
}
