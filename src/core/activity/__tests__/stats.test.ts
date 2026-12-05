import { describe, it, expect } from 'vitest';
import { computeActivityPrBadges, computeRunningStats } from '../stats';
import type { StoredActivity } from '../types';

function makeRun(overrides: Partial<StoredActivity> & { id: string }): StoredActivity {
  return {
    source: 'garmin',
    name: 'Test Run',
    sport: 'run',
    startTime: Date.UTC(2026, 11, 2, 6, 30), // Dec 2, 2026 (Wed)
    durationSec: 1500,
    distanceMeters: 5000,
    elevationGainMeters: 40,
    avgPaceSecPerKm: 300,
    avgHeartRate: 150,
    startCoordinate: [77.59, 12.97],
    thumbnailPoints: [],
    dedupHash: overrides.id,
    hasFullStreams: true,
    ...overrides,
  };
}

describe('computeRunningStats', () => {
  const now = Date.UTC(2026, 11, 5, 12, 0); // Sat Dec 5, 2026

  it('filters to running sports and computes weekly totals & pace distribution', () => {
    const acts: StoredActivity[] = [
      makeRun({ id: 'r1', distanceMeters: 5200, durationSec: 1400, avgPaceSecPerKm: 269, startTime: Date.UTC(2026, 11, 1, 7, 0) }),
      makeRun({ id: 'r2', sport: 'trail_run', distanceMeters: 10500, durationSec: 3255, avgPaceSecPerKm: 310, startTime: Date.UTC(2026, 11, 3, 7, 0) }),
      makeRun({ id: 'ride1', sport: 'ride', distanceMeters: 40000, durationSec: 4800, avgPaceSecPerKm: 120, startTime: Date.UTC(2026, 11, 4, 7, 0) }),
    ];

    const stats = computeRunningStats(acts, '7d', now);
    expect(stats.runCount).toBe(2);
    expect(stats.totalDistanceMeters).toBe(15700);
    expect(stats.paceDistribution.find(b => b.id === 'fast')?.km).toBe(5.2);
    expect(stats.paceDistribution.find(b => b.id === 'steady')?.km).toBe(10.5);
  });

  it('builds PR categories for 1k, 1mi, 5k, 10k, longest and omits 21k/42k/ultra when no long run exists', () => {
    const acts: StoredActivity[] = [
      makeRun({ id: 'r1', distanceMeters: 5200, durationSec: 1404, avgPaceSecPerKm: 270 }),
      makeRun({ id: 'r2', distanceMeters: 10200, durationSec: 2958, avgPaceSecPerKm: 290 }),
    ];

    const stats = computeRunningStats(acts, 'all', now);
    const ids = stats.prCategories.map(c => c.id);
    expect(ids).toEqual(['1k', '1mi', '5k', '10k', 'longest']);
    expect(stats.summaryPrCategories.map(c => c.id)).toEqual(['1k', '1mi', '5k', '10k', 'longest']);
    expect(ids).not.toContain('21k');
    expect(ids).not.toContain('42k');
    expect(ids).not.toContain('50k');
    expect(stats.prCategories.find(c => c.id === '5k')?.entries[0].activity.id).toBe('r1');
    expect(stats.prCategories.find(c => c.id === 'longest')?.entries[0].activity.id).toBe('r2');
  });

  it('includes standard marathon (42195m) and ultra distances while capping summary card at 5 rows', () => {
    const acts: StoredActivity[] = [
      makeRun({ id: 'ultra-52k', distanceMeters: 52000, durationSec: 18200, avgPaceSecPerKm: 350 }),
    ];
    const stats = computeRunningStats(acts, 'all', now);
    expect(stats.prCategories.map(c => c.id)).toEqual(['1k', '1mi', '5k', '10k', '21k', '42k', '50k', 'longest']);
    expect(stats.summaryPrCategories.map(c => c.id)).toEqual(['10k', '21k', '42k', '50k', 'longest']);
  });

  it('omits 1k & 1mi from summaryPrCategories when 21k exists, and keeps all qualifying entries in prCategories', () => {
    const acts: StoredActivity[] = Array.from({ length: 7 }, (_, i) =>
      makeRun({
        id: `hm-${i}`,
        distanceMeters: 21500 + i * 100,
        durationSec: 6000 + i * 120,
        avgPaceSecPerKm: 280 + i * 5,
      })
    );

    const stats = computeRunningStats(acts, 'all', now);
    expect(stats.summaryPrCategories.map(c => c.id)).toEqual(['5k', '10k', '21k', 'longest']);
    const hm = stats.prCategories.find(c => c.id === '21k');
    expect(hm).toBeDefined();
    expect(hm!.entries).toHaveLength(7);
    expect(hm!.entries[0].activity.id).toBe('hm-0');
  });

  it('prefers cached sliding-window bestEfforts over whole-run avgPaceSecPerKm', () => {
    const acts: StoredActivity[] = [
      makeRun({
        id: 'slow-avg-fast-split',
        distanceMeters: 5200,
        durationSec: 1800,
        avgPaceSecPerKm: 346,
        bestEfforts: { '1k': 225, '5k': 1700 },
      }),
      makeRun({
        id: 'steady-run',
        distanceMeters: 5200,
        durationSec: 1560,
        avgPaceSecPerKm: 300,
        bestEfforts: { '1k': 285, '5k': 1500 },
      }),
    ];

    const stats = computeRunningStats(acts, 'all', now);
    expect(stats.prCategories.find(c => c.id === '1k')?.entries[0].activity.id).toBe('slow-avg-fast-split');
    expect(stats.prCategories.find(c => c.id === '1k')?.entries[0].valueLabel).toBe('3:45');
    expect(stats.prCategories.find(c => c.id === '5k')?.entries[0].activity.id).toBe('steady-run');
  });

  it('computes all-time #1 gold PR badges per activity only', () => {
    const acts: StoredActivity[] = [
      makeRun({ id: 'r1', distanceMeters: 5200, durationSec: 1300, avgPaceSecPerKm: 250, bestEfforts: { '1k': 230, '1mi': 380, '5k': 1250 } }),
      makeRun({ id: 'r2', distanceMeters: 10200, durationSec: 2800, avgPaceSecPerKm: 274, bestEfforts: { '1k': 255, '1mi': 420, '5k': 1360, '10k': 2740 } }),
    ];

    const badges = computeActivityPrBadges(acts);
    const r1Badges = badges.get('r1') ?? [];
    const r2Badges = badges.get('r2') ?? [];
    expect(r1Badges.map(b => b.categoryId)).toEqual(['1k', '1mi', '5k']);
    expect(r2Badges.map(b => b.categoryId)).toEqual(['10k', 'longest']);
    expect(r1Badges.every(b => b.rank === 1)).toBe(true);
    expect(r2Badges.every(b => b.rank === 1)).toBe(true);
  });
});
