import { useEffect, useRef, useState } from 'react';
import maplibregl, { type Map } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { SATELLITE_URL, STYLE_URL } from '../../core/map/createMap';
import { pointFeature } from '../../core/map/route';

interface Props {
  points: [number, number][];
}

function createCheckerIcon(): { width: number; height: number; data: Uint8Array } {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const r = size / 2;
  const border = 4.5;

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(r, r, r - 1, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(r, r, r - border - 1, 0, Math.PI * 2);
  ctx.clip();
  const cell = (size - border * 2) / 3;
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#111827' : '#FFFFFF';
      ctx.fillRect(border + col * cell, border + row * cell, cell + 0.5, cell + 0.5);
    }
  }
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(imgData.data.buffer) };
}

function computeBounds(points: [number, number][]): [[number, number], [number, number]] {
  let minLon = Infinity, maxLon = -Infinity;
  let minLat = Infinity, maxLat = -Infinity;
  for (const [lon, lat] of points) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return [[minLon, minLat], [maxLon, maxLat]];
}

export function InteractiveRouteMap({ points }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map | null>(null);
  const [mapStyle, setMapStyle] = useState<'outdoor' | 'satellite'>('outdoor');

  const fitRoute = () => {
    const map = mapRef.current;
    if (!map || points.length < 2) return;
    map.fitBounds(
      computeBounds(points),
      { padding: 42, duration: 350, maxZoom: 16, bearing: 0, pitch: 0 },
    );
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el || points.length < 2) return;

    const map = new maplibregl.Map({
      container: el,
      style: STYLE_URL,
      bounds: computeBounds(points),
      fitBoundsOptions: { padding: 42, maxZoom: 16 },
      attributionControl: false,
    });
    mapRef.current = map;

    map.on('styleimagemissing', e => {
      if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
    });

    let rafId = 0;
    let fallbackTimer = 0;
    let disposed = false;

    map.on('load', () => {
      if (disposed) return;
      const layers = map.getStyle().layers;
      const firstSymbol = layers.find(l => l.type === 'symbol')?.id;

      if (mapStyle === 'satellite') {
        map.addSource('sat', { type: 'raster', tiles: [SATELLITE_URL], tileSize: 256, maxzoom: 19 });
        const firstRoad = layers.find(l => /road|highway|tunnel|bridge|transportation|aeroway|rail/.test(l.id))?.id ?? firstSymbol;
        map.addLayer({
          id: 'sat',
          type: 'raster',
          source: 'sat',
          paint: { 'raster-fade-duration': 0 },
        }, firstRoad);
        for (const l of layers) {
          if (l.type === 'fill' || l.type === 'fill-extrusion') map.setLayoutProperty(l.id, 'visibility', 'none');
        }
      }

      map.addSource('detail-route', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: [] },
        },
      });
      map.addLayer({
        id: 'detail-route-casing',
        type: 'line',
        source: 'detail-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#FFFFFF', 'line-opacity': 1, 'line-width': 8 },
      });
      map.addLayer({
        id: 'detail-route-line',
        type: 'line',
        source: 'detail-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#FF5A1F', 'line-width': 5 },
      });

      const src = map.getSource('detail-route') as maplibregl.GeoJSONSource | undefined;
      if (src) {
        let started = false;
        const startDrawIn = () => {
          if (disposed || started) return;
          started = true;
          window.clearTimeout(fallbackTimer);
          if (points.length <= 2) {
            src.setData({
              type: 'Feature',
              properties: {},
              geometry: { type: 'LineString', coordinates: points },
            });
            return;
          }
          const t0 = performance.now();
          const DURATION = 2000;
          const step = (now: number) => {
            if (disposed) return;
            const p = Math.min(1, (now - t0) / DURATION);
            const eased = 1 - Math.pow(1 - p, 3);
            const count = Math.max(2, Math.round(eased * points.length));
            src.setData({
              type: 'Feature',
              properties: {},
              geometry: { type: 'LineString', coordinates: points.slice(0, count) },
            });
            if (p < 1) rafId = requestAnimationFrame(step);
          };
          rafId = requestAnimationFrame(step);
        };

        // Wait until initial map tiles finish loading & rendering (with 1.2s safety fallback)
        map.once('idle', startDrawIn);
        fallbackTimer = window.setTimeout(startDrawIn, 1200);
      }

      map.addSource('detail-start', { type: 'geojson', data: pointFeature(points[0]) });
      map.addLayer({
        id: 'detail-start',
        type: 'circle',
        source: 'detail-start',
        paint: {
          'circle-radius': 7,
          'circle-color': '#2ED47A',
          'circle-stroke-color': '#FFFFFF',
          'circle-stroke-width': 2.5,
        },
      });

      if (!map.hasImage('detail-finish-checker')) {
        map.addImage('detail-finish-checker', createCheckerIcon());
      }
      map.addSource('detail-finish', { type: 'geojson', data: pointFeature(points[points.length - 1]) });
      map.addLayer({
        id: 'detail-finish',
        type: 'symbol',
        source: 'detail-finish',
        layout: {
          'icon-image': 'detail-finish-checker',
          'icon-size': 0.42,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      });
    });

    return () => {
      disposed = true;
      window.clearTimeout(fallbackTimer);
      if (rafId) cancelAnimationFrame(rafId);
      map.remove();
      mapRef.current = null;
    };
  }, [points, mapStyle]);

  return (
    <div style={{ position: 'relative', width: '100%', height: 300, background: 'var(--panel-2)' }}>
      <div
        ref={containerRef}
        data-testid="run-detail-interactive-map"
        style={{ width: '100%', height: '100%' }}
      />
      <div style={{
        position: 'absolute',
        top: 10,
        right: 10,
        zIndex: 5,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        gap: 8,
      }}>
        <button
          type="button"
          data-testid="run-detail-map-toggle"
          onClick={() => setMapStyle(s => (s === 'outdoor' ? 'satellite' : 'outdoor'))}
          title={mapStyle === 'outdoor' ? 'Switch to Satellite view' : 'Switch to Outdoor view'}
          aria-label={mapStyle === 'outdoor' ? 'Switch to Satellite view' : 'Switch to Outdoor view'}
          style={{
            height: 30,
            padding: '0 10px',
            borderRadius: 999,
            border: '1px solid rgba(255, 255, 255, 0.25)',
            background: 'rgba(11, 13, 17, 0.72)',
            backdropFilter: 'blur(8px)',
            color: '#ffffff',
            fontSize: 11,
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            cursor: 'pointer',
          }}
        >
          <span>{mapStyle === 'outdoor' ? '🗺️' : '🛰️'}</span>
          <span>{mapStyle === 'outdoor' ? 'Outdoor' : 'Satellite'}</span>
        </button>
        <button
          type="button"
          data-testid="run-detail-map-focus"
          onClick={fitRoute}
          title="Reset view to route"
          aria-label="Reset view to route"
          style={{
            width: 34,
            height: 34,
            padding: 0,
            borderRadius: '50%',
            border: '1px solid rgba(255, 255, 255, 0.25)',
            background: 'rgba(11, 13, 17, 0.72)',
            backdropFilter: 'blur(8px)',
            color: '#ffffff',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <circle cx="12" cy="12" r="3.5" />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
            <circle cx="12" cy="12" r="7" opacity="0.55" />
          </svg>
        </button>
      </div>
    </div>
  );
}
