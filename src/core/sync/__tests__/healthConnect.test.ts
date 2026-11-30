import { describe, expect, it } from 'vitest';
import { healthConnectSessionToCandidate, mapHealthConnectExerciseType } from '../healthConnect';

describe('Health Connect session mapping', () => {
  it('maps Health Connect exercise types to ActivitySport', () => {
    expect(mapHealthConnectExerciseType(56)).toBe('run');
    expect(mapHealthConnectExerciseType(37)).toBe('hike');
    expect(mapHealthConnectExerciseType(79)).toBe('walk');
    expect(mapHealthConnectExerciseType(8)).toBe('ride');
  });

  it('converts an ExerciseSessionRecord with ExerciseRoute & HR into ParsedActivityCandidate', () => {
    const t0 = Date.parse('2026-11-30T06:00:00Z');
    const cand = healthConnectSessionToCandidate({
      id: 'hc-uuid-123',
      title: 'Samsung Morning Run',
      exerciseType: 56,
      startTimeMs: t0,
      endTimeMs: t0 + 1800_000,
      routeStatus: 'data',
      distanceMeters: 5000,
      locations: [
        { timeMs: t0, lat: 18.94, lon: 72.82, ele: 10 },
        { timeMs: t0 + 900_000, lat: 18.95, lon: 72.83, ele: 18 },
        { timeMs: t0 + 1800_000, lat: 18.96, lon: 72.84, ele: 15 },
      ],
      heartRateSamples: [
        { timeMs: t0 + 1000, bpm: 142 },
        { timeMs: t0 + 900_000, bpm: 158 },
        { timeMs: t0 + 1799_000, bpm: 164 },
      ],
    });

    expect(cand).not.toBeNull();
    expect(cand!.id).toBe('hc-hc-uuid-123');
    expect(cand!.source).toBe('samsung');
    expect(cand!.sport).toBe('run');
    expect(cand!.distanceMeters).toBe(5000);
    expect(cand!.elevationGainMeters).toBe(8);
    expect(cand!.avgPaceSecPerKm).toBeCloseTo(360, 1);
    expect(cand!.avgHeartRate).toBe(155);
    expect(cand!.hasFullStreams).toBe(true);
    expect(cand!.rawArrays!.lon.length).toBe(3);
    expect(cand!.rawArrays!.hr[1]).toBe(158);
  });

  it('returns null when session has fewer than 2 route points', () => {
    const t0 = Date.now();
    expect(
      healthConnectSessionToCandidate({
        id: 'empty',
        exerciseType: 56,
        startTimeMs: t0,
        endTimeMs: t0 + 600_000,
        routeStatus: 'no_data',
        locations: [],
      }),
    ).toBeNull();
  });
});
