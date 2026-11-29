import { describe, expect, it } from 'vitest';
import {
  buildDefaultZones,
  classifyHrZone,
  computeZoneBreakdown,
  DEFAULT_RUNNER_AGE,
  maxHrFromAge,
} from '../zones';

describe('Running Heart Rate Zones', () => {
  it('defaults to age 25 (Max HR 195 bpm) with 5 contiguous zones', () => {
    expect(DEFAULT_RUNNER_AGE).toBe(25);
    expect(maxHrFromAge(25)).toBe(195);

    const cfg = buildDefaultZones();
    expect(cfg.age).toBe(25);
    expect(cfg.maxHr).toBe(195);
    expect(cfg.zones).toHaveLength(5);
    expect(cfg.zones[0]).toMatchObject({ zone: 1, name: 'Recovery', minBpm: 98, maxBpm: 117 });
    expect(cfg.zones[1]).toMatchObject({ zone: 2, name: 'Aerobic Base', minBpm: 118, maxBpm: 137 });
    expect(cfg.zones[2]).toMatchObject({ zone: 3, name: 'Tempo', minBpm: 138, maxBpm: 156 });
    expect(cfg.zones[3]).toMatchObject({ zone: 4, name: 'Threshold', minBpm: 157, maxBpm: 176 });
    expect(cfg.zones[4]).toMatchObject({ zone: 5, name: 'VO2 Max', minBpm: 177, maxBpm: 195 });
  });

  it('recalculates zones for custom age or custom maxHr', () => {
    const cfg35 = buildDefaultZones(35);
    expect(cfg35.maxHr).toBe(185);
    expect(cfg35.zones[4].maxBpm).toBe(185);

    const custom = buildDefaultZones(35, 190);
    expect(custom.age).toBe(35);
    expect(custom.maxHr).toBe(190);
    expect(custom.zones[4].maxBpm).toBe(190);
  });

  it('classifies bpm values across Z1..Z5', () => {
    const { zones } = buildDefaultZones(25);
    expect(classifyHrZone(90, zones)).toBe(1);
    expect(classifyHrZone(117, zones)).toBe(1);
    expect(classifyHrZone(118, zones)).toBe(2);
    expect(classifyHrZone(150, zones)).toBe(3);
    expect(classifyHrZone(170, zones)).toBe(4);
    expect(classifyHrZone(198, zones)).toBe(5);
  });

  it('computes time-weighted zone breakdown and ignores invalid HR samples', () => {
    const cfg = buildDefaultZones(25);
    const hr = new Float64Array([110, 130, 130, 165, NaN, 0, 185]);
    const time = new Float64Array([0, 10_000, 20_000, 30_000, 40_000, 50_000, 60_000]);

    const breakdown = computeZoneBreakdown(hr, time, cfg);
    expect(breakdown.totalSamples).toBe(5);
    expect(breakdown.totalSeconds).toBe(41);
    expect(breakdown.zones.find(z => z.zone === 2)?.seconds).toBe(20);
    expect(breakdown.zones.find(z => z.zone === 4)?.seconds).toBe(10);
    expect(breakdown.zones.find(z => z.zone === 5)?.seconds).toBe(10);
  });
});
