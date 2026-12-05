import { describe, it, expect } from 'vitest';
import { computeRacePredictions } from '../predictor';
import type { StoredActivity } from '../types';

function makeRun(overrides: Partial<StoredActivity> & { id: string }): StoredActivity {
  return {
    source: 'garmin',
    name: 'Test Run',
    sport: 'run',
    startTime: Date.UTC(2026, 11, 1, 6, 30),
    durationSec: 1500,
    distanceMeters: 5000,
    elevationGainMeters: 30,
    avgPaceSecPerKm: 300,
    startCoordinate: [77.59, 12.97],
    thumbnailPoints: [],
    dedupHash: overrides.id,
    hasFullStreams: true,
    ...overrides,
  };
}

describe('computeRacePredictions', () => {
  const now = Date.UTC(2026, 11, 5, 12, 0);

  it('predicts 5K/10K/HM/Marathon with standard k=1.06 for a well-trained runner', () => {
    // 45 km/wk over 4 weeks = 180 km total; longest = 22 km; 5K PR = 20:00 (1200s)
    const acts: StoredActivity[] = [
      makeRun({ id: 'r1', distanceMeters: 5200, durationSec: 1300, avgPaceSecPerKm: 250, bestEfforts: { '5k': 1200 }, startTime: now - 3 * 86_400_000 }),
      makeRun({ id: 'r2', distanceMeters: 22000, durationSec: 6600, avgPaceSecPerKm: 300, startTime: now - 10 * 86_400_000 }),
      makeRun({ id: 'r3', distanceMeters: 76000, durationSec: 22800, avgPaceSecPerKm: 300, startTime: now - 14 * 86_400_000 }),
      makeRun({ id: 'r4', distanceMeters: 76800, durationSec: 23040, avgPaceSecPerKm: 300, startTime: now - 21 * 86_400_000 }),
    ];

    const res = computeRacePredictions(acts, now);
    expect(res).not.toBeNull();
    expect(res!.confidence).toBe('medium'); // 5K anchor + >= 25 km/wk
    const p10k = res!.predictions.find(p => p.id === '10k')!;
    expect(p10k.exponentK).toBe(1.06);
    expect(p10k.predictedSec).toBeGreaterThan(2480);
    expect(p10k.predictedSec).toBeLessThan(2530);

    // Adding a strong 10K anchor upgrades confidence to 'high'
    const with10k = [
      ...acts,
      makeRun({ id: 'r10k', distanceMeters: 10200, durationSec: 2500, avgPaceSecPerKm: 245, bestEfforts: { '10k': 2440 }, startTime: now - 2 * 86_400_000 }),
    ];
    expect(computeRacePredictions(with10k, now)!.confidence).toBe('high');
  });

  it('applies higher fatigue exponent k for low-mileage runners on Marathon', () => {
    const acts: StoredActivity[] = [
      makeRun({
        id: 'low1',
        distanceMeters: 5000,
        durationSec: 1500,
        avgPaceSecPerKm: 300,
        bestEfforts: { '5k': 1500 },
        startTime: now - 5 * 86_400_000,
      }),
      makeRun({
        id: 'low2',
        distanceMeters: 8000,
        durationSec: 2600,
        avgPaceSecPerKm: 325,
        startTime: now - 12 * 86_400_000,
      }),
    ];

    const res = computeRacePredictions(acts, now);
    expect(res).not.toBeNull();
    expect(res!.confidence).toBe('medium');
    const fm = res!.predictions.find(p => p.id === '42k')!;
    expect(fm.exponentK).toBe(1.1);
    expect(fm.predictedSec).toBeGreaterThan(15_000);
  });

  it('returns null when no runs >= 1km exist', () => {
    const acts = [makeRun({ id: 'short', distanceMeters: 800, durationSec: 240 })];
    expect(computeRacePredictions(acts, now)).toBeNull();
  });

  it('marks confidence low when only stale (>180 days) runs exist, and includes 150d anchors', () => {
    const within180 = [
      makeRun({
        id: 'recent150',
        distanceMeters: 10000,
        durationSec: 2700,
        avgPaceSecPerKm: 270,
        bestEfforts: { '10k': 2700 },
        startTime: now - 150 * 86_400_000,
      }),
    ];
    expect(computeRacePredictions(within180, now)!.confidence).toBe('medium');

    const stale = [
      makeRun({
        id: 'old',
        distanceMeters: 10000,
        durationSec: 2700,
        avgPaceSecPerKm: 270,
        bestEfforts: { '10k': 2700 },
        startTime: now - 200 * 86_400_000,
      }),
    ];
    const res = computeRacePredictions(stale, now);
    expect(res).not.toBeNull();
    expect(res!.confidence).toBe('low');
  });
});
