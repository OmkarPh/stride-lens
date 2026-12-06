import { isRunningActivity } from './stats.js';
import type { StoredActivity } from './types';
import type { HrZoneConfig } from './zones';

export type RunHealthZone = 'recovery' | 'optimal' | 'caution' | 'overtraining';

export interface RunHealthSummary {
  acwr: number;
  zone: RunHealthZone;
  badge: string;
  headline: string;
  color: string;
  acuteKm: number;
  chronicWeeklyKm: number;
  usedHeartRate: boolean;
}

const DAY_MS = 86_400_000;

function hrLoadScore(durationSec: number, avgHr: number, maxHr: number): number {
  const restingHr = 55;
  const hrr = Math.max(0.2, Math.min(1.1, (avgHr - restingHr) / Math.max(40, maxHr - restingHr)));
  return (durationSec / 60) * (0.64 * Math.exp(1.92 * hrr));
}

/**
 * Computes Acute-to-Chronic Workload Ratio (ACWR: last 7 days vs. 28-day weekly average)
 * as of `asOfMs`. Uses HR-weighted TRIMP when >= 70% of 28-day runs have HR, else distance.
 * Returns null if fewer than 2 runs exist in the 28-day baseline.
 */
export function computeRunHealth(
  activities: StoredActivity[],
  asOfMs = Date.now(),
  hrZoneConfig?: HrZoneConfig
): RunHealthSummary | null {
  const runs28 = activities.filter(
    a =>
      isRunningActivity(a) &&
      Number.isFinite(a.startTime) &&
      a.startTime <= asOfMs &&
      a.startTime >= asOfMs - 28 * DAY_MS &&
      a.distanceMeters > 0
  );

  if (runs28.length < 2) return null;

  const maxHr = hrZoneConfig?.maxHr && hrZoneConfig.maxHr > 100 ? hrZoneConfig.maxHr : 190;
  const hrRuns = runs28.filter(r => r.avgHeartRate && r.avgHeartRate > 40 && r.durationSec > 0);
  const usedHeartRate = hrRuns.length / runs28.length >= 0.7;

  // Compute average HR load per km for runs with HR so any occasional non-HR run stays consistent.
  let avgHrLoadPerKm = 10;
  if (usedHeartRate && hrRuns.length > 0) {
    const totalHrLoad = hrRuns.reduce((s, r) => s + hrLoadScore(r.durationSec, r.avgHeartRate!, maxHr), 0);
    const totalHrKm = hrRuns.reduce((s, r) => s + r.distanceMeters / 1000, 0);
    if (totalHrKm > 0) avgHrLoadPerKm = totalHrLoad / totalHrKm;
  }

  const scoreOf = (r: StoredActivity): number => {
    const km = r.distanceMeters / 1000;
    if (!usedHeartRate) return km;
    if (r.avgHeartRate && r.avgHeartRate > 40 && r.durationSec > 0) {
      return hrLoadScore(r.durationSec, r.avgHeartRate, maxHr);
    }
    return km * avgHrLoadPerKm;
  };

  const acuteStart = asOfMs - 7 * DAY_MS;
  let acuteLoad = 0;
  let chronicLoad = 0;
  let acuteKm = 0;
  let chronicKm = 0;

  for (const r of runs28) {
    const km = r.distanceMeters / 1000;
    const sc = scoreOf(r);
    chronicLoad += sc;
    chronicKm += km;
    if (r.startTime >= acuteStart) {
      acuteLoad += sc;
      acuteKm += km;
    }
  }

  const chronicWeeklyAvg = chronicLoad / 4;
  if (chronicWeeklyAvg <= 0) return null;

  const acwr = Math.round((acuteLoad / chronicWeeklyAvg) * 100) / 100;

  let zone: RunHealthZone;
  let badge: string;
  let headline: string;
  let color: string;

  if (acwr < 0.8) {
    zone = 'recovery';
    badge = 'Recovery';
    headline = 'Light week — fresh & recovering';
    color = '#22b8f0';
  } else if (acwr <= 1.3) {
    zone = 'optimal';
    badge = 'Optimal';
    headline = 'Sweet spot — building fitness safely';
    color = '#2ed47a';
  } else if (acwr <= 1.5) {
    zone = 'caution';
    badge = 'Caution';
    headline = 'Moderate load spike — watch recovery';
    color = '#f59e0b';
  } else {
    zone = 'overtraining';
    badge = 'Overtraining Risk';
    headline = 'High spike — elevated injury risk';
    color = '#ef4444';
  }

  return {
    acwr,
    zone,
    badge,
    headline,
    color,
    acuteKm: Math.round(acuteKm * 10) / 10,
    chronicWeeklyKm: Math.round((chronicKm / 4) * 10) / 10,
    usedHeartRate,
  };
}
