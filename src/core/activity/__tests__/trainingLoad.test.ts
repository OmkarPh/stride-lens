import { describe, it, expect } from 'vitest';
import { computeRunHealth } from '../trainingLoad';
import type { StoredActivity } from '../types';

const DAY_MS = 86_400_000;

function makeRun(id: string, daysAgo: number, km: number, avgHeartRate?: number): StoredActivity {
  const now = Date.UTC(2026, 11, 6, 12, 0);
  return {
    source: 'garmin',
    id,
    name: `Run ${id}`,
    sport: 'run',
    startTime: now - daysAgo * DAY_MS,
    durationSec: km * 300,
    distanceMeters: km * 1000,
    elevationGainMeters: 20,
    avgPaceSecPerKm: 300,
    avgHeartRate,
    startCoordinate: [77.59, 12.97],
    thumbnailPoints: [],
    dedupHash: id,
    hasFullStreams: true,
  };
}

describe('computeRunHealth (ACWR)', () => {
  const now = Date.UTC(2026, 11, 6, 12, 0);

  it('returns null when fewer than 2 runs exist in the 28-day window', () => {
    expect(computeRunHealth([], now)).toBeNull();
    expect(computeRunHealth([makeRun('r1', 2, 10)], now)).toBeNull();
  });

  it('reports Optimal (~1.0x) for steady weekly mileage', () => {
    const acts = [
      makeRun('w1', 2, 20, 150),
      makeRun('w2', 9, 20, 150),
      makeRun('w3', 16, 20, 150),
      makeRun('w4', 23, 20, 150),
    ];
    const res = computeRunHealth(acts, now);
    expect(res).not.toBeNull();
    expect(res!.zone).toBe('optimal');
    expect(res!.acwr).toBeCloseTo(1, 1);
    expect(res!.usedHeartRate).toBe(true);
  });

  it('reports Overtraining Risk (>1.5x) on a sudden mileage/intensity spike', () => {
    const acts = [
      makeRun('w1a', 1, 25),
      makeRun('w1b', 3, 25),
      makeRun('w2', 10, 10),
      makeRun('w3', 17, 10),
      makeRun('w4', 24, 10),
    ];
    // 7d = 50 km, 28d total = 80 km -> avg = 20 km/wk -> ACWR = 2.5
    const res = computeRunHealth(acts, now);
    expect(res).not.toBeNull();
    expect(res!.zone).toBe('overtraining');
    expect(res!.acwr).toBeGreaterThan(1.5);
  });

  it('reports Recovery (<0.8x) when tapering after heavy weeks', () => {
    const acts = [
      makeRun('w1', 2, 5),
      makeRun('w2', 9, 25),
      makeRun('w3', 16, 25),
      makeRun('w4', 23, 25),
    ];
    const res = computeRunHealth(acts, now);
    expect(res).not.toBeNull();
    expect(res!.zone).toBe('recovery');
    expect(res!.acwr).toBeLessThan(0.8);
  });
});
