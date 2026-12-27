import { describe, expect, it } from 'vitest';
import type { RawArrays } from '../../track/pipeline';
import { summarizeRawArrays } from '../dedup';
import { buildTrimmedStoredActivity, computeCumulativeDistances, sliceRawArrays } from '../trim';

function makeTrack(count: number): RawArrays {
  const lon = new Float64Array(count);
  const lat = new Float64Array(count);
  const ele = new Float64Array(count);
  const time = new Float64Array(count);
  const hr = new Float64Array(count);
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < count; i++) {
    lon[i] = 72.82 + i * 0.0005;
    lat[i] = 18.94 + i * 0.0003;
    ele[i] = 10 + i * 0.5;
    time[i] = t0 + i * 10_000;
    hr[i] = 140 + (i % 10);
  }
  return { name: 'Morning Run', lon, lat, ele, time, hr };
}

describe('activity trim helpers', () => {
  it('computes monotonically increasing cumulative distances', () => {
    const arr = makeTrack(10);
    const dists = computeCumulativeDistances(arr);
    expect(dists.length).toBe(10);
    expect(dists[0]).toBe(0);
    for (let i = 1; i < dists.length; i++) {
      expect(dists[i]).toBeGreaterThan(dists[i - 1]);
    }
  });

  it('slices RawArrays inclusively and clamps out-of-range bounds', () => {
    const arr = makeTrack(10);
    const sliced = sliceRawArrays(arr, 2, 7);
    expect(sliced.lon.length).toBe(6);
    expect(sliced.lon[0]).toBe(arr.lon[2]);
    expect(sliced.lon[5]).toBe(arr.lon[7]);

    const clamped = sliceRawArrays(arr, -5, 999);
    expect(clamped.lon.length).toBe(10);

    const minTwo = sliceRawArrays(arr, 9, 9);
    expect(minTwo.lon.length).toBe(2);
    expect(minTwo.lon[0]).toBe(arr.lon[8]);
    expect(minTwo.lon[1]).toBe(arr.lon[9]);
  });

  it('recomputes StoredActivity stats from trimmed arrays while keeping identity', () => {
    const full = makeTrack(20);
    const baseCandidate = summarizeRawArrays(full, {
      id: 'act-123',
      source: 'gpx_manual',
      sport: 'run',
    });
    const { rawArrays: _ignored, ...storedBase } = baseCandidate;
    const trimmed = sliceRawArrays(full, 4, 15);
    const updated = buildTrimmedStoredActivity(storedBase, trimmed);

    expect(updated.id).toBe('act-123');
    expect(updated.name).toBe('Morning Run');
    expect(updated.distanceMeters).toBeLessThan(storedBase.distanceMeters);
    expect(updated.durationSec).toBeLessThan(storedBase.durationSec);
    expect(updated.startTime).toBe(trimmed.time[0]);
    expect(updated.startCoordinate).toEqual([trimmed.lon[0], trimmed.lat[0]]);
  });
});
