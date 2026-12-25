import { Capacitor, registerPlugin } from '@capacitor/core';
import type { AthleteProfile } from '../activity/athleteProfile';
import type { ActivitySport, ParsedActivityCandidate } from '../activity/types';
import { computeDedupHash } from '../activity/dedup';
import type { RawArrays } from '../track/pipeline';
import { haversine } from '../util/geo';
import { downsamplePolyline } from './polyline';

export interface SamsungRoutePoint {
  timeMs: number;
  lat: number;
  lon: number;
  ele?: number;
}

export interface SamsungHrSample {
  timeMs: number;
  bpm: number;
}

export interface SamsungExerciseSession {
  id: string;
  title?: string;
  exerciseType: string;
  startTimeMs: number;
  endTimeMs: number;
  distanceMeters?: number;
  elevationGainMeters?: number;
  calories?: number;
  locations: SamsungRoutePoint[];
  heartRateSamples?: SamsungHrSample[];
}

export interface SamsungAvailabilityResult {
  available: boolean;
  installed: boolean;
  hasPermissions: boolean;
  resolvable?: boolean;
  reason?: string;
}

interface SamsungReadSessionsOpts {
  sinceEpochMs?: number;
  startEpochMs?: number;
  endEpochMs?: number;
  pageToken?: string;
  pageSize?: number;
}

interface SamsungReadSessionsResponse {
  sessions: SamsungExerciseSession[];
  nextPageToken?: string;
  skippedNoRoute?: number;
}

interface SamsungHealthPluginInterface {
  checkAvailability(): Promise<SamsungAvailabilityResult>;
  requestSamsungPermissions(): Promise<{ granted: boolean }>;
  readExerciseSessions(opts?: SamsungReadSessionsOpts): Promise<SamsungReadSessionsResponse>;
  readUserProfile(): Promise<{ heightCm?: number; weightKg?: number; birthDate?: string }>;
  openSamsungHealthApp(): Promise<{ opened: boolean }>;
}

const SamsungHealthPlugin = registerPlugin<SamsungHealthPluginInterface>('SamsungHealth');

