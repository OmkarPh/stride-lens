import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type Map } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { SATELLITE_URL, STYLE_URL } from '../../core/map/createMap';
import { getGoogleDarkStyle } from '../../core/map/darkStyle';
import { isNativeRunRecorderAvailable } from '../../core/recording/nativeRecorder';
import { defaultRunTitle } from '../../core/recording/runRecorder';
import { shareRunToStrava } from '../../core/activity/exporters';
import { prewarmSurroundingTiles } from '../../core/recording/tileWarmup';
import type { ActivitySport, StoredActivity } from '../../core/activity/types';
import { distUnit, eleUnit, formatDistanceValue, formatElevationValue, formatPaceFromSecPerKm, paceUnit } from '../../core/util/units';
import { useActivitiesStore } from '../../state/activitiesStore';
import { getActiveMovingSec, useRecordingStore } from '../../state/recordingStore';
import { useStore } from '../../state/store';
import { useBackHandler } from './backHandler';
import { BottomSheet } from './BottomSheet';

interface Props {
  onGenerateFlyover: (activity: StoredActivity) => void;
  onToast: (msg: string) => void;
}

const SPORTS: Array<{ id: ActivitySport; label: string; icon: string }> = [
  { id: 'run', label: 'Run', icon: '🏃' },
  { id: 'trail_run', label: 'Trail', icon: '⛰️' },
  { id: 'walk', label: 'Walk', icon: '🚶' },
  { id: 'hike', label: 'Hike', icon: '🥾' },
];

async function resolveMapStyleSpec(
  style: 'dark' | 'light' | 'satellite',
): Promise<string | maplibregl.StyleSpecification> {
  if (style === 'satellite') {
    return {
      version: 8,
      sources: {
        sat: {
          type: 'raster',
          tiles: [SATELLITE_URL],
          tileSize: 256,
        },
      },
      layers: [{ id: 'sat', type: 'raster', source: 'sat' }],
    };
  }
  return style === 'light' ? STYLE_URL : getGoogleDarkStyle();
}

function ensureLiveRouteLayers(map: Map): void {
  const { points: curPoints, status: curStatus } = useRecordingStore.getState();
  if (!map.getSource('live-route')) {
    map.addSource('live-route', {
      type: 'geojson',
      data: {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: curPoints.map(p => [p.lon, p.lat]),
        },
      },
    });
  }
  if (!map.getLayer('live-route-casing')) {
    map.addLayer({
      id: 'live-route-casing',
      type: 'line',
      source: 'live-route',
      paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.85 },
      layout: { 'line-cap': 'round', 'line-join': 'round' },
    });
  }
  if (!map.getLayer('live-route-line')) {
    map.addLayer({
      id: 'live-route-line',
      type: 'line',
      source: 'live-route',
      paint: {
        'line-color': curStatus === 'paused' ? '#f59e0b' : '#FF5A1F',
        'line-width': 4.5,
      },
      layout: { 'line-cap': 'round', 'line-join': 'round' },
    });
  }
}

