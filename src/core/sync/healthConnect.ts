import { Capacitor, registerPlugin } from '@capacitor/core';
import type { AthleteProfile } from '../activity/athleteProfile';
import type { ActivitySport, ParsedActivityCandidate } from '../activity/types';
import { computeDedupHash } from '../activity/dedup';
import type { RawArrays } from '../track/pipeline';
import { haversine } from '../util/geo';
import { downsamplePolyline } from './polyline';

export interface HealthConnectRoutePoint {
  timeMs: number;
  lat: number;
  lon: number;
  ele?: number;
}

export interface HealthConnectHrSample {
  timeMs: number;
  bpm: number;
}

export interface HealthConnectSession {
  id: string;
  title?: string;
  exerciseType: number;
  startTimeMs: number;
  endTimeMs: number;
  dataOrigin?: string;
  routeStatus: 'data' | 'consent_required' | 'no_data';
  locations: HealthConnectRoutePoint[];
  distanceMeters?: number;
  heartRateSamples?: HealthConnectHrSample[];
}

interface HealthConnectPluginInterface {
  checkAvailability(): Promise<{ status: 'available' | 'provider_update_required' | 'unavailable'; sdkStatus: number }>;
  openHealthConnectSettings(): Promise<void>;
  requestHealthPermissions(): Promise<{ granted: boolean; hasExercise: boolean; hasRoute: boolean; missing: string[] }>;
  requestRouteConsent(opts: { sessionId: string }): Promise<{ granted: boolean; locations: HealthConnectRoutePoint[] }>;
  readExerciseSessions(opts?: { sinceEpochMs?: number }): Promise<{ sessions: HealthConnectSession[] }>;
  readUserProfile(): Promise<{ heightCm?: number; weightKg?: number }>;
}

const HealthConnectPlugin = registerPlugin<HealthConnectPluginInterface>('HealthConnect');

export function isHealthConnectSupportedPlatform(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function checkHealthConnectAvailability() {
  if (!isHealthConnectSupportedPlatform()) {
    return { status: 'unavailable' as const, sdkStatus: 0 };
  }
  return HealthConnectPlugin.checkAvailability();
}

export async function requestHealthConnectPermissions() {
  if (!isHealthConnectSupportedPlatform()) {
    throw new Error('Health Connect is only available in the Android app.');
  }
  return HealthConnectPlugin.requestHealthPermissions();
}

export async function openHealthConnectSettings() {
  if (!isHealthConnectSupportedPlatform()) return;
  await HealthConnectPlugin.openHealthConnectSettings();
}

/** Best-effort read of Health Connect height and weight records. */
export async function fetchHealthConnectProfile(): Promise<AthleteProfile | null> {
  if (!isHealthConnectSupportedPlatform()) return null;
  try {
    const res = await HealthConnectPlugin.readUserProfile();
    if (!res || (res.heightCm == null && res.weightKg == null)) return null;
    return { ...res, source: 'health_connect', updatedAt: Date.now() };
  } catch {
    return null;
  }
}

/**
 * Maps Android Health Connect `ExerciseSessionRecord.EXERCISE_TYPE_*` constants to `ActivitySport`.
 */
export function mapHealthConnectExerciseType(exerciseType: number): ActivitySport {
  switch (exerciseType) {
    case 37: // EXERCISE_TYPE_HIKING
      return 'hike';
    case 79: // EXERCISE_TYPE_WALKING
      return 'walk';
    case 8: // EXERCISE_TYPE_BIKING
    case 9: // EXERCISE_TYPE_BIKING_STATIONARY
      return 'ride';
    default: // 56 = RUNNING, 57 = RUNNING_TREADMILL, etc.
      return 'run';
  }
}

function nearestHr(samples: HealthConnectHrSample[], targetMs: number): number {
  if (samples.length === 0) return NaN;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].timeMs < targetMs) lo = mid + 1;
    else hi = mid;
  }
  let best = samples[lo];
  if (lo > 0 && Math.abs(samples[lo - 1].timeMs - targetMs) < Math.abs(best.timeMs - targetMs)) {
    best = samples[lo - 1];
  }
  return Math.abs(best.timeMs - targetMs) <= 10_000 && best.bpm > 0 ? best.bpm : NaN;
}

