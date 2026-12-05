import { describe, it, expect } from 'vitest';
import { computeCardiacDrift, computeDetailedSplits, minettiCostRatio } from '../splits';
import type { RawArrays } from '../../track/pipeline';

/**
 * Builds a straight-north synthetic track at ~111,195 m/deg latitude so exact distances
 * are easy to reason about.
 */
function makeTrack(opts: {
  meters: number;
  stepMeters?: number;
  paceSecPerKm: number;
  eleFn?: (distM: number) => number;
  hrFn?: (elapsedSec: number) => number;
}): RawArrays {
  const step = opts.stepMeters ?? 50;
  const count = Math.floor(opts.meters / step) + 1;
  const lon = new Float64Array(count);
  const lat = new Float64Array(count);
  const ele = new Float64Array(count);
  const time = new Float64Array(count);
  const hr = new Float64Array(count);

  const metersPerDegLat = 111_195;
  const t0 = Date.UTC(2026, 11, 1, 6, 0, 0);

  for (let i = 0; i < count; i++) {
    const d = i * step;
    const elapsedSec = (d / 1000) * opts.paceSecPerKm;
    lon[i] = 77.59;
    lat[i] = 12.97 + d / metersPerDegLat;
    ele[i] = opts.eleFn ? opts.eleFn(d) : NaN;
    time[i] = t0 + elapsedSec * 1000;
    hr[i] = opts.hrFn ? opts.hrFn(elapsedSec) : NaN;
  }

  return { name: 'Synthetic Run', lon, lat, ele, time, hr };
}

describe('computeDetailedSplits & GAP', () => {
  it('computes 5 full 1km splits + 0.4km partial split on a flat 5.4km run', () => {
    const track = makeTrack({
      meters: 5400,
      paceSecPerKm: 300,
      eleFn: () => 10,
      hrFn: () => 150,
    });
    const splits = computeDetailedSplits(track, 'metric');
    expect(splits).toHaveLength(6);
    expect(splits[0].isPartial).toBe(false);
    expect(splits[0].distanceMeters).toBeCloseTo(1000, 0);
    expect(splits[0].paceSecPerKm).toBeCloseTo(300, 0);
    expect(splits[0].gapSecPerKm).toBeCloseTo(300, 0);
    expect(splits[0].avgHr).toBe(150);

    const last = splits[5];
    expect(last.isPartial).toBe(true);
    expect(last.distanceMeters).toBeCloseTo(400, -1);
    expect(last.paceSecPerKm).toBeCloseTo(300, 0);
  });

  it('uses 1-mile (1609.344m) splits in imperial mode', () => {
    const track = makeTrack({
      meters: 4023.36, // ~2.5 miles
      stepMeters: 40,
      paceSecPerKm: 300,
      eleFn: () => 20,
    });
    const splits = computeDetailedSplits(track, 'imperial');
    expect(splits).toHaveLength(3);
    expect(splits[0].isPartial).toBe(false);
    expect(splits[0].distanceMeters).toBeCloseTo(1609.3, 0);
    expect(splits[2].isPartial).toBe(true);
    expect(splits[2].distanceMeters).toBeGreaterThan(750);
  });

  it('makes GAP faster than actual pace on an +8% uphill climb', () => {
    const ratio = minettiCostRatio(0.08);
    expect(ratio).toBeGreaterThan(1.45);
    expect(ratio).toBeLessThan(1.58);

    const track = makeTrack({
      meters: 1000,
      stepMeters: 25,
      paceSecPerKm: 360,
      eleFn: d => d * 0.08,
    });
    const splits = computeDetailedSplits(track, 'metric');
    expect(splits).toHaveLength(1);
    expect(splits[0].paceSecPerKm).toBeCloseTo(360, 0);
    expect(splits[0].gapSecPerKm).toBeLessThan(250);
    expect(splits[0].eleDeltaM).toBeGreaterThanOrEqual(75);
  });

  it('falls back cleanly when elevation is missing', () => {
    const track = makeTrack({ meters: 2000, paceSecPerKm: 310 });
    const splits = computeDetailedSplits(track, 'metric');
    expect(splits).toHaveLength(2);
    expect(splits[0].gapSecPerKm).toBeCloseTo(splits[0].paceSecPerKm, 2);
    expect(splits[0].eleDeltaM).toBe(0);
    expect(splits[0].avgHr).toBeNull();
  });
});

describe('computeCardiacDrift', () => {
  it('computes positive drift when HR rises in the 2nd half at constant pace', () => {
    // 30 minutes at 5:00/km = 6000 m
    const track = makeTrack({
      meters: 6000,
      stepMeters: 50,
      paceSecPerKm: 300,
      eleFn: () => 15,
      hrFn: elapsed => (elapsed < 900 ? 150 : 159),
    });
    const drift = computeCardiacDrift(track);
    expect(drift).not.toBeNull();
    expect(drift!.firstHalfHr).toBe(150);
    expect(drift!.secondHalfHr).toBe(159);
    expect(drift!.driftPct).toBeCloseTo(5.7, 0);
    expect(drift!.label).toBe('Moderate drift');
  });

  it('returns null for runs shorter than 20 minutes', () => {
    const track = makeTrack({
      meters: 3000,
      paceSecPerKm: 300,
      hrFn: () => 155,
    });
    expect(computeCardiacDrift(track)).toBeNull();
  });
});
