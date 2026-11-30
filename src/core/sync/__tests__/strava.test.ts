import { describe, expect, it } from 'vitest';
import { decodePolyline, downsamplePolyline } from '../polyline';
import { mapStravaSport, stravaActivityToCandidate, stravaStreamsToRawArrays } from '../strava';

describe('Strava polyline & activity mapping', () => {
  it('decodes Google Encoded Polyline into [lon, lat] pairs', () => {
    // Standard Google example: "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(pts).toHaveLength(3);
    expect(pts[0][0]).toBeCloseTo(-120.2, 4);
    expect(pts[0][1]).toBeCloseTo(38.5, 4);
    expect(pts[1][0]).toBeCloseTo(-120.95, 4);
    expect(pts[1][1]).toBeCloseTo(40.7, 4);
    expect(pts[2][0]).toBeCloseTo(-126.453, 4);
    expect(pts[2][1]).toBeCloseTo(43.252, 4);
  });

  it('downsamples polylines to maxPoints while preserving endpoints', () => {
    const pts: [number, number][] = Array.from({ length: 100 }, (_, i) => [72.8 + i * 0.001, 18.9 + i * 0.001]);
    const sampled = downsamplePolyline(pts, 20);
    expect(sampled).toHaveLength(20);
    expect(sampled[0]).toEqual(pts[0]);
    expect(sampled[sampled.length - 1]).toEqual(pts[pts.length - 1]);
  });

  it('maps Strava sport types accurately', () => {
    expect(mapStravaSport('Run')).toBe('run');
    expect(mapStravaSport('TrailRun')).toBe('trail_run');
    expect(mapStravaSport('Hike')).toBe('hike');
    expect(mapStravaSport('Walk')).toBe('walk');
    expect(mapStravaSport('GravelRide')).toBe('ride');
  });

  it('maps a Strava API activity summary to ParsedActivityCandidate', () => {
    const cand = stravaActivityToCandidate({
      id: 987654,
      name: 'Morning Marine Drive',
      sport_type: 'Run',
      start_date: '2026-11-30T01:00:00Z',
      moving_time: 1800,
      elapsed_time: 1850,
      distance: 6000,
      total_elevation_gain: 24,
      average_heartrate: 152.4,
      start_latlng: [18.943, 72.823],
      map: { summary_polyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' },
    });
    expect(cand).not.toBeNull();
    expect(cand!.id).toBe('strava-987654');
    expect(cand!.source).toBe('strava');
    expect(cand!.externalId).toBe('987654');
    expect(cand!.avgHeartRate).toBe(152);
    expect(cand!.avgPaceSecPerKm).toBeCloseTo(300, 1);
    expect(cand!.startCoordinate).toEqual([72.823, 18.943]);
    expect(cand!.hasFullStreams).toBe(false);
    expect(cand!.thumbnailPoints.length).toBe(3);
  });

  it('converts Strava streams into RawArrays with epoch timestamps', () => {
    const startMs = Date.parse('2026-11-30T01:00:00Z');
    const raw = stravaStreamsToRawArrays('Morning Run', startMs, {
      latlng: { data: [[18.94, 72.82], [18.95, 72.83]] },
      time: { data: [0, 12] },
      altitude: { data: [10, 14] },
      heartrate: { data: [140, 155] },
    });
    expect(raw).not.toBeNull();
    expect(raw!.lon[0]).toBeCloseTo(72.82);
    expect(raw!.lat[1]).toBeCloseTo(18.95);
    expect(raw!.ele[1]).toBe(14);
    expect(raw!.time[1]).toBe(startMs + 12000);
    expect(raw!.hr[1]).toBe(155);
  });
});
