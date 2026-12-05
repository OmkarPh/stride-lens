import type { RawArrays } from '../track/pipeline';
import { haversine } from '../util/geo';

export type BestEffortKey = '1k' | '1mi' | '5k' | '10k' | '21k' | '42k' | '50k' | '50mi' | '100k' | '100mi';
export type BestEffortsMap = Partial<Record<BestEffortKey, number>>;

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
 */
export function computeBestEffortsFromStreams(raw: RawArrays): BestEffortsMap {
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
