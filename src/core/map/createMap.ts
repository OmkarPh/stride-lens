import maplibregl, { type Map, type RasterDEMSourceSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MAPTERHORN, providerById, type DemChoice } from '../dem/sources';

// Free, key-less tile sources; Esri World Imagery CORS verified so the canvas can be read back for export (D2, D22).
export const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
export const DARK_STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
export const SATELLITE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

export type MapStyle = 'vector' | 'satellite';

export interface MapOptions {
  mode: 'preview' | 'export';
  style: MapStyle;
  exaggeration: number;
  /** Overrides the default pixel ratio (preview renders a virtual output-sized map scaled down). */
  pixelRatio?: number;
}

export async function createMap(container: HTMLElement, o: MapOptions): Promise<Map> {
  const map = new maplibregl.Map({
    container,
    style: STYLE_URL,
    center: [0, 20],
    zoom: 1.5,
    maxPitch: 85,
    interactive: false,           // frames drive the camera; no user panning
    attributionControl: false,    // attribution is drawn by the overlay renderer so it is in the video (D10)
    fadeDuration: 0,              // no label fade between frames
    maxTileCacheSize: 1500,       // keep tiles for the whole route in memory
    pixelRatio: o.pixelRatio ?? (o.mode === 'export' ? 1 : Math.min(window.devicePixelRatio, 2)),
    canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },   // export reads the canvas back (D9)
    centerClampedToGround: false, // the planner supplies exact target altitudes (D6)
  });
  // The OpenFreeMap style references a few icons its sprite lacks; supply a blank one instead of warning (B8).
  map.on('styleimagemissing', e => {
    if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
  });
  // Suppress noisy non-fatal OpenFreeMap vector-tile expression null warnings from the worker.
  map.on('error', e => {
    const msg = e?.error?.message ?? '';
    if (msg.includes('Expected value to be of type')) return;
    console.error(e.error || e);
  });
  await map.once('load');

  // Default DEM until the track's own choice arrives (setDemSource). D23
  const dem = demSpec({ provider: 'mapterhorn', maxzoom: MAPTERHORN.baseMaxZoom });
  map.addSource('dem', dem);
  map.addSource('dem-hs', { ...dem });
  current.set(map, 'mapterhorn/12');
  map.setTerrain({ source: 'dem', exaggeration: o.exaggeration });

  const layers = map.getStyle().layers;
  const firstSymbol = layers.find(l => l.type === 'symbol')?.id;

  if (o.style === 'satellite') {
    // Esri World Imagery provides sub-meter resolution up to zoom 19 (D22).
    map.addSource('sat', { type: 'raster', tiles: [SATELLITE_URL], tileSize: 256, maxzoom: 19 });
    const firstRoad = layers.find(l => /road|highway|tunnel|bridge|transportation|aeroway|rail/.test(l.id))?.id ?? firstSymbol;
    // Overlay subtle hillshade over satellite to emphasize 3D ridges and terrain relief (D22).
    map.addLayer({ id: 'sat', type: 'raster', source: 'sat',
      paint: { 'raster-fade-duration': 0, 'raster-contrast': 0.08, 'raster-saturation': 0.08 } }, firstRoad);
    map.addLayer({ id: 'hillshade', type: 'hillshade', source: 'dem-hs',
      paint: { 'hillshade-exaggeration': 0.28, 'hillshade-shadow-color': '#000000',
               'hillshade-highlight-color': '#FFFFFF', 'hillshade-accent-color': '#000000' } }, firstRoad);
    for (const l of layers) {
      if (l.type === 'fill' || l.type === 'fill-extrusion') map.setLayoutProperty(l.id, 'visibility', 'none');
      if (l.type === 'line' && /road|highway|tunnel|bridge|path|track/.test(l.id)) map.setPaintProperty(l.id, 'line-opacity', 0.35);
    }
  } else {
    map.addLayer(
      { id: 'hillshade', type: 'hillshade', source: 'dem-hs', paint: { 'hillshade-exaggeration': 0.4 } },
      firstSymbol,
    );
  }

  // Fog only right at the horizon: the old ground blend (0.35) washed the top half of the frame white (D24).
  map.setSky({
    'sky-color': '#6FA8DC', 'horizon-color': '#DCEBF5', 'fog-color': '#E6EEF2',
    'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.1, 'fog-ground-blend': 1,
  });
  return map;
}

const current = new WeakMap<Map, string>();

function demSpec(c: DemChoice): RasterDEMSourceSpecification {
  const p = providerById(c.provider);
  return { type: 'raster-dem', tiles: [p.url], tileSize: p.tileSize, encoding: 'terrarium', maxzoom: c.maxzoom };
}

const HILLSHADE_PAINT = ['hillshade-exaggeration', 'hillshade-shadow-color', 'hillshade-highlight-color',
  'hillshade-accent-color'] as const;

/**
 * Switches terrain + hillshade to the DEM chosen for the current track (provider and max zoom, D23).
 * MapLibre can't change a source's tiles in place, so the sources and the hillshade layer are re-created.
 */
export function setDemSource(map: Map, c: DemChoice) {
  const key = `${c.provider}/${c.maxzoom}`;
  if (current.get(map) === key) return;
  current.set(map, key);
  const exaggeration = map.getTerrain()?.exaggeration ?? 1;
  const layers = map.getStyle().layers;
  const i = layers.findIndex(l => l.id === 'hillshade');
  const before = i >= 0 ? layers[i + 1]?.id : undefined;
  const paint: Record<string, unknown> = {};
  if (i >= 0) for (const k of HILLSHADE_PAINT) {
    const v = map.getPaintProperty('hillshade', k);
    if (v !== undefined) paint[k] = v;            // unset properties come back undefined and fail validation
  }
  map.setTerrain(null);
  if (i >= 0) map.removeLayer('hillshade');
  map.removeSource('dem'); map.removeSource('dem-hs');
  const spec = demSpec(c);
  map.addSource('dem', spec);
  map.addSource('dem-hs', { ...spec });
  if (i >= 0) map.addLayer({ id: 'hillshade', type: 'hillshade', source: 'dem-hs', paint }, before);
  map.setTerrain({ source: 'dem', exaggeration });
}