export function healthConnectSessionToCandidate(session: HealthConnectSession): ParsedActivityCandidate | null {
  const locs = session.locations;
  if (!Array.isArray(locs) || locs.length < 2) return null;

  const n = locs.length;
  const lon = new Float64Array(n);
  const lat = new Float64Array(n);
  const ele = new Float64Array(n);
  const time = new Float64Array(n);
  const hr = new Float64Array(n);

  const hrSamples = [...(session.heartRateSamples ?? [])].sort((a, b) => a.timeMs - b.timeMs);
  const poly: [number, number][] = new Array(n);

  let routeDist = 0;
  let eleGain = 0;
  let hrSum = 0;
  let hrCount = 0;

  for (let i = 0; i < n; i++) {
    const p = locs[i];
    lon[i] = p.lon;
    lat[i] = p.lat;
    ele[i] = typeof p.ele === 'number' && Number.isFinite(p.ele) ? p.ele : NaN;
    time[i] = p.timeMs;
    const hrVal = nearestHr(hrSamples, p.timeMs);
    hr[i] = hrVal;
    if (Number.isFinite(hrVal)) {
      hrSum += hrVal;
      hrCount++;
    }
    poly[i] = [p.lon, p.lat];

    if (i > 0) {
      routeDist += haversine(locs[i - 1].lat, locs[i - 1].lon, p.lat, p.lon);
      if (Number.isFinite(ele[i]) && Number.isFinite(ele[i - 1]) && ele[i] - ele[i - 1] > 0) {
        eleGain += ele[i] - ele[i - 1];
      }
    }
  }

  const distanceMeters = session.distanceMeters && session.distanceMeters > 10 ? session.distanceMeters : routeDist;
  const durationSec = Math.max(0, (session.endTimeMs - session.startTimeMs) / 1000);
  const avgPaceSecPerKm = distanceMeters > 10 && durationSec > 0 ? durationSec / (distanceMeters / 1000) : 0;
  const sport = mapHealthConnectExerciseType(session.exerciseType);
  const defaultTitle = sport === 'hike' ? 'Hike' : sport === 'walk' ? 'Walk' : sport === 'ride' ? 'Ride' : 'Run';
  const name = session.title?.trim() || defaultTitle;
  const startCoordinate: [number, number] = [locs[0].lon, locs[0].lat];

  const rawArrays: RawArrays = { name, lon, lat, ele, time, hr };

  return {
    id: `hc-${session.id}`,
    source: 'samsung',
    externalId: session.id,
    name,
    sport,
    startTime: session.startTimeMs,
    durationSec,
    distanceMeters,
    elevationGainMeters: Math.round(eleGain),
    avgPaceSecPerKm,
    avgHeartRate: hrCount > 0 ? Math.round(hrSum / hrCount) : undefined,
    startCoordinate,
    thumbnailPoints: downsamplePolyline(poly, 48),
    dedupHash: computeDedupHash({
      startTime: session.startTimeMs,
      startCoordinate,
      distanceMeters,
    }),
    hasFullStreams: true,
    rawArrays,
  };
}

export async function fetchHealthConnectActivities(opts?: {
  sinceEpochMs?: number;
  promptRouteConsent?: boolean;
}): Promise<ParsedActivityCandidate[]> {
  if (!isHealthConnectSupportedPlatform()) return [];
  const { sessions } = await HealthConnectPlugin.readExerciseSessions(
    opts?.sinceEpochMs ? { sinceEpochMs: opts.sinceEpochMs } : undefined,
  );

  const out: ParsedActivityCandidate[] = [];
  for (const s of sessions) {
    let session = s;
    if (session.routeStatus === 'consent_required' && opts?.promptRouteConsent) {
      const consentRes = await HealthConnectPlugin.requestRouteConsent({ sessionId: session.id }).catch(() => null);
      if (consentRes?.granted && consentRes.locations.length >= 2) {
        session = { ...session, routeStatus: 'data', locations: consentRes.locations };
      }
    }
    const cand = healthConnectSessionToCandidate(session);
    if (cand) out.push(cand);
  }
  return out;
}
