import { describe, expect, it } from 'vitest';
import { encodeRunFit, encodeRunGpx, encodeRunTcx } from '../exporters';
import { parseFitBuffer } from '../parsers/fitParser';
import type { StoredActivity } from '../types';
import type { RawArrays } from '../../track/pipeline';

const sampleActivity: StoredActivity = {
  id: 'run-1',
  source: 'garmin',
  sport: 'run',
  name: 'Morning Tempo Run',
  startTime: Date.UTC(2026, 11, 12, 6, 30, 0),
  durationSec: 120,
  distanceMeters: 400,
  elevationGainMeters: 12,
  avgPaceSecPerKm: 300,
  avgHeartRate: 152,
  thumbnailPoints: [],
  startCoordinate: [72.8777, 19.076],
  dedupHash: 'hash',
  hasFullStreams: true,
};

const sampleRaw: RawArrays = {
  name: 'Morning Tempo Run',
  lat: new Float64Array([19.076, 19.077, 19.078, 19.079]),
  lon: new Float64Array([72.8777, 72.878, 72.8783, 72.8786]),
  ele: new Float64Array([10, 14, 18, 22]),
  time: new Float64Array([
    Date.UTC(2026, 11, 12, 6, 30, 0),
    Date.UTC(2026, 11, 12, 6, 30, 40),
    Date.UTC(2026, 11, 12, 6, 31, 20),
    Date.UTC(2026, 11, 12, 6, 32, 0),
  ]),
  hr: new Float64Array([145, 150, 155, 158]),
};

describe('run exporters', () => {
  it('exports valid GPX 1.1 with metadata, trackpoints, elevation, and heart rate', () => {
    const gpx = encodeRunGpx(sampleActivity, sampleRaw);
    expect(gpx).toContain('<gpx version="1.1"');
    expect(gpx).toContain('<name>Morning Tempo Run</name>');
    expect(gpx).toContain('<trkpt lat="19.0760000" lon="72.8777000"><ele>10.0</ele>');
    expect(gpx).toContain('<gpxtpx:hr>158</gpxtpx:hr>');
  });

  it('exports valid TCX with trackpoints, distance, and heart rate', () => {
    const tcx = encodeRunTcx(sampleActivity, sampleRaw);
    expect(tcx).toContain('<TrainingCenterDatabase');
    expect(tcx).toContain('<Activity Sport="Running">');
    expect(tcx).toContain('<LatitudeDegrees>19.0760000</LatitudeDegrees>');
    expect(tcx).toContain('<HeartRateBpm><Value>158</Value></HeartRateBpm>');
  });

  it('exports valid binary FIT that round-trips through parseFitBuffer', async () => {
    const fit = encodeRunFit(sampleActivity, sampleRaw);
    const buf = fit.buffer.slice(fit.byteOffset, fit.byteOffset + fit.byteLength) as ArrayBuffer;
    const parsed = await parseFitBuffer('morning-tempo-run.fit', buf);
    expect(parsed.rawArrays?.lat.length).toBe(4);
    expect(parsed.avgHeartRate).toBeGreaterThan(140);
    expect(parsed.distanceMeters).toBeGreaterThan(300);
  });
});
