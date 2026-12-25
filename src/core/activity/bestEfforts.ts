import type { RawArrays } from '../track/pipeline';
import { haversine } from '../util/geo';

export type BestEffortKey = '1k' | '1mi' | '5k' | '10k' | '21k' | '42k' | '50k' | '50mi' | '100k' | '100mi';
export type BestEffortsMap = Partial<Record<BestEffortKey, number>>;

export interface PaceBucketsKm {
  fast: number;   // < 4:30/km
  tempo: number;  // 4:30-5:00/km
  steady: number; // 5:00-5:30/km
  easy: number;   // > 5:30/km
}

/** 15-second/km pace histogram: key = bucket start sec/km (120..885), value = km */
export type PaceHistogramKm = Record<number, number>;
export const PACE_HIST_BIN_SEC = 15;

export const BEST_EFFORT_TARGETS: Array<{ key: BestEffortKey; meters: number }> = [
  { key: '1k', meters: 1000 },
  { key: '1mi', meters: 1609.34 },
  { key: '5k', meters: 5000 },
  { key: '10k', meters: 10000 },
  { key: '21k', meters: 21097.5 },
  { key: '42k', meters: 42195 },
  { key: '50k', meters: 50000 },
  { key: '50mi', meters: 80467 },
  { key: '100k', meters: 100000 },
  { key: '100mi', meters: 160934 },
];

/** Max plausible instantaneous GPS speed (m/s) before treating a jump as a GPS spike (~43.2 km/h) */
const MAX_GPS_SPEED_MPS = 12.0;
/** Fastest plausible sustained segment pace (sec/km) — 2:15/km */
const MIN_PLAUSIBLE_PACE_SEC_PER_KM = 135;

/**
 * Scans a run's GPS + timestamp stream using a linear-interpolated O(N) sliding window
 * to find the fastest continuous elapsed-time segment for each standard distance (Strava Best Efforts style).
 * When `knownDistanceMeters` is supplied and within ±15% of raw GPS distance, cumulative distances
 * are proportionally calibrated to match the watch/provider distance so GPS zigzag doesn't inflate PRs.
 */
