import { describe, it, expect } from 'vitest';
import { computeActivityPrBadges, computeRunningStats, pickDefaultStatsTimeframe } from '../stats';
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

  it('computes top-3 PR badges per activity sorted by rank', () => {
    const acts: StoredActivity[] = [
      makeRun({ id: 'r1', distanceMeters: 5200, durationSec: 1300, avgPaceSecPerKm: 250, bestEfforts: { '1k': 230, '1mi': 380, '5k': 1250 } }),
      makeRun({ id: 'r2', distanceMeters: 10200, durationSec: 2800, avgPaceSecPerKm: 274, bestEfforts: { '1k': 255, '1mi': 420, '5k': 1360, '10k': 2740 } }),
    ];

    const badges = computeActivityPrBadges(acts);
    const r1Badges = badges.get('r1') ?? [];
    const r2Badges = badges.get('r2') ?? [];
    expect(r1Badges.some(b => b.categoryId === '5k' && b.rank === 1)).toBe(true);
    expect(r2Badges.some(b => b.categoryId === '10k' && b.rank === 1)).toBe(true);
    expect(r2Badges.some(b => b.categoryId === '5k' && b.rank === 2)).toBe(true);
    expect(r2Badges[0].rank).toBe(1);
  });

  it('uses months -> YxxQx -> YxxHx -> years hierarchy for all-time bars', () => {
    // < 12 months: monthly bars
    const monthsActs = [
      makeRun({ id: 'm1', startTime: Date.UTC(2026, 5, 10) }), // Jun 2026
      makeRun({ id: 'm2', startTime: Date.UTC(2026, 9, 10) }), // Oct 2026 (5 months)
    ];
    expect(computeRunningStats(monthsActs, 'all', now).bars).toHaveLength(5);

    // >= 12 months and <= 12 quarters: YxxQx
    const quartersActs = [
      makeRun({ id: 'q1', startTime: Date.UTC(2025, 0, 10) }), // Jan 2025 (Y25Q1)
      makeRun({ id: 'q2', startTime: Date.UTC(2026, 9, 10) }), // Oct 2026 (Y26Q4 -> 8 quarters)
    ];
    const qBars = computeRunningStats(quartersActs, 'all', now).bars;
    expect(qBars).toHaveLength(8);
    expect(qBars[0].label).toBe('Y25Q1');
    expect(qBars[7].label).toBe('Y26Q4');

    // > 12 quarters and <= 12 halves: YxxHx
    const halvesActs = [
      makeRun({ id: 'h1', startTime: Date.UTC(2023, 0, 10) }), // Y23H1
      makeRun({ id: 'h2', startTime: Date.UTC(2026, 9, 10) }), // Y26H2 -> 8 halves (16 quarters)
    ];
    const hBars = computeRunningStats(halvesActs, 'all', now).bars;
    expect(hBars).toHaveLength(8);
    expect(hBars[0].label).toBe('Y23H1');
    expect(hBars[7].label).toBe('Y26H2');

    // > 12 halves: year-wise
    const yearsActs = [
      makeRun({ id: 'y1', startTime: Date.UTC(2019, 0, 10) }), // 8 years -> 16 halves
      makeRun({ id: 'y2', startTime: Date.UTC(2026, 9, 10) }),
    ];
    const yBars = computeRunningStats(yearsActs, 'all', now).bars;
    expect(yBars.map(b => b.label)).toEqual(['2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026']);
  });

  it('adapts pace distribution bands to the runner and switches labels to /mi in imperial mode', () => {
    const slowRunner: StoredActivity[] = [
      makeRun({
        id: 's1',
        distanceMeters: 6000,
        durationSec: 2340,
        avgPaceSecPerKm: 390,
        paceHist: { 360: 2.0, 390: 2.5, 420: 1.5 }, // 6:00–7:15/km
      }),
    ];
    const metricStats = computeRunningStats(slowRunner, 'all', now, 'metric');
    expect(metricStats.paceDistribution.length).toBeGreaterThanOrEqual(2);
    expect(metricStats.paceDistribution[0].label).not.toContain('4:30');
    expect(metricStats.paceDistribution[0].km).toBeGreaterThan(0);
    expect(metricStats.paceDistribution[metricStats.paceDistribution.length - 1].km).toBeGreaterThan(0);

    const impStats = computeRunningStats(slowRunner, 'all', now, 'imperial');
    expect(impStats.paceDistribution.some(b => b.label.includes('/mi'))).toBe(true);
  });

  it('picks default stats timeframe cascading 7d -> 4w -> ytd -> all', () => {
    expect(pickDefaultStatsTimeframe([], now)).toBe('all');
    // Only last year
    expect(pickDefaultStatsTimeframe([makeRun({ id: 'y25', startTime: Date.UTC(2025, 8, 1) })], now)).toBe('all');
    // Earlier this year (>4 weeks ago)
    expect(pickDefaultStatsTimeframe([makeRun({ id: 'ytd1', startTime: Date.UTC(2026, 6, 1) })], now)).toBe('ytd');
    // Within 4 weeks (Nov 20, 2026)
    expect(pickDefaultStatsTimeframe([makeRun({ id: 'w4', startTime: Date.UTC(2026, 10, 20) })], now)).toBe('4w');
    // This week (Dec 2, 2026)
    expect(pickDefaultStatsTimeframe([makeRun({ id: 'w1', startTime: Date.UTC(2026, 11, 2) })], now)).toBe('7d');
  });
});
