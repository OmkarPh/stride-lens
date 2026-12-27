import { STYLE_URL } from '../map/createMap';

const warmedKeys = new Set<string>();

function lonLatToTile(lon: number, lat: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
  return { x, y };
}

/**
 * Best-effort pre-warming of OpenFreeMap style + surrounding ~3-5 km vector tiles
 * (zooms 13-15) into the browser/WebView HTTP cache so maps remain visible if signal drops.
 */
export async function prewarmSurroundingTiles(lon: number, lat: number): Promise<void> {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
  const key = `${lon.toFixed(2)},${lat.toFixed(2)}`;
  if (warmedKeys.has(key)) return;
  warmedKeys.add(key);

  try {
    const styleRes = await fetch(STYLE_URL, { cache: 'force-cache' });
    if (!styleRes.ok) return;
    const styleJson = await styleRes.json() as {
      sources?: Record<string, { url?: string; tiles?: string[] }>;
    };

    const tileTemplates: string[] = [];
    for (const src of Object.values(styleJson.sources || {})) {
      if (Array.isArray(src.tiles) && src.tiles.length > 0) {
        tileTemplates.push(src.tiles[0]);
      } else if (src.url && src.url.startsWith('http')) {
        try {
          const tileJsonRes = await fetch(src.url, { cache: 'force-cache' });
          if (tileJsonRes.ok) {
            const tileJson = await tileJsonRes.json() as { tiles?: string[] };
            if (Array.isArray(tileJson.tiles) && tileJson.tiles.length > 0) {
              tileTemplates.push(tileJson.tiles[0]);
            }
          }
        } catch {
          // ignore
        }
      }
    }

    if (tileTemplates.length === 0) return;

    const urls: string[] = [];
    for (const zoom of [5, 8, 11, 13, 14, 15]) {
      const center = lonLatToTile(lon, lat, zoom);
      const radius = zoom === 15 ? 2 : zoom >= 13 ? 1 : 0;
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          for (const tpl of tileTemplates) {
            urls.push(
              tpl
                .replace('{z}', String(zoom))
                .replace('{x}', String(center.x + dx))
                .replace('{y}', String(center.y + dy)),
            );
          }
        }
      }
    }

    // Fetch with modest concurrency so we don't contend with UI map tiles
    const CONCURRENCY = 4;
    for (let i = 0; i < urls.length; i += CONCURRENCY) {
      await Promise.allSettled(
        urls.slice(i, i + CONCURRENCY).map(u => fetch(u, { cache: 'force-cache' })),
      );
    }
  } catch {
    // Offline or blocked; recording still works without cached tiles
  }
}