export function computeBestEffortsFromStreams(
  raw: RawArrays,
  knownDistanceMeters?: number,
): BestEffortsMap {
  const n = Math.min(raw.lat.length, raw.lon.length, raw.time.length);
  if (n < 2) return {};

  const cumDist = new Float64Array(n);
  const times = new Float64Array(n);

  let validCount = 0;
  for (let i = 0; i < n; i++) {
    const t = raw.time[i];
    const lat = raw.lat[i];
    const lon = raw.lon[i];
    if (!Number.isFinite(t) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (validCount === 0) {
      times[0] = t;
      cumDist[0] = 0;
      validCount = 1;
      continue;
    }

    const prevT = times[validCount - 1];
    if (t <= prevT) continue;

    // Find previous valid coordinates
    const ds = haversine(raw.lon[i - 1], raw.lat[i - 1], lon, lat);
    const dtSec = (t - prevT) / 1000;
    const clampedDs = dtSec > 0 && ds / dtSec > MAX_GPS_SPEED_MPS ? 0 : ds;

    times[validCount] = t;
    cumDist[validCount] = cumDist[validCount - 1] + clampedDs;
    validCount += 1;
  }

  if (validCount < 2) return {};
  const rawTotal = cumDist[validCount - 1];
  if (
    knownDistanceMeters &&
    Number.isFinite(knownDistanceMeters) &&
    knownDistanceMeters > 0 &&
    rawTotal > 0 &&
    Math.abs(rawTotal - knownDistanceMeters) / knownDistanceMeters <= 0.15
  ) {
    const scale = knownDistanceMeters / rawTotal;
    for (let k = 1; k < validCount; k++) {
      cumDist[k] *= scale;
    }
  }
  const totalDist = cumDist[validCount - 1];
  const result: BestEffortsMap = {};

  for (const { key, meters } of BEST_EFFORT_TARGETS) {
    if (totalDist < meters) continue;

    const minPlausibleSec = (meters / 1000) * MIN_PLAUSIBLE_PACE_SEC_PER_KM;
    let bestSec = Infinity;
    let j = 1;

    for (let i = 0; i < validCount - 1; i++) {
      const targetDist = cumDist[i] + meters;
      while (j < validCount && cumDist[j] < targetDist) {
        j++;
      }
      if (j >= validCount) break;

      const segDist = cumDist[j] - cumDist[j - 1];
      if (segDist <= 0) continue;

      const frac = Math.max(0, Math.min(1, (targetDist - cumDist[j - 1]) / segDist));
      const endMs = times[j - 1] + frac * (times[j] - times[j - 1]);
      const elapsedSec = (endMs - times[i]) / 1000;

      if (elapsedSec >= minPlausibleSec && elapsedSec < bestSec) {
        bestSec = elapsedSec;
      }
    }

    if (Number.isFinite(bestSec)) {
      result[key] = Math.round(bestSec * 10) / 10;
    }
  }

  return result;
}

function walkPaceSegments(raw: RawArrays, onSegment: (paceSecPerKm: number, km: number) => void) {
  const n = Math.min(raw.lat.length, raw.lon.length, raw.time.length);
  if (n < 2) return;

  let winDistM = 0;
  let winTimeMs = 0;
  let prevValidIdx = -1;

  for (let i = 0; i < n; i++) {
    const t = raw.time[i];
    const lat = raw.lat[i];
    const lon = raw.lon[i];
    if (!Number.isFinite(t) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (prevValidIdx === -1) {
      prevValidIdx = i;
      continue;
    }

    const dtMs = t - raw.time[prevValidIdx];
    if (dtMs <= 0) continue;

    const ds = haversine(raw.lon[prevValidIdx], raw.lat[prevValidIdx], lon, lat);
    const dtSec = dtMs / 1000;
    prevValidIdx = i;

    // Ignore GPS teleport spikes (> 12 m/s) or long stationary pauses (> 15:00/km)
    if (ds <= 0 || ds / dtSec > MAX_GPS_SPEED_MPS) continue;
    const instantPace = dtSec / (ds / 1000);
    if (instantPace > 900) continue;

    winDistM += ds;
    winTimeMs += dtMs;

    if (winDistM >= 100 || i === n - 1) {
      const paceSecPerKm = (winTimeMs / 1000) / (winDistM / 1000);
      onSegment(paceSecPerKm, winDistM / 1000);
      winDistM = 0;
      winTimeMs = 0;
    }
  }
}

/**
 * Computes per-segment pace distribution (km in each pace zone) by binning ~100m
 * moving GPS windows so fast mid-run splits inside slower runs are accurately captured.
 */
export function computePaceBucketsFromStreams(raw: RawArrays): PaceBucketsKm {
  const buckets: PaceBucketsKm = { fast: 0, tempo: 0, steady: 0, easy: 0 };
  walkPaceSegments(raw, (paceSecPerKm, km) => {
    if (paceSecPerKm < 270) buckets.fast += km;
    else if (paceSecPerKm < 300) buckets.tempo += km;
    else if (paceSecPerKm < 330) buckets.steady += km;
    else buckets.easy += km;
  });
  return {
    fast: Math.round(buckets.fast * 100) / 100,
    tempo: Math.round(buckets.tempo * 100) / 100,
    steady: Math.round(buckets.steady * 100) / 100,
    easy: Math.round(buckets.easy * 100) / 100,
  };
}

/**
 * Computes a compact 15-second/km pace histogram from ~100m GPS windows so
 * Stats can build runner-adaptive pace bands in either /km or /mi without re-reading GPS.
 */
export function computePaceHistogramFromStreams(raw: RawArrays): PaceHistogramKm {
  const hist: PaceHistogramKm = {};
  walkPaceSegments(raw, (paceSecPerKm, km) => {
    const bin = Math.max(120, Math.min(885, Math.floor(paceSecPerKm / PACE_HIST_BIN_SEC) * PACE_HIST_BIN_SEC));
    hist[bin] = (hist[bin] ?? 0) + km;
  });
  for (const k of Object.keys(hist)) {
    const key = Number(k);
    hist[key] = Math.round(hist[key] * 1000) / 1000;
  }
  return hist;
}
