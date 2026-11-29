import type { RawArrays } from '../track/pipeline';
import type { ActivitySport, ParsedActivityCandidate, StoredActivity } from './types';

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

/** Compute a 6-char geohash (~1.2km x 0.6km) for a lat/lon pair. */
export function geohash6(lat: number, lon: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '000000';
  let minLat = -90, maxLat = 90;
  let minLon = -180, maxLon = 180;
  let hash = '';
  let bit = 0;
  let ch = 0;
  let even = true;

  while (hash.length < 6) {
    if (even) {
      const mid = (minLon + maxLon) / 2;
      if (lon >= mid) { ch |= 1 << (4 - bit); minLon = mid; }
      else { maxLon = mid; }
    } else {
      const mid = (minLat + maxLat) / 2;
      if (lat >= mid) { ch |= 1 << (4 - bit); minLat = mid; }
      else { maxLat = mid; }
    }
    even = !even;
    if (bit < 4) {
      bit++;
    } else {
      hash += BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }
  return hash;
}

/** Haversine distance in metres between two [lon, lat] points. */
export function haversineMeters(a: [number, number], b: [number, number]): number {
  const R = 6371008.8;
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLon / 2);
  const h = s1 * s1 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Deterministic fingerprint bucket for quick duplicate lookup. */
export function computeDedupHash(activity: {
  startTime: number;
  distanceMeters: number;
  startCoordinate: [number, number];
}): string {
  const timeBucket = Number.isFinite(activity.startTime)
    ? Math.round(activity.startTime / (120 * 1000))
    : 0;
  const distBucket = Math.round(activity.distanceMeters / 50);
  const geoBucket = geohash6(activity.startCoordinate[1], activity.startCoordinate[0]);
  return `${timeBucket}_${distBucket}_${geoBucket}`;
}

/**
 * Tolerance-aware duplicate check between two activities:
 * - Start time within ±2 minutes (if both timed)
 * - Distance within ±3% (or 100 m minimum)
 * - Start coordinates within 150 m
 */
export function isDuplicateActivity(
  a: Pick<StoredActivity, 'startTime' | 'distanceMeters' | 'startCoordinate' | 'dedupHash'>,
  b: Pick<StoredActivity, 'startTime' | 'distanceMeters' | 'startCoordinate' | 'dedupHash'>,
): boolean {
  if (a.dedupHash && b.dedupHash && a.dedupHash === b.dedupHash) return true;

  const bothTimed = Number.isFinite(a.startTime) && Number.isFinite(b.startTime) && a.startTime > 0 && b.startTime > 0;
  if (!bothTimed) return false;

  const timeDiffMs = Math.abs(a.startTime - b.startTime);
  if (timeDiffMs > 120_000) return false;

  const maxDist = Math.max(a.distanceMeters, b.distanceMeters);
  const distTol = Math.max(100, maxDist * 0.03);
  if (Math.abs(a.distanceMeters - b.distanceMeters) > distTol) return false;

  const startGap = haversineMeters(a.startCoordinate, b.startCoordinate);
  return startGap <= 150;
}

/** Flag duplicate candidates against an existing activity list. */
export function markDuplicates(
  candidates: ParsedActivityCandidate[],
  existing: StoredActivity[],
): ParsedActivityCandidate[] {
  const seen: StoredActivity[] = [...existing];
  return candidates.map(c => {
    const match = seen.find(e => isDuplicateActivity(c, e));
    if (match) {
      return {
        ...c,
        isDuplicate: true,
        duplicateOf: { id: match.id, name: match.name, source: match.source },
      };
    }
    seen.push(c);
    return { ...c, isDuplicate: false, duplicateOf: undefined };
  });
}

/** Downsample a coordinate stream to <= maxPoints [lon, lat] pairs for SVG thumbnails. */
export function downsampleForThumbnail(
  lon: Float64Array,
  lat: Float64Array,
  maxPoints = 48,
): [number, number][] {
  const n = lon.length;
  if (n === 0) return [];
  if (n <= maxPoints) {
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      if (Number.isFinite(lon[i]) && Number.isFinite(lat[i])) pts.push([lon[i], lat[i]]);
    }
    return pts;
  }
  const pts: [number, number][] = [];
  for (let k = 0; k < maxPoints; k++) {
    const idx = Math.min(n - 1, Math.round((k / (maxPoints - 1)) * (n - 1)));
    if (Number.isFinite(lon[idx]) && Number.isFinite(lat[idx])) {
      pts.push([lon[idx], lat[idx]]);
    }
  }
  return pts;
}

