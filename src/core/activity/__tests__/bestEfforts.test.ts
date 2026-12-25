import { describe, it, expect } from 'vitest';
import { computeBestEffortsFromStreams } from '../bestEfforts';
import type { RawArrays } from '../../track/pipeline';

/** Builds a straight-north track where 1 degree lat ≈ 111,195 m */
function buildTrack(segments: Array<{ meters: number; paceSecPerKm: number; stepM?: number }>): RawArrays {
  const lats: number[] = [12.0];
  const lons: number[] = [77.0];
  const times: number[] = [1_700_000_000_000];
  const eles: number[] = [900];
  const hrs: number[] = [150];

  const metersPerDegLat = 111_195;
  for (const seg of segments) {
    const stepM = seg.stepM ?? 50;
    const steps = Math.round(seg.meters / stepM);
    for (let i = 0; i < steps; i++) {
      const prevLat = lats[lats.length - 1];
      const prevT = times[times.length - 1];
      lats.push(prevLat + stepM / metersPerDegLat);
      lons.push(77.0);
      times.push(prevT + (stepM / 1000) * seg.paceSecPerKm * 1000);
      eles.push(900);
      hrs.push(155);
    }
  }

  return {
    name: 'Test Track',
    lat: new Float64Array(lats),
    lon: new Float64Array(lons),
    ele: new Float64Array(eles),
    time: new Float64Array(times),
    hr: new Float64Array(hrs),
  };
}

describe('computeBestEffortsFromStreams', () => {
  it('detects a fast mid-run 1K split inside a slower 3K run', () => {
    const raw = buildTrack([
      { meters: 1000, paceSecPerKm: 360 }, // 6:00/km warmup
      { meters: 1000, paceSecPerKm: 240 }, // 4:00/km fast mid-run 1K!
      { meters: 1000, paceSecPerKm: 360 }, // 6:00/km cooldown
    ]);

    const efforts = computeBestEffortsFromStreams(raw);
    expect(efforts['1k']).toBeDefined();
    expect(efforts['1k']!).toBeGreaterThanOrEqual(238);
    expect(efforts['1k']!).toBeLessThanOrEqual(242);
    expect(efforts['1mi']).toBeDefined();
    expect(efforts['5k']).toBeUndefined();
  });

  it('ignores impossible GPS teleport spikes', () => {
    const raw = buildTrack([{ meters: 1200, paceSecPerKm: 300 }]);
    // Inject a 2km teleport in 1 second at index 5
    raw.lat[5] = raw.lat[4] + 2000 / 111_195;
    const efforts = computeBestEffortsFromStreams(raw);
    if (efforts['1k'] !== undefined) {
      expect(efforts['1k']!).toBeGreaterThanOrEqual(135);
    }
  });

  it('calibrates cumulative GPS distance to knownDistanceMeters so GPS jitter does not inflate PRs', () => {
    // 1020m raw GPS over 300s (~2% zigzag), but watch distance is 1000m -> 1k PR should be ~300s, not ~294s
    const raw = buildTrack([{ meters: 1020, paceSecPerKm: 294.1176, stepM: 10 }]);
    const uncalibrated = computeBestEffortsFromStreams(raw);
    const calibrated = computeBestEffortsFromStreams(raw, 1000);
    expect(uncalibrated['1k']!).toBeLessThan(296);
    expect(calibrated['1k']!).toBeGreaterThanOrEqual(299);
    expect(calibrated['1k']!).toBeLessThanOrEqual(301);
  });
});