function computeBearingDeg(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const phi1 = (a.lat * Math.PI) / 180;
  const phi2 = (b.lat * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function createGpsPointerElement(): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.className = 'm-live-gps-pointer';
  wrap.innerHTML = `
    <svg class="m-live-gps-cone" width="96" height="96" viewBox="0 0 96 96" aria-hidden="true">
      <defs>
        <linearGradient id="sl-gps-cone-grad" x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stop-color="rgba(59, 130, 246, 0)" />
          <stop offset="100%" stop-color="rgba(59, 130, 246, 0.52)" />
        </linearGradient>
      </defs>
      <circle cx="48" cy="48" r="20" fill="rgba(59, 130, 246, 0.22)" />
      <path class="m-live-gps-beam" d="M 48 48 L 21 8 A 42 42 0 0 1 75 8 Z" fill="url(#sl-gps-cone-grad)" />
    </svg>
    <div class="m-live-gps-dot"></div>
  `;
  return wrap;
}

function fmtClock(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function RecordRunView({ onGenerateFlyover, onToast }: Props) {
  const isOpen = useRecordingStore(s => s.isOpen);
  const status = useRecordingStore(s => s.status);
  const sport = useRecordingStore(s => s.sport);
  const startTime = useRecordingStore(s => s.startTime);
  const pausedAccumulatedMs = useRecordingStore(s => s.pausedAccumulatedMs);
  const lastPauseAt = useRecordingStore(s => s.lastPauseAt);
  const points = useRecordingStore(s => s.points);
  const lastLocation = useRecordingStore(s => s.lastLocation);
  const distanceMeters = useRecordingStore(s => s.distanceMeters);
  const currentPaceSecPerKm = useRecordingStore(s => s.currentPaceSecPerKm);
  const gpsAccuracyMeters = useRecordingStore(s => s.gpsAccuracyMeters);
  const gpsError = useRecordingStore(s => s.gpsError);

  const setSport = useRecordingStore(s => s.setSport);
  const startRun = useRecordingStore(s => s.startRun);
  const pauseRun = useRecordingStore(s => s.pauseRun);
  const resumeRun = useRecordingStore(s => s.resumeRun);
  const discardRun = useRecordingStore(s => s.discardRun);
  const finishRun = useRecordingStore(s => s.finishRun);
  const closeRecorder = useRecordingStore(s => s.closeRecorder);
  const requestGpsEnable = useRecordingStore(s => s.requestGpsEnable);

  const addActivities = useActivitiesStore(s => s.addActivities);
  const loadActivityStreams = useActivitiesStore(s => s.loadActivityStreams);
  const renameActivity = useActivitiesStore(s => s.renameActivity);
  const removeActivity = useActivitiesStore(s => s.removeActivity);
  const units = useStore(s => s.layout.units);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const mapLoadedRef = useRef(false);
  const hadFixOnInitRef = useRef(false);
  const flewToInitialFixRef = useRef(false);
  const isFlyingRef = useRef(false);
  const headingDegRef = useRef<number | null>(null);
  const hasCompassRef = useRef(false);
  const appliedStyleRef = useRef<'dark' | 'light' | 'satellite'>('dark');

  const [mapStyle, setMapStyle] = useState<'dark' | 'light' | 'satellite'>('dark');
  const [followMode, setFollowMode] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [savedActivity, setSavedActivity] = useState<StoredActivity | null>(null);
  const [stravaShareBusy, setStravaShareBusy] = useState(false);
  const [discardSheetOpen, setDiscardSheetOpen] = useState(false);
  const [runTitle, setRunTitle] = useState('');
  const [visualMinimized, setVisualMinimized] = useState(true);
  const [countdown, setCountdown] = useState<string | null>(null);
  const countdownTimerRef = useRef<number | null>(null);

  const isLive = status === 'recording' || status === 'paused';
  const shouldKeepMounted = isOpen || isLive || Boolean(savedActivity);

  useEffect(() => {
    if (isOpen) {
      const id = window.requestAnimationFrame(() => setVisualMinimized(false));
      return () => window.cancelAnimationFrame(id);
    }
    setVisualMinimized(true);
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
    };
  }, []);

  const minimizeWithAnim = () => {
    setVisualMinimized(true);
    window.setTimeout(() => {
      closeRecorder();
    }, 280);
  };

  useBackHandler(isOpen || Boolean(savedActivity), () => {
    if (savedActivity) {
      setSavedActivity(null);
      return;
    }
    if (discardSheetOpen) {
      setDiscardSheetOpen(false);
      return;
    }
    minimizeWithAnim();
  });

  // Live 1s timer tick while recording
  useEffect(() => {
    if (!isOpen) return;
    const update = () => setElapsedSec(getActiveMovingSec({ status, startTime, pausedAccumulatedMs, lastPauseAt }));
    update();
    if (status !== 'recording') return;
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [isOpen, status, startTime, pausedAccumulatedMs, lastPauseAt]);

  // Initialize MapLibre map while RecordRunView is mounted
  useEffect(() => {
    if (!shouldKeepMounted || !mapContainerRef.current) return;
    let cancelled = false;
    mapLoadedRef.current = false;
    const focus = points[points.length - 1] ?? lastLocation;
    hadFixOnInitRef.current = Boolean(focus);
    flewToInitialFixRef.current = Boolean(focus);

    // If GPS is already locked, start at country level (zoom 4.5) and flyTo street level;
    // otherwise open statically at Marine Drive promenade until GPS locks in.
    const center: [number, number] = focus
      ? [focus.lon, focus.lat]
      : [72.8232, 18.9438];

    const init = async () => {
      const initialStyle = mapStyle;
      const styleSpec = await resolveMapStyleSpec(initialStyle);

      if (cancelled || !mapContainerRef.current) return;

      appliedStyleRef.current = initialStyle;
      const map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: styleSpec,
        center,
        zoom: focus ? 4.5 : 14.5,
        attributionControl: false,
      });
      mapRef.current = map;

      map.on('dragstart', () => setFollowMode(false));

      map.on('load', () => {
        mapLoadedRef.current = true;
        ensureLiveRouteLayers(map);

        if (focus) {
          void Promise.race([
            prewarmSurroundingTiles(focus.lon, focus.lat),
            new Promise<void>(r => window.setTimeout(r, 1100)),
          ]).then(() => {
            if (!cancelled && mapRef.current) {
              isFlyingRef.current = true;
              mapRef.current.once('moveend', () => { isFlyingRef.current = false; });
              mapRef.current.flyTo({ center: [focus.lon, focus.lat], zoom: 16, duration: 1300, curve: 1.25, essential: true });
            }
          });
        }
      });

      // Only show the GPS pointer once a real GPS fix exists (hide on Marine Drive fallback)
      if (focus) {
        const el = createGpsPointerElement();
        if (headingDegRef.current !== null) el.classList.add('has-heading');
        markerRef.current = new maplibregl.Marker({ element: el, rotationAlignment: 'map' })
          .setLngLat([focus.lon, focus.lat])
          .setRotation(headingDegRef.current ?? 0)
          .addTo(map);
      }
    };

    void init();

    return () => {
      cancelled = true;
      markerRef.current?.remove();
      markerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
      mapLoadedRef.current = false;
      flewToInitialFixRef.current = false;
    };
  }, [shouldKeepMounted]);

  // Swap Dark / Light / Satellite style in-place without recreating the map or re-running zoom-in
  useEffect(() => {
    const map = mapRef.current;
    if (!shouldKeepMounted || !map || appliedStyleRef.current === mapStyle) return;
    let cancelled = false;
    appliedStyleRef.current = mapStyle;
    void resolveMapStyleSpec(mapStyle).then(styleSpec => {
      if (cancelled || !mapRef.current) return;
      mapLoadedRef.current = false;
      map.once('style.load', () => {
        if (cancelled) return;
        mapLoadedRef.current = true;
        ensureLiveRouteLayers(map);
      });
      map.setStyle(styleSpec);
    });
    return () => { cancelled = true; };
  }, [shouldKeepMounted, mapStyle]);

  // Listen to device compass orientation for real-time Google Maps style directional cone
  useEffect(() => {
    if (!shouldKeepMounted) return;
    let hasAbsoluteEvent = false;
    let lastRenderAt = 0;
    let lastRenderedDeg: number | null = null;

    const applySmoothedHeading = (rawDeg: number) => {
      const prev = headingDegRef.current;
      let next: number;
      if (prev === null) {
        next = rawDeg;
      } else {
        const delta = ((rawDeg - prev + 540) % 360) - 180;
        if (Math.abs(delta) < 1.5) return;
        next = (prev + delta * 0.16 + 360) % 360;
      }
      hasCompassRef.current = true;
      headingDegRef.current = next;

      const now = performance.now();
      if (now - lastRenderAt < 50) return;
      if (lastRenderedDeg !== null) {
        const renderDelta = ((next - lastRenderedDeg + 540) % 360) - 180;
        if (Math.abs(renderDelta) < 1.5) return;
      }
      lastRenderAt = now;
      lastRenderedDeg = next;

      const marker = markerRef.current;
      if (marker) {
        marker.setRotation(next);
        marker.getElement().classList.add('has-heading');
      }
    };

    const onAbsolute = (ev: Event) => {
      const e = ev as DeviceOrientationEvent;
      if (typeof e.alpha !== 'number' || !Number.isFinite(e.alpha)) return;
      hasAbsoluteEvent = true;
      applySmoothedHeading((360 - e.alpha) % 360);
    };

    const onRelativeOrIos = (ev: Event) => {
      if (hasAbsoluteEvent) return;
      const e = ev as DeviceOrientationEvent & { webkitCompassHeading?: number };
      if (typeof e.webkitCompassHeading === 'number' && Number.isFinite(e.webkitCompassHeading)) {
        applySmoothedHeading(e.webkitCompassHeading);
      } else if (e.absolute && typeof e.alpha === 'number' && Number.isFinite(e.alpha)) {
        applySmoothedHeading((360 - e.alpha) % 360);
      }
    };

    window.addEventListener('deviceorientationabsolute', onAbsolute);
    window.addEventListener('deviceorientation', onRelativeOrIos);
    return () => {
      window.removeEventListener('deviceorientationabsolute', onAbsolute);
      window.removeEventListener('deviceorientation', onRelativeOrIos);
    };
  }, [shouldKeepMounted]);

  // Update live route polyline + pulsing blue location marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !shouldKeepMounted) return;

    if (!hasCompassRef.current && points.length >= 2) {
      headingDegRef.current = computeBearingDeg(points[points.length - 2], points[points.length - 1]);
    }

    const latest = points[points.length - 1] ?? lastLocation;
    if (latest) {
      if (!markerRef.current) {
        const el = createGpsPointerElement();
        if (headingDegRef.current !== null) el.classList.add('has-heading');
        markerRef.current = new maplibregl.Marker({ element: el, rotationAlignment: 'map' })
          .setLngLat([latest.lon, latest.lat])
          .setRotation(headingDegRef.current ?? 0)
          .addTo(map);
      } else {
        markerRef.current.setLngLat([latest.lon, latest.lat]);
        if (headingDegRef.current !== null) {
          markerRef.current.setRotation(headingDegRef.current);
          markerRef.current.getElement().classList.add('has-heading');
        }
      }

      if (!flewToInitialFixRef.current) {
        flewToInitialFixRef.current = true;
        // Pre-warm destination & zoom-arc tiles (max 1100ms) so flyTo has zero blank canvas
        void Promise.race([
          prewarmSurroundingTiles(latest.lon, latest.lat),
          new Promise<void>(r => window.setTimeout(r, 1100)),
        ]).then(() => {
          if (mapRef.current) {
            isFlyingRef.current = true;
            mapRef.current.once('moveend', () => { isFlyingRef.current = false; });
            mapRef.current.flyTo({ center: [latest.lon, latest.lat], zoom: 16, duration: 1400, curve: 1.25, essential: true });
          }
        });
      } else if (followMode && !isFlyingRef.current) {
        map.easeTo({ center: [latest.lon, latest.lat], zoom: Math.max(map.getZoom(), 15.5), duration: 450 });
      }
    }

    if (mapLoadedRef.current) {
      const src = map.getSource('live-route') as GeoJSONSource | undefined;
      if (src) {
        src.setData({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: points.map(p => [p.lon, p.lat]),
          },
        });
      }
      if (map.getLayer('live-route-line')) {
        map.setPaintProperty('live-route-line', 'line-color', status === 'paused' ? '#f59e0b' : '#FF5A1F');
      }
    }
  }, [isOpen, points, lastLocation, followMode, status]);

  if (!shouldKeepMounted) return null;

  const avgPaceSecPerKm = distanceMeters > 30 && elapsedSec > 0
    ? Math.round(elapsedSec / (distanceMeters / 1000))
    : 0;

  const gpsLabel = gpsError
    ? 'Location Blocked'
    : gpsAccuracyMeters === null
      ? 'Searching GPS...'
      : gpsAccuracyMeters <= 12
        ? `Strong GPS (±${gpsAccuracyMeters}m)`
        : gpsAccuracyMeters <= 25
          ? `Good GPS (±${gpsAccuracyMeters}m)`
          : `Weak GPS (±${gpsAccuracyMeters}m)`;

  const handleAutoFinishAndSave = async () => {
    const defaultTitle = defaultRunTitle(sport, startTime || Date.now());
    const candidate = await finishRun(defaultTitle);
    if (!candidate) {
      onToast('Run was too short to save (need at least 2 GPS points).');
      return;
    }
    const { added } = await addActivities([candidate], { skipDuplicates: false });
    const saved = added[0];
    if (saved) {
      setRunTitle(saved.name);
      setSavedActivity(saved);
    }
  };

  const handleTitleBlur = () => {
    if (!savedActivity) return;
    const trimmed = runTitle.trim();
    if (trimmed && trimmed !== savedActivity.name) {
      void renameActivity(savedActivity.id, trimmed);
      setSavedActivity({ ...savedActivity, name: trimmed });
    }
  };

  const handleStartWithCountdown = async () => {
    if (countdown) return;
    const ok = await requestGpsEnable({ skipInitialFix: true });
    if (!ok) return;

    const seq = ['3', '2', '1', 'GO!'];
    let idx = 0;
    setCountdown(seq[0]);

    if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
    countdownTimerRef.current = window.setInterval(() => {
      idx += 1;
      if (idx < seq.length) {
        setCountdown(seq[idx]);
      } else {
        if (countdownTimerRef.current) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdown(null);
        void startRun();
      }
    }, 560);
  };

  const recenter = () => {
    setFollowMode(true);
    const latest = points[points.length - 1] ?? lastLocation;
    if (latest && mapRef.current) {
      mapRef.current.easeTo({ center: [latest.lon, latest.lat], zoom: 16, duration: 400 });
    }
  };

  return (
    <>
      {(isOpen || isLive) && (
        <div
          className={`m-record-overlay ${visualMinimized ? 'minimized' : ''}`}
          data-testid="record-run-view"
        >
          <div className="m-record-map-wrap">
            <div ref={mapContainerRef} className="m-record-map" />

            <div className="m-record-topbar">
              <button
                type="button"
                className="m-record-chip"
                onClick={minimizeWithAnim}
              >
                ← {isLive ? 'Minimize' : 'Back'}
              </button>

              <span className={`m-record-gps-pill ${status === 'paused' ? 'paused' : gpsError ? 'error' : ''}`}>
                {status === 'paused' ? '⏸ PAUSED' : `● ${gpsLabel}`}
              </span>
            </div>

        <div className="m-record-map-actions">
          <button
            type="button"
            className="m-record-chip"
            data-testid="record-map-style-btn"
            onClick={() => setMapStyle(s => (s === 'dark' ? 'light' : s === 'light' ? 'satellite' : 'dark'))}
            aria-label="Switch map style"
          >
            {mapStyle === 'dark' ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            ) : mapStyle === 'light' ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="2" y1="12" x2="22" y2="12" />
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
              </svg>
            )}
            <span>{mapStyle === 'dark' ? 'Dark' : mapStyle === 'light' ? 'Light' : 'Satellite'}</span>
          </button>

          <button
            type="button"
            className={`m-record-icon-btn ${followMode ? 'active' : ''}`}
            onClick={recenter}
            title="Center on my location"
            aria-label="Center on my location"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="7" />
              <circle cx="12" cy="12" r="2.5" fill="currentColor" />
              <line x1="12" y1="2" x2="12" y2="5" />
              <line x1="12" y1="19" x2="12" y2="22" />
              <line x1="2" y1="12" x2="5" y2="12" />
              <line x1="19" y1="12" x2="22" y2="12" />
            </svg>
          </button>
        </div>

        {countdown && (
          <div className="m-countdown-overlay" aria-live="assertive">
            <div key={countdown} className="m-countdown-num">{countdown}</div>
          </div>
        )}
      </div>

      <div className="m-record-hud">
        {gpsError && (
          <div className="m-record-error" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span style={{ textAlign: 'left' }}>{gpsError}</span>
            <button
              type="button"
              className="m-pill-btn"
              onClick={() => void requestGpsEnable()}
              style={{ flexShrink: 0 }}
            >
              Turn On GPS
            </button>
          </div>
        )}

        {status === 'ready' || status === 'idle' ? (
          <>
            <div className="m-record-sports">
              {SPORTS.map(s => (
                <button
                  key={s.id}
                  type="button"
                  className={`m-record-sport-tile ${sport === s.id ? 'active' : ''}`}
                  aria-pressed={sport === s.id}
                  onClick={() => setSport(s.id)}
                >
                  <span className="m-record-sport-tile-ico" aria-hidden="true">{s.icon}</span>
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
            <p className="m-record-subnote">
              {isNativeRunRecorderAvailable()
                ? 'Surrounding map area caches automatically for offline runs.'
                : 'Keep screen on in browser · Use Android app for pocket mode.'}
            </p>
            <button
              type="button"
              className="m-btn-primary"
              data-testid="record-start-btn"
              disabled={Boolean(countdown)}
              onClick={() => void handleStartWithCountdown()}
            >
              <span>{countdown ? 'Starting…' : `Start ${SPORTS.find(x => x.id === sport)?.label || 'Run'}`}</span>
              <span>▶</span>
            </button>
          </>
        ) : (
          <>
            <div className="m-record-stats-grid">
              <div className="m-record-stat">
                <small>Distance</small>
                <b>{formatDistanceValue(distanceMeters, units, 2)} <span>{distUnit(units)}</span></b>
              </div>
              <div className="m-record-stat">
                <small>Moving Time</small>
                <b>{fmtClock(elapsedSec)}</b>
              </div>
              <div className="m-record-stat">
                <small>Current Pace</small>
                <b>{currentPaceSecPerKm > 0 ? formatPaceFromSecPerKm(currentPaceSecPerKm, units) : '--:--'} <span>{paceUnit(units)}</span></b>
              </div>
              <div className="m-record-stat">
                <small>Avg Pace</small>
                <b>{avgPaceSecPerKm > 0 ? formatPaceFromSecPerKm(avgPaceSecPerKm, units) : '--:--'} <span>{paceUnit(units)}</span></b>
              </div>
            </div>

            {!isNativeRunRecorderAvailable() && status === 'recording' && (
              <p className="m-record-subnote">
                Keep screen on in browser · Use Android app for pocket mode
              </p>
            )}

            {status === 'recording' ? (
              <button
                type="button"
                className="m-btn-outline"
                data-testid="record-pause-btn"
                onClick={() => void pauseRun()}
              >
                <span>⏸ Pause</span>
              </button>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="m-record-paused-row">
                  <button
                    type="button"
                    className="m-btn-primary"
                    data-testid="record-resume-btn"
                    onClick={() => void resumeRun()}
                  >
                    ▶ Resume
                  </button>
                  <button
                    type="button"
                    className="m-record-finish-btn"
                    data-testid="record-finish-btn"
                    onClick={() => void handleAutoFinishAndSave()}
                  >
                    ■ Finish
                  </button>
                </div>
                <button
                  type="button"
                  className="m-record-discard-link"
                  onClick={() => setDiscardSheetOpen(true)}
                >
                  Discard Run
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Discard Confirm Sheet */}
      <BottomSheet open={discardSheetOpen} onClose={() => setDiscardSheetOpen(false)} testId="record-discard-sheet">
        <b style={{ fontSize: 16, color: '#ff7a7a' }}>Discard this run?</b>
        <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0, lineHeight: 1.5 }}>
          Your recorded GPS track ({formatDistanceValue(distanceMeters, units, 2)} {distUnit(units)}) will be permanently deleted.
        </p>
        <div className="m-record-paused-row">
          <button type="button" className="m-btn-outline" onClick={() => setDiscardSheetOpen(false)}>
            Keep Recording
          </button>
          <button
            type="button"
            className="m-btn-primary"
            style={{ background: '#dc2626' }}
            onClick={() => {
              setDiscardSheetOpen(false);
              void discardRun();
            }}
          >
            Discard
          </button>
        </div>
      </BottomSheet>
        </div>
      )}

      {/* Post-Run Summary Sheet (Auto-Saved!) */}
      <BottomSheet
        open={Boolean(savedActivity)}
        onClose={() => {
          handleTitleBlur();
          setSavedActivity(null);
        }}
        testId="record-finish-sheet"
      >
        {savedActivity && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <b style={{ fontSize: 16 }}>Run Saved 🎉</b>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#2ed47a' }}>Saved to Timeline</span>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--muted)', marginBottom: 6 }}>
                Activity Title (auto-saves on edit)
              </label>
              <input
                type="text"
                className="m-finish-title-input"
                value={runTitle}
                onChange={e => setRunTitle(e.target.value)}
                onBlur={handleTitleBlur}
                placeholder="Name your run…"
              />
            </div>

            <div className="m-record-stats-grid">
              <div className="m-record-stat">
                <small>Distance</small>
                <b>{formatDistanceValue(savedActivity.distanceMeters, units, 2)} <span>{distUnit(units)}</span></b>
              </div>
              <div className="m-record-stat">
                <small>Moving Time</small>
                <b>{fmtClock(savedActivity.durationSec)}</b>
              </div>
              <div className="m-record-stat">
                <small>Avg Pace</small>
                <b>{savedActivity.avgPaceSecPerKm > 0 ? formatPaceFromSecPerKm(savedActivity.avgPaceSecPerKm, units) : '--:--'} <span>{paceUnit(units)}</span></b>
              </div>
              <div className="m-record-stat">
                <small>Elevation Gain</small>
                <b>+{formatElevationValue(savedActivity.elevationGainMeters, units)} <span>{eleUnit(units)}</span></b>
              </div>
            </div>

            <button
              type="button"
              className="m-btn-primary"
              onClick={() => {
                handleTitleBlur();
                const act = { ...savedActivity, name: runTitle.trim() || savedActivity.name };
                setSavedActivity(null);
                onGenerateFlyover(act);
              }}
            >
              <span>Share / Launch 3D Flyover</span>
              <span>🎬</span>
            </button>

            <button
              type="button"
              className="m-btn-outline"
              disabled={stravaShareBusy}
              style={{ width: '100%', height: 42, borderColor: 'rgba(252, 76, 2, 0.5)', color: '#fc4c02' }}
              onClick={async () => {
                handleTitleBlur();
                const act = { ...savedActivity, name: runTitle.trim() || savedActivity.name };
                setStravaShareBusy(true);
                try {
                  const raw = await loadActivityStreams(act.id);
                  if (!raw || raw.lat.length < 2) {
                    onToast('No GPS stream available to share.');
                    return;
                  }
                  const res = await shareRunToStrava(act, raw);
                  if (!res.shared) {
                    onToast(`Downloaded ${res.fileName} — upload it to Strava.`);
                  }
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Could not share to Strava.');
                } finally {
                  setStravaShareBusy(false);
                }
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169" />
              </svg>
              <span>{stravaShareBusy ? 'Preparing GPX…' : 'Share to Strava (.gpx)'}</span>
            </button>
            <button
              type="button"
              className="m-btn-outline"
              onClick={() => {
                handleTitleBlur();
                setSavedActivity(null);
              }}
            >
              Done
            </button>
            <button
              type="button"
              className="m-record-discard-link"
              onClick={() => {
                const id = savedActivity.id;
                setSavedActivity(null);
                void removeActivity(id);
                onToast('Recorded run discarded.');
              }}
            >
              Discard Run
            </button>
          </>
        )}
      </BottomSheet>
    </>
  );
}