/** Compute summary stats from RawArrays so any parser produces a consistent StoredActivity. */
export function summarizeRawArrays(
  arrays: RawArrays,
  meta: {
    id: string;
    source: StoredActivity['source'];
    externalId?: string;
    sport?: ActivitySport;
    distanceMeters?: number;
    durationSec?: number;
    elevationGainMeters?: number;
  },
): ParsedActivityCandidate {
  const n = arrays.lon.length;
  let dist = 0;
  let gain = 0;
  let prevEle = NaN;
  let hrSum = 0;
  let hrCount = 0;

  for (let i = 0; i < n; i++) {
    if (i > 0 && Number.isFinite(arrays.lon[i]) && Number.isFinite(arrays.lon[i - 1])) {
      dist += haversineMeters([arrays.lon[i - 1], arrays.lat[i - 1]], [arrays.lon[i], arrays.lat[i]]);
    }
    const ele = arrays.ele[i];
    if (Number.isFinite(ele)) {
      if (Number.isFinite(prevEle) && ele - prevEle > 3) {
        gain += ele - prevEle;
        prevEle = ele;
      } else if (!Number.isFinite(prevEle) || ele < prevEle) {
        prevEle = ele;
      }
    }
    const hr = arrays.hr[i];
    if (Number.isFinite(hr) && hr > 30 && hr < 240) {
      hrSum += hr;
      hrCount++;
    }
  }

  let firstTime = NaN;
  let lastTime = NaN;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(arrays.time[i])) {
      if (!Number.isFinite(firstTime)) firstTime = arrays.time[i];
      lastTime = arrays.time[i];
    }
  }

  const finalDist = meta.distanceMeters && meta.distanceMeters > 0 ? meta.distanceMeters : dist;
  const computedDuration = Number.isFinite(firstTime) && Number.isFinite(lastTime) && lastTime > firstTime
    ? (lastTime - firstTime) / 1000
    : 0;
  const finalDuration = meta.durationSec && meta.durationSec > 0 ? meta.durationSec : computedDuration;
  const finalGain = meta.elevationGainMeters && meta.elevationGainMeters > 0 ? meta.elevationGainMeters : Math.round(gain);
  const avgPaceSecPerKm = finalDist > 50 && finalDuration > 0 ? Math.round(finalDuration / (finalDist / 1000)) : 0;

  const startCoord: [number, number] = n > 0 && Number.isFinite(arrays.lon[0]) && Number.isFinite(arrays.lat[0])
    ? [arrays.lon[0], arrays.lat[0]]
    : [0, 0];

  const sport: ActivitySport = meta.sport ?? (finalGain >= 200 ? 'trail_run' : 'run');

  const dedupHash = computeDedupHash({
    startTime: firstTime,
    distanceMeters: finalDist,
    startCoordinate: startCoord,
  });

  return {
    id: meta.id,
    source: meta.source,
    externalId: meta.externalId,
    name: arrays.name,
    sport,
    startTime: firstTime,
    durationSec: Math.round(finalDuration),
    distanceMeters: Math.round(finalDist),
    elevationGainMeters: Math.round(finalGain),
    avgPaceSecPerKm,
    avgHeartRate: hrCount > 0 ? Math.round(hrSum / hrCount) : undefined,
    startCoordinate: startCoord,
    thumbnailPoints: downsampleForThumbnail(arrays.lon, arrays.lat, 48),
    dedupHash,
    hasFullStreams: n >= 2,
    rawArrays: arrays,
  };
}
