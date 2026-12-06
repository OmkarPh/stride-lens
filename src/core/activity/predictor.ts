import type { BestEffortKey } from './bestEfforts';
import { formatDurationClock, isRunningActivity } from './stats.js';
import type { StoredActivity } from './types';

export type RaceConfidence = 'high' | 'medium' | 'low';

export interface RacePredictionEntry {
  id: '5k' | '10k' | '21k' | '42k';
  label: string;
  distanceMeters: number;
  predictedSec: number;
  formattedTime: string;
  paceSecPerKm: number;
  exponentK: number;
}

export interface RacePredictionsSummary {
  confidence: RaceConfidence;
  anchorLabel: string;
  weeklyKm: number;
  longestRecentKm: number;
  predictions: RacePredictionEntry[];
}

const DAY_MS = 86_400_000;
const ANCHOR_DEFS: Array<{ key: BestEffortKey; label: string; meters: number }> = [
  { key: '21k', label: 'Half Marathon', meters: 21097.5 },
  { key: '10k', label: '10K', meters: 10000 },
  { key: '5k', label: '5K', meters: 5000 },
  { key: '1mi', label: '1 Mile', meters: 1609.34 },
];

const TARGET_RACES: Array<{ id: RacePredictionEntry['id']; label: string; meters: number }> = [
  { id: '5k', label: '5K', meters: 5000 },
  { id: '10k', label: '10K', meters: 10000 },
  { id: '21k', label: 'Half', meters: 21097.5 },
  { id: '42k', label: 'Marathon', meters: 42195 },
];

function baseExponentForWeeklyKm(weeklyKm: number): number {
  if (weeklyKm >= 60) return 1.05;
  if (weeklyKm >= 35) return 1.06;
  if (weeklyKm >= 15) return 1.075;
  return 1.085;
}

function getEffortSec(run: StoredActivity, key: BestEffortKey, meters: number): number | null {
  if (run.distanceMeters < meters || run.durationSec <= 0) return null;
  const cached = run.bestEfforts?.[key];
  if (cached && Number.isFinite(cached) && cached > 0) return cached;
  if (run.avgPaceSecPerKm > 0 && Number.isFinite(run.avgPaceSecPerKm)) {
    return run.avgPaceSecPerKm * (meters / 1000);
  }
  return null;
}

/**
 * Predicts 5K, 10K, Half Marathon, and Marathon finish times using volume-adjusted
 * Riegel scaling from the runner's best recent (180-day) or all-time anchor efforts.
 */
export function computeRacePredictions(
  activities: StoredActivity[],
  nowMs = Date.now()
): RacePredictionsSummary | null {
  const runs = activities.filter(
    a => isRunningActivity(a) && Number.isFinite(a.startTime) && a.distanceMeters >= 1000 && a.durationSec > 0
  );
  if (runs.length === 0) return null;

  const recent180 = runs.filter(r => r.startTime >= nowMs - 180 * DAY_MS && r.startTime <= nowMs);
  const recent60 = runs.filter(r => r.startTime >= nowMs - 60 * DAY_MS && r.startTime <= nowMs);
  const recent28 = runs.filter(r => r.startTime >= nowMs - 28 * DAY_MS && r.startTime <= nowMs);

  const weeklyKm = Math.round((recent28.reduce((s, r) => s + r.distanceMeters / 1000, 0) / 4) * 10) / 10;
  const longestRecentKm = Math.round(
    recent60.reduce((m, r) => Math.max(m, r.distanceMeters / 1000), 0) * 10
  ) / 10;

  const hasRecentAnchor = recent180.some(r => r.distanceMeters >= 1609.34);
  const pool = hasRecentAnchor ? recent180 : runs;
  const usingStalePool = !hasRecentAnchor;

  // Find best (fastest) anchor effort for each standard distance in the chosen pool
  const candidates: Array<{ key: BestEffortKey; label: string; meters: number; sec: number; equivalent5kSec: number }> = [];
  for (const def of ANCHOR_DEFS) {
    let bestSec = Infinity;
    for (const r of pool) {
      const s = getEffortSec(r, def.key, def.meters);
      if (s !== null && s < bestSec) bestSec = s;
    }
    if (Number.isFinite(bestSec)) {
      const eq5k = bestSec * Math.pow(5000 / def.meters, 1.06);
      candidates.push({ ...def, sec: bestSec, equivalent5kSec: eq5k });
    }
  }

  if (candidates.length === 0) return null;

  // Prefer the strongest (fastest equivalent 5K) effort among >= 5K anchors when available,
  // falling back to 1 Mile if no >= 5K run exists.
  const longCandidates = candidates.filter(c => c.meters >= 5000);
  const anchorPool = longCandidates.length > 0 ? longCandidates : candidates;
  const anchor = anchorPool.reduce((best, cur) =>
    cur.equivalent5kSec < best.equivalent5kSec ? cur : best
  );

  const baseK = baseExponentForWeeklyKm(weeklyKm);
  const predictions: RacePredictionEntry[] = TARGET_RACES.map(target => {
    const targetKm = target.meters / 1000;
    let k = baseK;
    if ((target.id === '21k' || target.id === '42k') && longestRecentKm < 0.55 * targetKm) {
      k = Math.min(1.1, k + 0.015);
    }
    const predictedSec = Math.round(anchor.sec * Math.pow(target.meters / anchor.meters, k));
    return {
      id: target.id,
      label: target.label,
      distanceMeters: target.meters,
      predictedSec,
      formattedTime: formatDurationClock(predictedSec),
      paceSecPerKm: predictedSec / targetKm,
      exponentK: Math.round(k * 1000) / 1000,
    };
  });

  const confidence: RaceConfidence =
    usingStalePool || anchor.meters < 5000
      ? 'low'
      : anchor.meters >= 10000 && weeklyKm >= 25
        ? 'high'
        : 'medium';

  return {
    confidence,
    anchorLabel: `${anchor.label} (${formatDurationClock(anchor.sec)})`,
    weeklyKm,
    longestRecentKm,
    predictions,
  };
}
