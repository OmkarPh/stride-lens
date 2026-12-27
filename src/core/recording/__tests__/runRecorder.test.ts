import { describe, expect, it } from 'vitest';
import {
  buildRecordedCandidate,
  computeElevationGain,
  computeRollingPaceSecPerKm,
  evaluateCandidatePoint,
  type RecordedPoint,
} from '../runRecorder';

describe('Live Run Recording Engine', () => {
  it('filters poor accuracy, stationary jitter, and impossible GPS spikes', () => {
    const baseTime = 1798000000000;
    const points: RecordedPoint[] = [];

    // Reject poor accuracy (>25m)
    expect(evaluateCandidatePoint(points, {
      lat: 19.076, lon: 72.8777, ele: 10, time: baseTime, accuracy: 45,
    }).accepted).toBe(false);

    // Accept initial valid fix
    const p1: RecordedPoint = { lat: 19.076, lon: 72.8777, ele: 10, time: baseTime, accuracy: 6 };
    expect(evaluateCandidatePoint(points, p1).accepted).toBe(true);
    points.push(p1);

    // Reject stationary jitter (<3m)
    expect(evaluateCandidatePoint(points, {
      lat: 19.076005, lon: 72.877705, ele: 10, time: baseTime + 2000, accuracy: 6,
    }).accepted).toBe(false);

    // Reject impossible teleportation spike (>12.5 m/s in 1s)
    expect(evaluateCandidatePoint(points, {
      lat: 19.086, lon: 72.8777, ele: 10, time: baseTime + 1000, accuracy: 6,
    }).accepted).toBe(false);

    // Accept realistic running step (~12m in 4s = 3 m/s)
    const p2: RecordedPoint = { lat: 19.07611, lon: 72.8777, ele: 14, time: baseTime + 4000, accuracy: 5 };
    const res = evaluateCandidatePoint(points, p2);
    expect(res.accepted).toBe(true);
    expect(res.deltaDist).toBeGreaterThan(10);
    expect(res.deltaDist).toBeLessThan(15);
  });

  it('computes elevation gain (>3m hysteresis), rolling pace, and valid ParsedActivityCandidate', () => {
    const t0 = 1798000000000;
    const pts: RecordedPoint[] = [
      { lat: 19.0760, lon: 72.8777, ele: 10, time: t0, accuracy: 5 },
      { lat: 19.0765, lon: 72.8777, ele: 12, time: t0 + 18_000, accuracy: 5 }, // +2m (ignored by >3m hysteresis)
      { lat: 19.0770, lon: 72.8777, ele: 16, time: t0 + 36_000, accuracy: 5 }, // +6m from 10 -> counted
    ];

    expect(computeElevationGain(pts)).toBe(6);

    const pace = computeRollingPaceSecPerKm(pts, 25_000);
    expect(pace).toBeGreaterThan(200);
    expect(pace).toBeLessThan(500);

    const candidate = buildRecordedCandidate(pts, 'run', 'Test Live Run', 36);
    expect(candidate.name).toBe('Test Live Run');
    expect(candidate.sport).toBe('run');
    expect(candidate.durationSec).toBe(36);
    expect(candidate.elevationGainMeters).toBe(6);
    expect(candidate.distanceMeters).toBeGreaterThan(100);
    expect(candidate.rawArrays?.lat.length).toBe(3);
  });
});