export function isSamsungSdkSupportedPlatform(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function checkSamsungSdkAvailability(): Promise<SamsungAvailabilityResult> {
  if (!isSamsungSdkSupportedPlatform()) {
    return {
      available: false,
      installed: false,
      hasPermissions: false,
      reason: 'Samsung Health SDK is only available in the Android app.'
    };
  }
  return SamsungHealthPlugin.checkAvailability();
}

export async function requestSamsungSdkPermissions(): Promise<{ granted: boolean }> {
  if (!isSamsungSdkSupportedPlatform()) {
    throw new Error('Samsung Health SDK is only available in the Android app.');
  }
  return SamsungHealthPlugin.requestSamsungPermissions();
}

export async function openSamsungHealthApp(): Promise<boolean> {
  if (!isSamsungSdkSupportedPlatform()) return false;
  try {
    const res = await SamsungHealthPlugin.openSamsungHealthApp();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

/** Best-effort read of Samsung Health user profile (height, weight, birth date). */
export async function fetchSamsungSdkProfile(): Promise<AthleteProfile | null> {
  if (!isSamsungSdkSupportedPlatform()) return null;
  try {
    const res = await SamsungHealthPlugin.readUserProfile();
    if (!res || (res.heightCm == null && res.weightKg == null && !res.birthDate)) return null;
    return { ...res, source: 'samsung', updatedAt: Date.now() };
  } catch {
    return null;
  }
}

/**
 * Maps Samsung Health `PredefinedExerciseType` enum names to `ActivitySport`.
 */
export function mapSamsungExerciseType(exerciseType: string): ActivitySport {
  const upper = exerciseType.toUpperCase();
  if (upper.includes('HIK')) return 'hike';
  if (upper.includes('WALK')) return 'walk';
  if (upper.includes('CYCL') || upper.includes('BIK')) return 'ride';
  return 'run';
}

function nearestHr(samples: SamsungHrSample[], targetMs: number): number {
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

export function samsungSessionToCandidate(session: SamsungExerciseSession): ParsedActivityCandidate | null {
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
  const sport = mapSamsungExerciseType(session.exerciseType);
  const defaultTitle = sport === 'hike' ? 'Hike' : sport === 'walk' ? 'Walk' : sport === 'ride' ? 'Ride' : 'Run';
  const name = session.title?.trim() || defaultTitle;
  const startCoordinate: [number, number] = [locs[0].lon, locs[0].lat];

  const rawArrays: RawArrays = { name, lon, lat, ele, time, hr };
  const elevationGainMeters =
    session.elevationGainMeters && session.elevationGainMeters > 0
      ? Math.round(session.elevationGainMeters)
      : Math.round(eleGain);

  return {
    id: `shealth-${session.id}`,
    source: 'samsung',
    externalId: session.id,
    name,
    sport,
    startTime: session.startTimeMs,
    durationSec,
    distanceMeters,
    elevationGainMeters,
    avgPaceSecPerKm,
    avgHeartRate: hrCount > 0 ? Math.round(hrSum / hrCount) : undefined,
    startCoordinate,
    thumbnailPoints: downsamplePolyline(poly, 48),
    dedupHash: computeDedupHash({
      startTime: session.startTimeMs,
      distanceMeters,
      startCoordinate
    }),
    hasFullStreams: true,
    rawArrays
  };
}

export interface SamsungSdkSyncResult {
  candidates: ParsedActivityCandidate[];
  totalSessions: number;
  skippedNoRoute: number;
}

const SAMSUNG_FULL_SYNC_WINDOW_MS = 365 * 86_400_000;
const SAMSUNG_FULL_SYNC_MIN_EPOCH_MS = Date.UTC(2016, 0, 1);

export async function fetchSamsungSdkActivitiesBatched(opts?: {
  sinceEpochMs?: number;
  pageSize?: number;
  onBatch?: (batch: SamsungSdkSyncResult) => Promise<void> | void;
}): Promise<SamsungSdkSyncResult> {
  if (!isSamsungSdkSupportedPlatform()) {
    throw new Error('Samsung Health SDK is only available in the Android app.');
  }

  const pageSize = opts?.pageSize ?? 20;
  const seenIds = new Set<string>();
  const allCandidates: ParsedActivityCandidate[] = [];
  let totalSessions = 0;
  let skippedNoRoute = 0;

  const processPage = async (res: SamsungReadSessionsResponse) => {
    const batchCandidates: ParsedActivityCandidate[] = [];
    let batchSkipped = res.skippedNoRoute ?? 0;
    for (const s of res.sessions ?? []) {
      if (seenIds.has(s.id)) continue;
      seenIds.add(s.id);
      totalSessions++;
      const candidate = samsungSessionToCandidate(s);
      if (candidate) {
        batchCandidates.push(candidate);
        allCandidates.push(candidate);
      } else {
        batchSkipped++;
      }
    }
    skippedNoRoute += batchSkipped;
    if (batchCandidates.length > 0 && opts?.onBatch) {
      await opts.onBatch({
        candidates: batchCandidates,
        totalSessions: res.sessions?.length ?? 0,
        skippedNoRoute: batchSkipped,
      });
    }
  };

  const readPaged = async (baseOpts: SamsungReadSessionsOpts) => {
    let pageToken: string | undefined;
    do {
      const res = await SamsungHealthPlugin.readExerciseSessions({
        ...baseOpts,
        pageSize,
        ...(pageToken ? { pageToken } : {}),
      });
      await processPage(res);
      pageToken = res.nextPageToken || undefined;
      if (pageToken) {
        await new Promise(r => setTimeout(r, 0));
      }
    } while (pageToken);
  };

  if (opts?.sinceEpochMs !== undefined) {
    await readPaged({ sinceEpochMs: opts.sinceEpochMs });
  } else {
    let winEnd = Date.now() + 86_400_000;
    while (winEnd > SAMSUNG_FULL_SYNC_MIN_EPOCH_MS) {
      const winStart = Math.max(SAMSUNG_FULL_SYNC_MIN_EPOCH_MS, winEnd - SAMSUNG_FULL_SYNC_WINDOW_MS);
      await readPaged({ startEpochMs: winStart, endEpochMs: winEnd });
      winEnd = winStart;
      await new Promise(r => setTimeout(r, 0));
    }
  }

  return {
    candidates: allCandidates,
    totalSessions,
    skippedNoRoute,
  };
}

export async function fetchSamsungSdkActivities(sinceEpochMs?: number): Promise<SamsungSdkSyncResult> {
  return fetchSamsungSdkActivitiesBatched({ sinceEpochMs });
}
