import { describe, expect, it } from 'vitest';
import {
  decodeJwtExpMs,
  garminPersonalActivityToCandidate,
  getGarminKeyExpiryStatus,
  mapGarminSport,
} from '../garminPersonal';

describe('Garmin Personal API mapping', () => {
  it('maps Garmin activity typeKeys to ActivitySport', () => {
    expect(mapGarminSport('running')).toBe('run');
    expect(mapGarminSport('trail_running')).toBe('trail_run');
    expect(mapGarminSport('hiking')).toBe('hike');
    expect(mapGarminSport('walking')).toBe('walk');
    expect(mapGarminSport('cycling')).toBe('ride');
  });

  it('maps a Garmin Personal API activity summary to ParsedActivityCandidate', () => {
    const cand = garminPersonalActivityToCandidate({
      activityId: 11223344,
      activityName: 'Kalyan Half Marathon',
      beginTimestamp: Date.parse('2026-11-30T00:30:00Z'),
      distance: 21100,
      duration: 6400,
      movingDuration: 6330,
      elevationGain: 145.4,
      averageHR: 161.8,
      startLatitude: 19.2403,
      startLongitude: 73.1305,
      activityType: { typeKey: 'running' },
    });

    expect(cand).not.toBeNull();
    expect(cand!.id).toBe('garmin-11223344');
    expect(cand!.source).toBe('garmin');
    expect(cand!.externalId).toBe('11223344');
    expect(cand!.name).toBe('Kalyan Half Marathon');
    expect(cand!.elevationGainMeters).toBe(145);
    expect(cand!.avgHeartRate).toBe(162);
    expect(cand!.avgPaceSecPerKm).toBeCloseTo(300, 1);
    expect(cand!.startCoordinate).toEqual([73.1305, 19.2403]);
    expect(cand!.hasFullStreams).toBe(false);
  });

  it('returns null when activity has no GPS start coordinates', () => {
    expect(
      garminPersonalActivityToCandidate({
        activityId: 99,
        activityName: 'Treadmill Run',
        distance: 5000,
        duration: 1500,
      }),
    ).toBeNull();
  });

  it('decodes JWT exp claim into milliseconds', () => {
    const expSec = 1_800_000_000;
    const payload = btoa(JSON.stringify({ sub: 'user', exp: expSec })).replace(/=/g, '');
    const fakeJwt = `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`;
    expect(decodeJwtExpMs(fakeJwt)).toBe(expSec * 1000);
    expect(decodeJwtExpMs('not-a-jwt')).toBeNull();
  });

  it('detects ok, expiring_soon, and expired Garmin key statuses', () => {
    const now = Date.parse('2026-11-30T00:00:00Z');
    expect(getGarminKeyExpiryStatus({ apiKey: 'k', keyExpiresAtMs: now + 30 * 86_400_000 }, now).state).toBe('ok');
    expect(getGarminKeyExpiryStatus({ apiKey: 'k', keyExpiresAtMs: now + 7 * 86_400_000 }, now)).toEqual({
      state: 'expiring_soon',
      daysLeft: 7,
    });
    expect(getGarminKeyExpiryStatus({ apiKey: 'k', keyExpiresAtMs: now - 1000 }, now)).toEqual({
      state: 'expired',
      daysLeft: 0,
    });
  });
});
