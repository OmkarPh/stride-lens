import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import type { ActivitySport, ParsedActivityCandidate } from '../core/activity/types';
import {
  buildRecordedCandidate,
  computeElevationGain,
  computeRollingPaceSecPerKm,
  defaultRunTitle,
  evaluateCandidatePoint,
  type RecordedPoint,
} from '../core/recording/runRecorder';
import { isNativeRunRecorderAvailable, NativeRunRecorder } from '../core/recording/nativeRecorder';
import { prewarmSurroundingTiles } from '../core/recording/tileWarmup';

export type RecordingStatus = 'idle' | 'ready' | 'recording' | 'paused';

const CHECKPOINT_KEY = 'stridelens:active_run_v1';

interface SavedCheckpoint {
  status: 'recording' | 'paused';
  sport: ActivitySport;
  startTime: number;
  pausedAccumulatedMs: number;
  lastPauseAt: number;
  points: RecordedPoint[];
}

import { create } from 'zustand';

interface RecordingState {
  isOpen: boolean;
  status: RecordingStatus;
  sport: ActivitySport;
  startTime: number;
  pausedAccumulatedMs: number;
  lastPauseAt: number;
  points: RecordedPoint[];
  lastLocation: RecordedPoint | null;
  distanceMeters: number;
  elevationGainMeters: number;
  currentPaceSecPerKm: number;
  gpsAccuracyMeters: number | null;
  gpsError: string | null;

  openRecorder: () => void;
  requestGpsEnable: (opts?: { skipInitialFix?: boolean }) => Promise<boolean>;
  closeRecorder: () => void;
  setSport: (sport: ActivitySport) => void;
  startRun: () => Promise<boolean>;
  pauseRun: () => Promise<void>;
  resumeRun: () => Promise<void>;
  discardRun: () => Promise<void>;
  finishRun: (customName?: string) => Promise<ParsedActivityCandidate | null>;
  restoreActiveRun: () => Promise<void>;
}

let webWatchId: number | null = null;
let wakeLock: { release?: () => Promise<void> } | null = null;
let wakeVisibilityHandler: (() => void) | null = null;
let nativePointSub: { remove: () => Promise<void> } | null = null;
let nativeStateSub: { remove: () => Promise<void> } | null = null;

async function acquireWakeLock() {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> } };
    if (nav.wakeLock) wakeLock = await nav.wakeLock.request('screen');
  } catch { /* optional */ }
}

function attachWakeLockVisibility(isStillRecording: () => boolean) {
  if (typeof document === 'undefined' || wakeVisibilityHandler) return;
  wakeVisibilityHandler = () => {
    if (document.visibilityState === 'visible' && isStillRecording()) {
      void acquireWakeLock();
    }
  };
  document.addEventListener('visibilitychange', wakeVisibilityHandler);
}

async function releaseWakeLock() {
  if (typeof document !== 'undefined' && wakeVisibilityHandler) {
    document.removeEventListener('visibilitychange', wakeVisibilityHandler);
    wakeVisibilityHandler = null;
  }
  try {
    await wakeLock?.release?.();
  } catch { /* ignore */ }
  wakeLock = null;
}

function stopWebWatch() {
  if (webWatchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
    navigator.geolocation.clearWatch(webWatchId);
    webWatchId = null;
  }
}

async function clearNativeListeners() {
  await nativePointSub?.remove().catch(() => {});
  await nativeStateSub?.remove().catch(() => {});
  nativePointSub = null;
  nativeStateSub = null;
}

export function getActiveMovingSec(state: Pick<RecordingState, 'status' | 'startTime' | 'pausedAccumulatedMs' | 'lastPauseAt'>, nowMs = Date.now()): number {
  if (!state.startTime) return 0;
  const currentPauseMs = state.status === 'paused' && state.lastPauseAt > 0 ? Math.max(0, nowMs - state.lastPauseAt) : 0;
  return Math.max(0, Math.floor((nowMs - state.startTime - state.pausedAccumulatedMs - currentPauseMs) / 1000));
}

