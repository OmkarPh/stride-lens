import { existsSync, readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { computeDedupHash, downsampleForThumbnail, geohash6, haversineMeters, isDuplicateActivity, markDuplicates } from '../dedup';
import { parseFitBuffer } from '../parsers/fitParser';
import { parseSamsungHealthZip } from '../parsers/samsungZip';
import type { ParsedActivityCandidate } from '../types';

const GARMIN_ZIP = '/Users/omkar/Downloads/kalyan-halfmarathon.zip';
const SAMSUNG_ZIP = '/Users/omkar/Downloads/samsunghealth_omkarphansopkar_20261129143922.zip';

describe('Activity deduplication & thumbnails', () => {
  it('computes deterministic geohash6 and haversine distance', () => {
    const g1 = geohash6(18.9438, 72.8232);
    const g2 = geohash6(18.9439, 72.8233);
    expect(g1).toHaveLength(6);
    expect(g1).toBe(g2);

    const dist = haversineMeters([72.8232, 18.9438], [72.8232, 18.9448]);
    expect(dist).toBeGreaterThan(100);
    expect(dist).toBeLessThan(120);
  });

  it('detects duplicate activities across different providers with slight GPS/time drift', () => {
    const baseTime = Date.UTC(2026, 10, 29, 6, 30, 0);
    const garminRun: ParsedActivityCandidate = {
      id: 'garmin_1',
      source: 'garmin',
      name: 'Morning Half Marathon',
      sport: 'run',
      startTime: baseTime,
      durationSec: 6300,
      distanceMeters: 21100,
      elevationGainMeters: 120,
      avgPaceSecPerKm: 298,
      startCoordinate: [73.1305, 19.2403],
      thumbnailPoints: [],
      dedupHash: computeDedupHash({ startTime: baseTime, distanceMeters: 21100, startCoordinate: [73.1305, 19.2403] }),
      hasFullStreams: true,
    };

    // Same run recorded on Strava/Samsung with +45s clock drift, +180m distance diff, ~25m start drift
    const stravaRun: ParsedActivityCandidate = {
      ...garminRun,
      id: 'strava_1',
      source: 'strava',
      startTime: baseTime + 45_000,
      distanceMeters: 21280,
      startCoordinate: [73.1307, 19.2404],
      dedupHash: computeDedupHash({ startTime: baseTime + 45_000, distanceMeters: 21280, startCoordinate: [73.1307, 19.2404] }),
    };

    expect(isDuplicateActivity(garminRun, stravaRun)).toBe(true);

    const marked = markDuplicates([stravaRun], [garminRun]);
    expect(marked[0].isDuplicate).toBe(true);
    expect(marked[0].duplicateOf?.source).toBe('garmin');
  });

  it('does not flag distinct runs on different days or locations as duplicates', () => {
    const t1 = Date.UTC(2026, 10, 29, 6, 30, 0);
    const t2 = Date.UTC(2026, 10, 30, 6, 30, 0);
    const r1: ParsedActivityCandidate = {
      id: '1', source: 'strava', name: 'Run 1', sport: 'run',
      startTime: t1, durationSec: 3000, distanceMeters: 10000, elevationGainMeters: 50,
      avgPaceSecPerKm: 300, startCoordinate: [72.82, 18.94], thumbnailPoints: [],
      dedupHash: computeDedupHash({ startTime: t1, distanceMeters: 10000, startCoordinate: [72.82, 18.94] }),
      hasFullStreams: true,
    };
    const r2: ParsedActivityCandidate = {
      ...r1, id: '2', startTime: t2,
      dedupHash: computeDedupHash({ startTime: t2, distanceMeters: 10000, startCoordinate: [72.82, 18.94] }),
    };
    expect(isDuplicateActivity(r1, r2)).toBe(false);
  });

  it('downsamples coordinate streams cleanly for SVG thumbnails', () => {
    const lon = new Float64Array(500);
    const lat = new Float64Array(500);
    for (let i = 0; i < 500; i++) {
      lon[i] = 72.8 + i * 0.0001;
      lat[i] = 18.9 + i * 0.0001;
    }
    const pts = downsampleForThumbnail(lon, lat, 48);
    expect(pts).toHaveLength(48);
    expect(pts[0]).toEqual([lon[0], lat[0]]);
    expect(pts[47][0]).toBeCloseTo(lon[499], 6);
  });
});

describe('Real-world Garmin FIT & Samsung Health ZIP parsers', () => {
  it.skipIf(!existsSync(GARMIN_ZIP))('parses Garmin kalyan-halfmarathon.zip (.fit inside zip)', async () => {
    const buf = readFileSync(GARMIN_ZIP);
    const zip = await JSZip.loadAsync(buf);
    const fitEntry = Object.values(zip.files).find(f => f.name.endsWith('.fit'))!;
    expect(fitEntry).toBeDefined();

    const fitBuf = await fitEntry.async('arraybuffer');
    const activity = await parseFitBuffer(fitEntry.name, fitBuf);

    expect(activity.source).toBe('garmin');
    expect(activity.distanceMeters).toBeGreaterThan(20000);
    expect(activity.distanceMeters).toBeLessThan(22500);
    expect(activity.durationSec).toBeGreaterThan(3600);
    expect(activity.thumbnailPoints.length).toBeGreaterThan(10);
    expect(activity.rawArrays?.lon.length).toBeGreaterThan(500);
    expect(activity.avgHeartRate).toBeGreaterThan(90);
  });

  it.skipIf(!existsSync(SAMSUNG_ZIP))('parses Samsung Health personal data ZIP export', async () => {
    const buf = readFileSync(SAMSUNG_ZIP);
    const zip = await JSZip.loadAsync(buf);
    const activities = await parseSamsungHealthZip(zip);

    expect(activities.length).toBeGreaterThanOrEqual(15);
    const first = activities[0];
    expect(first.source).toBe('samsung');
    expect(first.distanceMeters).toBeGreaterThan(100);
    expect(first.thumbnailPoints.length).toBeGreaterThan(2);
    expect(first.rawArrays?.lon.length).toBeGreaterThan(10);
  });
});
