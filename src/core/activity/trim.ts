import type { RawArrays } from '../track/pipeline';
import { haversineMeters, summarizeRawArrays } from './dedup';
import type { StoredActivity } from './types';

/**
 * Compute cumulative haversine distance in meters for each point in RawArrays.
 */
export function computeCumulativeDistances(arrays: RawArrays): Float64Array {
  const n = arrays.lon.length;
  const dists = new Float64Array(n);
  let total = 0;
  for (let i = 1; i < n; i++) {
    if (
      Number.isFinite(arrays.lon[i - 1]) &&
      Number.isFinite(arrays.lat[i - 1]) &&
      Number.isFinite(arrays.lon[i]) &&
      Number.isFinite(arrays.lat[i])
    ) {
      total += haversineMeters([arrays.lon[i - 1], arrays.lat[i - 1]], [arrays.lon[i], arrays.lat[i]]);
    }
    dists[i] = total;
  }
  return dists;
}

/**
 * Slice a RawArrays track to [startIdx, endIdx] inclusive.
 * Clamps bounds and ensures at least 2 points remain.
 */
export function sliceRawArrays(arrays: RawArrays, startIdx: number, endIdx: number): RawArrays {
  const n = arrays.lon.length;
  if (n < 2) {
    throw new Error('Activity must have at least 2 GPS points to trim.');
  }
  const s = Math.max(0, Math.min(Math.floor(startIdx), n - 2));
  const e = Math.max(s + 1, Math.min(Math.floor(endIdx), n - 1));
  return {
    name: arrays.name,
    lon: arrays.lon.slice(s, e + 1),
    lat: arrays.lat.slice(s, e + 1),
    ele: arrays.ele.slice(s, e + 1),
    time: arrays.time.slice(s, e + 1),
    hr: arrays.hr.slice(s, e + 1),
  };
}

/**
 * Recompute all StoredActivity summary fields, splits, best efforts, HR zones, and
 * thumbnail from a trimmed RawArrays stream while preserving identity metadata.
 */
export function buildTrimmedStoredActivity(
  existing: StoredActivity,
  trimmedArrays: RawArrays,
): StoredActivity {
  const candidate = summarizeRawArrays(trimmedArrays, {
    id: existing.id,
    source: existing.source,
    externalId: existing.externalId,
    sport: existing.sport,
  });

  return {
    ...existing,
    name: existing.name,
    startTime: candidate.startTime,
    durationSec: candidate.durationSec,
    distanceMeters: candidate.distanceMeters,
    elevationGainMeters: candidate.elevationGainMeters,
    avgPaceSecPerKm: candidate.avgPaceSecPerKm,
    avgHeartRate: candidate.avgHeartRate,
    startCoordinate: candidate.startCoordinate,
    thumbnailPoints: candidate.thumbnailPoints,
    dedupHash: candidate.dedupHash,
    hasFullStreams: true,
    bestEfforts: candidate.bestEfforts,
    bestEffortsCalibrated: candidate.bestEffortsCalibrated,
    paceBuckets: candidate.paceBuckets,
    paceHist: candidate.paceHist,
    splitsSummary: candidate.splitsSummary,
    hrZones: candidate.hrZones,
    cardiacDrift: candidate.cardiacDrift,
    traceSample: candidate.traceSample,
  };
}
