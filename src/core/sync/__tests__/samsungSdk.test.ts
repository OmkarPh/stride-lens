import { describe, it, expect } from 'vitest';
import { mapSamsungExerciseType, samsungSessionToCandidate, type SamsungExerciseSession } from '../samsungSdk';

describe('samsungSdk', () => {
  it('maps Samsung PredefinedExerciseType strings to ActivitySport', () => {
    expect(mapSamsungExerciseType('RUNNING')).toBe('run');
    expect(mapSamsungExerciseType('TRACK_RUNNING')).toBe('run');
    expect(mapSamsungExerciseType('WALKING')).toBe('walk');
    expect(mapSamsungExerciseType('HIKING')).toBe('hike');
    expect(mapSamsungExerciseType('CYCLING')).toBe('ride');
    expect(mapSamsungExerciseType('MOUNTAIN_BIKING')).toBe('ride');
    expect(mapSamsungExerciseType('UNDEFINED')).toBe('run');
  });

  it('converts a SamsungExerciseSession with GPS route and HR logs into ParsedActivityCandidate', () => {
    const t0 = 1_700_000_000_000;
    const session: SamsungExerciseSession = {
      id: 'uid-123',
      title: 'Morning Park Run',
      exerciseType: 'RUNNING',
      startTimeMs: t0,
      endTimeMs: t0 + 600_000,
      distanceMeters: 2150,
      elevationGainMeters: 42,
      locations: [
        { timeMs: t0, lat: 12.9716, lon: 77.5946, ele: 900 },
        { timeMs: t0 + 300_000, lat: 12.975, lon: 77.598, ele: 920 },
        { timeMs: t0 + 600_000, lat: 12.978, lon: 77.601, ele: 915 }
      ],
      heartRateSamples: [
        { timeMs: t0 + 2_000, bpm: 138 },
        { timeMs: t0 + 301_000, bpm: 152 },
        { timeMs: t0 + 598_000, bpm: 160 }
      ]
    };

    const candidate = samsungSessionToCandidate(session);
    expect(candidate).not.toBeNull();
    expect(candidate!.id).toBe('shealth-uid-123');
    expect(candidate!.source).toBe('samsung');
    expect(candidate!.name).toBe('Morning Park Run');
    expect(candidate!.sport).toBe('run');
    expect(candidate!.distanceMeters).toBe(2150);
    expect(candidate!.elevationGainMeters).toBe(42);
    expect(candidate!.durationSec).toBe(600);
    expect(candidate!.avgHeartRate).toBe(150);
    expect(candidate!.rawArrays!.lon.length).toBe(3);
    expect(candidate!.rawArrays!.hr[1]).toBe(152);
  });

  it('returns null when a session has fewer than 2 GPS points', () => {
    const session: SamsungExerciseSession = {
      id: 'indoor-1',
      exerciseType: 'RUNNING',
      startTimeMs: 1_700_000_000_000,
      endTimeMs: 1_700_000_600_000,
      locations: [{ timeMs: 1_700_000_000_000, lat: 12.97, lon: 77.59 }]
    };

    expect(samsungSessionToCandidate(session)).toBeNull();
  });
});
