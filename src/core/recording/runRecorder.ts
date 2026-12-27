import { haversineMeters, summarizeRawArrays } from '../activity/dedup';
import type { ActivitySport, ParsedActivityCandidate } from '../activity/types';
import type { RawArrays } from '../track/pipeline';

export interface RecordedPoint {
  lat: number;
  lon: number;
  ele: number;
  time: number;
  accuracy: number;
}

export const MAX_GPS_ACCURACY_METERS = 25;
export const MIN_POINT_DISTANCE_METERS = 3;
export const MAX_RUNNING_SPEED_MPS = 12.5;

/**
 * Filter noisy GPS fixes and compute incremental distance for a live run.
 */
export function evaluateCandidatePoint(
  points: RecordedPoint[],
  candidate: RecordedPoint,
): { accepted: boolean; deltaDist: number } {
  if (!Number.isFinite(candidate.lat) || !Number.isFinite(candidate.lon)) {
    return { accepted: false, deltaDist: 0 };
  }
  if (Number.isFinite(candidate.accuracy) && candidate.accuracy > MAX_GPS_ACCURACY_METERS) {
    return { accepted: false, deltaDist: 0 };
  }
  if (points.length === 0) {
    return { accepted: true, deltaDist: 0 };
  }

  const prev = points[points.length - 1];
  const deltaDist = haversineMeters([prev.lon, prev.lat], [candidate.lon, candidate.lat]);
  const deltaSec = Math.max(0.1, (candidate.time - prev.time) / 1000);

  if (deltaDist < MIN_POINT_DISTANCE_METERS) {
    return { accepted: false, deltaDist: 0 };
  }
  // Reject sudden GPS teleportation spikes unless recovering from a long signal gap
  if (deltaSec <= 15 && deltaDist / deltaSec > MAX_RUNNING_SPEED_MPS) {
    return { accepted: false, deltaDist: 0 };
  }

  return { accepted: true, deltaDist };
}

/**
 * Compute elevation gain using the exact >3m hysteresis used in summarizeRawArrays.
 */
export function computeElevationGain(points: RecordedPoint[]): number {
  let gain = 0;
  let prevEle = NaN;
  for (const p of points) {
    if (!Number.isFinite(p.ele)) continue;
    if (Number.isFinite(prevEle) && p.ele - prevEle > 3) {
      gain += p.ele - prevEle;
      prevEle = p.ele;
    } else if (!Number.isFinite(prevEle) || p.ele < prevEle) {
      prevEle = p.ele;
    }
  }
  return Math.round(gain);
}

/**
 * Compute smoothed current pace (sec/km) over a trailing time window (default 25s).
 */
export function computeRollingPaceSecPerKm(points: RecordedPoint[], windowMs = 25_000): number {
  if (points.length < 2) return 0;
  const latest = points[points.length - 1];
  const cutoff = latest.time - windowMs;

  let startIdx = points.length - 1;
  while (startIdx > 0 && points[startIdx - 1].time >= cutoff) {
    startIdx--;
  }
  if (startIdx === points.length - 1 && points.length >= 2) {
    startIdx = points.length - 2;
  }

  let dist = 0;
  for (let i = startIdx + 1; i < points.length; i++) {
    dist += haversineMeters(
      [points[i - 1].lon, points[i - 1].lat],
      [points[i].lon, points[i].lat],
    );
  }
  const elapsedSec = (latest.time - points[startIdx].time) / 1000;
  if (dist < 15 || elapsedSec < 3) return 0;

  const pace = Math.round(elapsedSec / (dist / 1000));
  return pace > 0 && pace < 1800 ? pace : 0;
}

/**
 * Format default run title based on local time of day (e.g., "Morning Run · 27 Dec").
 */
export function defaultRunTitle(sport: ActivitySport, startMs: number): string {
  const d = new Date(startMs);
  const hour = d.getHours();
  const part = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
  const sportWord =
    sport === 'trail_run' ? 'Trail Run' :
    sport === 'walk' ? 'Walk' :
    sport === 'hike' ? 'Hike' :
    sport === 'ride' ? 'Ride' : 'Run';
  const dateLabel = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `${part} ${sportWord} · ${dateLabel}`;
}

/**
 * Convert recorded GPS points into a ParsedActivityCandidate using summarizeRawArrays
 * so distance, elevation gain, splits, GAP, and PRs match imported activities.
 */
export function buildRecordedCandidate(
  points: RecordedPoint[],
  sport: ActivitySport,
  name: string,
  activeMovingSec: number,
): ParsedActivityCandidate {
  const n = points.length;
  const lon = new Float64Array(n);
  const lat = new Float64Array(n);
  const ele = new Float64Array(n);
  const time = new Float64Array(n);
  const hr = new Float64Array(n);
  hr.fill(NaN);

  for (let i = 0; i < n; i++) {
    lon[i] = points[i].lon;
    lat[i] = points[i].lat;
    ele[i] = Number.isFinite(points[i].ele) ? points[i].ele : NaN;
    time[i] = points[i].time;
  }

  const startMs = n > 0 ? points[0].time : Date.now();
  const cleanName = name.trim() || defaultRunTitle(sport, startMs);
  const arrays: RawArrays = { name: cleanName, lon, lat, ele, time, hr };

  return summarizeRawArrays(arrays, {
    id: `rec_${startMs}_${Math.random().toString(36).slice(2, 7)}`,
    source: 'gpx_manual',
    sport,
    durationSec: Math.max(1, Math.round(activeMovingSec)),
  });
}