export const useRecordingStore = create<RecordingState>((set, get) => ({
  isOpen: false,
  status: 'idle',
  sport: 'run',
  startTime: 0,
  pausedAccumulatedMs: 0,
  lastPauseAt: 0,
  points: [],
  lastLocation: null,
  distanceMeters: 0,
  elevationGainMeters: 0,
  currentPaceSecPerKm: 0,
  gpsAccuracyMeters: null,
  gpsError: null,

  openRecorder: () => {
    const cur = get().status;
    set({
      isOpen: true,
      status: cur === 'idle' ? 'ready' : cur,
      gpsError: null,
    });

    // Start preview GPS lock on Web (or check permissions on Android) when opening Record screen
    if (!isNativeRunRecorderAvailable() && typeof navigator !== 'undefined' && navigator.geolocation) {
      stopWebWatch();
      webWatchId = navigator.geolocation.watchPosition(
        pos => {
          const pt: RecordedPoint = {
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            ele: pos.coords.altitude ?? NaN,
            time: pos.timestamp || Date.now(),
            accuracy: pos.coords.accuracy ?? 99,
          };
          void prewarmSurroundingTiles(pt.lon, pt.lat);
          set({ lastLocation: pt, gpsAccuracyMeters: Math.round(pt.accuracy), gpsError: null });

          const s = get();
          if (s.status === 'recording') {
            const { accepted, deltaDist } = evaluateCandidatePoint(s.points, pt);
            if (accepted) {
              const nextPoints = [...s.points, pt];
              const nextDist = s.distanceMeters + deltaDist;
              set({
                points: nextPoints,
                distanceMeters: nextDist,
                elevationGainMeters: computeElevationGain(nextPoints),
                currentPaceSecPerKm: computeRollingPaceSecPerKm(nextPoints),
              });
              void idbSet(CHECKPOINT_KEY, {
                status: 'recording',
                sport: s.sport,
                startTime: s.startTime,
                pausedAccumulatedMs: s.pausedAccumulatedMs,
                lastPauseAt: s.lastPauseAt,
                points: nextPoints,
              } satisfies SavedCheckpoint);
            }
          }
        },
        err => {
          set({ gpsError: err.message || 'Location permission is required to record a run.' });
        },
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 },
      );
    } else if (isNativeRunRecorderAvailable()) {
      void get().requestGpsEnable();
    }
  },

  requestGpsEnable: async opts => {
    if (!isNativeRunRecorderAvailable()) return true;
    const perms = await NativeRunRecorder.checkPermissions();
    if (!perms.location) {
      const req = await NativeRunRecorder.requestPermissions();
      if (!req.location) {
        set({ gpsError: 'Location permission is required to record a run.' });
        return false;
      }
    }

    const locState = await NativeRunRecorder.ensureLocationEnabled();
    if (!locState.enabled) {
      set({ gpsError: 'Device GPS is turned off. Tap "Turn On GPS" to enable location.' });
      return false;
    }

    set({ gpsError: null });
    if (!opts?.skipInitialFix) {
      // Fire-and-forget initial fix so callers never block waiting on satellite lock
      void NativeRunRecorder.getCurrentPosition()
        .then(fix => {
          if (fix.found && typeof fix.lat === 'number' && typeof fix.lon === 'number') {
            const pt: RecordedPoint = {
              lat: fix.lat,
              lon: fix.lon,
              ele: typeof fix.ele === 'number' ? fix.ele : NaN,
              time: typeof fix.time === 'number' ? fix.time : Date.now(),
              accuracy: typeof fix.accuracy === 'number' ? fix.accuracy : 99,
            };
            void prewarmSurroundingTiles(pt.lon, pt.lat);
            set({ lastLocation: pt, gpsAccuracyMeters: Math.round(pt.accuracy), gpsError: null });
          }
        })
        .catch(() => {});
    }
    return true;
  },

  closeRecorder: () => {
    const s = get().status;
    if (s === 'ready' || s === 'idle') {
      stopWebWatch();
      set({ isOpen: false, status: 'idle' });
    } else {
      set({ isOpen: false });
    }
  },

  setSport: sport => set({ sport }),

  startRun: async () => {
    const { sport, lastLocation } = get();
    const now = Date.now();
    const initialPoints = lastLocation && (lastLocation.accuracy <= 25) ? [lastLocation] : [];

    if (isNativeRunRecorderAvailable()) {
      const ready = await get().requestGpsEnable({ skipInitialFix: true });
      if (!ready) return false;
      await clearNativeListeners();
      nativePointSub = await NativeRunRecorder.addListener('onTrackPoint', pt => {
        const cur = get();
        if (cur.status !== 'recording') return;
        void prewarmSurroundingTiles(pt.lon, pt.lat);
        const { accepted, deltaDist } = evaluateCandidatePoint(cur.points, pt);
        set({
          lastLocation: pt,
          gpsAccuracyMeters: Math.round(pt.accuracy),
          gpsError: null,
          ...(accepted ? {
            points: [...cur.points, pt],
            distanceMeters: cur.distanceMeters + deltaDist,
            elevationGainMeters: computeElevationGain([...cur.points, pt]),
            currentPaceSecPerKm: computeRollingPaceSecPerKm([...cur.points, pt]),
          } : {}),
        });
      });
      nativeStateSub = await NativeRunRecorder.addListener('onStateChange', ev => {
        if (ev.status === 'paused' && get().status === 'recording') {
          set({ status: 'paused', lastPauseAt: Date.now() });
        } else if (ev.status === 'recording' && get().status === 'paused') {
          const cur = get();
          const delta = cur.lastPauseAt > 0 ? Date.now() - cur.lastPauseAt : 0;
          set({ status: 'recording', pausedAccumulatedMs: cur.pausedAccumulatedMs + delta, lastPauseAt: 0 });
        }
      });
      await NativeRunRecorder.start({ sport });
    } else {
      await acquireWakeLock();
      attachWakeLockVisibility(() => get().status === 'recording');
    }

    set({
      status: 'recording',
      startTime: now,
      pausedAccumulatedMs: 0,
      lastPauseAt: 0,
      points: initialPoints,
      distanceMeters: 0,
      elevationGainMeters: 0,
      currentPaceSecPerKm: 0,
      gpsError: null,
    });
    return true;
  },

  pauseRun: async () => {
    if (get().status !== 'recording') return;
    if (isNativeRunRecorderAvailable()) {
      await NativeRunRecorder.pause();
    }
    set({ status: 'paused', lastPauseAt: Date.now() });
  },

  resumeRun: async () => {
    const cur = get();
    if (cur.status !== 'paused') return;
    const pauseDelta = cur.lastPauseAt > 0 ? Date.now() - cur.lastPauseAt : 0;
    if (isNativeRunRecorderAvailable()) {
      await NativeRunRecorder.resume();
    }
    set({
      status: 'recording',
      pausedAccumulatedMs: cur.pausedAccumulatedMs + pauseDelta,
      lastPauseAt: 0,
    });
  },

  discardRun: async () => {
    if (isNativeRunRecorderAvailable()) {
      await NativeRunRecorder.stop().catch(() => {});
      await clearNativeListeners();
    }
    stopWebWatch();
    await releaseWakeLock();
    await idbDel(CHECKPOINT_KEY).catch(() => {});
    set({
      isOpen: false,
      status: 'idle',
      startTime: 0,
      pausedAccumulatedMs: 0,
      lastPauseAt: 0,
      points: [],
      distanceMeters: 0,
      elevationGainMeters: 0,
      currentPaceSecPerKm: 0,
    });
  },

  finishRun: async customName => {
    const cur = get();
    let finalPoints = cur.points;
    let movingSec = getActiveMovingSec(cur);

    if (isNativeRunRecorderAvailable()) {
      try {
        const nativeRes = await NativeRunRecorder.stop();
        if (nativeRes.points && nativeRes.points.length >= finalPoints.length) {
          finalPoints = nativeRes.points;
        }
        if (nativeRes.startTime > 0) {
          const extraPause = nativeRes.status === 'paused' && nativeRes.lastPauseAt > 0
            ? Math.max(0, Date.now() - nativeRes.lastPauseAt)
            : 0;
          movingSec = Math.max(1, Math.floor((Date.now() - nativeRes.startTime - nativeRes.pausedAccumulatedMs - extraPause) / 1000));
        }
      } catch { /* fall back to JS points */ }
      await clearNativeListeners();
    }

    stopWebWatch();
    await releaseWakeLock();
    await idbDel(CHECKPOINT_KEY).catch(() => {});

    let candidate: ParsedActivityCandidate | null = null;
    if (finalPoints.length >= 2) {
      const title = customName?.trim() || defaultRunTitle(cur.sport, cur.startTime || finalPoints[0].time);
      candidate = buildRecordedCandidate(finalPoints, cur.sport, title, movingSec);
    }

    set({
      isOpen: false,
      status: 'idle',
      startTime: 0,
      pausedAccumulatedMs: 0,
      lastPauseAt: 0,
      points: [],
      distanceMeters: 0,
      elevationGainMeters: 0,
      currentPaceSecPerKm: 0,
    });
    return candidate;
  },

  restoreActiveRun: async () => {
    if (isNativeRunRecorderAvailable()) {
      try {
        const nativeRes = await NativeRunRecorder.getStatus();
        if (nativeRes.status === 'recording' || nativeRes.status === 'paused') {
          let dist = 0;
          const pts: RecordedPoint[] = [];
          for (const p of nativeRes.points || []) {
            const { accepted, deltaDist } = evaluateCandidatePoint(pts, p);
            if (accepted) {
              pts.push(p);
              dist += deltaDist;
            }
          }
          set({
            status: nativeRes.status,
            sport: (nativeRes.sport as ActivitySport) || 'run',
            startTime: nativeRes.startTime,
            pausedAccumulatedMs: nativeRes.pausedAccumulatedMs,
            lastPauseAt: nativeRes.lastPauseAt,
            points: pts,
            lastLocation: pts[pts.length - 1] ?? null,
            distanceMeters: dist,
            elevationGainMeters: computeElevationGain(pts),
            currentPaceSecPerKm: computeRollingPaceSecPerKm(pts),
          });
          return;
        }
      } catch { /* ignore */ }
    }

    const saved = await idbGet<SavedCheckpoint>(CHECKPOINT_KEY).catch(() => undefined);
    if (saved && saved.points?.length >= 2) {
      let dist = 0;
      for (let i = 1; i < saved.points.length; i++) {
        const { deltaDist } = evaluateCandidatePoint(saved.points.slice(0, i), saved.points[i]);
        dist += deltaDist;
      }
      set({
        status: 'paused',
        sport: saved.sport || 'run',
        startTime: saved.startTime,
        pausedAccumulatedMs: saved.pausedAccumulatedMs,
        lastPauseAt: saved.lastPauseAt || Date.now(),
        points: saved.points,
        lastLocation: saved.points[saved.points.length - 1],
        distanceMeters: dist,
        elevationGainMeters: computeElevationGain(saved.points),
        currentPaceSecPerKm: 0,
      });
    }
  },
}));
