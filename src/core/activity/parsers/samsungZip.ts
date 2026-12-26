import type JSZip from 'jszip';
import type { RawArrays } from '../../track/pipeline';
import { summarizeRawArrays } from '../dedup';
import type { ActivitySport, ParsedActivityCandidate } from '../types';

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function mapSamsungSport(code: string | undefined): ActivitySport {
  switch (code) {
    case '1001': return 'walk';
    case '1002': return 'run';
    case '11007': return 'ride';
    case '13001': return 'hike';
    default: return 'run';
  }
}

function sportLabel(sport: ActivitySport): string {
  switch (sport) {
    case 'walk': return 'Walk';
    case 'hike': return 'Hike';
    case 'ride': return 'Ride';
    case 'trail_run': return 'Trail Run';
    default: return 'Run';
  }
}

interface SamsungLocPoint {
  latitude?: number;
  longitude?: number;
  altitude?: number;
  start_time?: number;
}

interface SamsungLivePoint {
  heart_rate?: number;
  start_time?: number;
}

/** Merge heart rate samples from live_data onto location timestamps using two-pointer sweep. */
function matchHeartRate(locTimes: Float64Array, live: SamsungLivePoint[]): Float64Array {
  const hr = new Float64Array(locTimes.length);
  hr.fill(NaN);
  const validLive = live
    .filter(p => typeof p.start_time === 'number' && typeof p.heart_rate === 'number' && p.heart_rate > 30)
    .sort((a, b) => a.start_time! - b.start_time!);
  if (validLive.length === 0) return hr;

  let j = 0;
  for (let i = 0; i < locTimes.length; i++) {
    const t = locTimes[i];
    if (!Number.isFinite(t)) continue;
    while (j + 1 < validLive.length && Math.abs(validLive[j + 1].start_time! - t) <= Math.abs(validLive[j].start_time! - t)) {
      j++;
    }
    if (Math.abs(validLive[j].start_time! - t) <= 15_000) {
      hr[i] = validLive[j].heart_rate!;
    }
  }
  return hr;
}

export interface SamsungExportEntry {
  name: string;
  readText: () => Promise<string>;
}

/** Parse a Samsung Health personal data export (ZIP or folder entries) into ParsedActivityCandidate[]. */
export async function parseSamsungHealthEntries(entries: SamsungExportEntry[]): Promise<ParsedActivityCandidate[]> {
  const exerciseCsvFile = entries.find(f => /shealth\.exercise\.\d+\.csv$/i.test(f.name) || /health\.exercise\.\d+\.csv$/i.test(f.name));
  if (!exerciseCsvFile) {
    throw new Error('Could not find Samsung Health exercise CSV inside this export.');
  }

  // Index JSON files by basename for O(1) lookup
  const jsonByName = new Map<string, SamsungExportEntry>();
  for (const f of entries) {
    if (f.name.endsWith('.json')) {
      const base = f.name.split('/').pop();
      if (base) jsonByName.set(base, f);
    }
  }

  const csvText = await exerciseCsvFile.readText();
  const rawLines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim().length > 0);
  if (rawLines.length < 2) return [];

  // Line 0 is Samsung metadata ("com.samsung.shealth.exercise,7014003,18"), Line 1 is headers
  const headerIdx = rawLines[0].includes('location_data') ? 0 : 1;
  const headers = parseCsvLine(rawLines[headerIdx]);
  const col = (name: string) => headers.indexOf(name);

  const idxLoc = col('com.samsung.health.exercise.location_data') !== -1
    ? col('com.samsung.health.exercise.location_data')
    : col('location_data');
  const idxLive = col('com.samsung.health.exercise.live_data') !== -1
    ? col('com.samsung.health.exercise.live_data')
    : col('live_data');
  const idxUuid = col('com.samsung.health.exercise.datauuid');
  const idxStart = col('com.samsung.health.exercise.start_time');
  const idxDur = col('com.samsung.health.exercise.duration');
  const idxDist = col('com.samsung.health.exercise.distance');
  const idxType = col('com.samsung.health.exercise.exercise_type');
  const idxGain = col('com.samsung.health.exercise.altitude_gain');
  const idxTitle = col('title');

  if (idxLoc === -1) return [];

  const candidates: ParsedActivityCandidate[] = [];

  for (let i = headerIdx + 1; i < rawLines.length; i++) {
    const row = parseCsvLine(rawLines[i]);
    const locFileName = row[idxLoc]?.trim();
    if (!locFileName) continue;

    const locObj = jsonByName.get(locFileName);
    if (!locObj) continue;

    let locPoints: SamsungLocPoint[];
    try {
      locPoints = JSON.parse(await locObj.readText());
    } catch {
      continue;
    }
    if (!Array.isArray(locPoints)) continue;

    const validLocs = locPoints.filter(
      p => typeof p.latitude === 'number' && typeof p.longitude === 'number'
        && Number.isFinite(p.latitude) && Number.isFinite(p.longitude),
    );
    if (validLocs.length < 2) continue;

    const n = validLocs.length;
    const lon = new Float64Array(n);
    const lat = new Float64Array(n);
    const ele = new Float64Array(n);
    const time = new Float64Array(n);

    for (let k = 0; k < n; k++) {
      const p = validLocs[k];
      lon[k] = p.longitude!;
      lat[k] = p.latitude!;
      // Samsung sometimes records -78.5 or 0.0 when barometer/GPS altitude is uncalibrated; still pass finite values
      ele[k] = typeof p.altitude === 'number' && Number.isFinite(p.altitude) && p.altitude > -50 ? p.altitude : NaN;
      time[k] = typeof p.start_time === 'number' && Number.isFinite(p.start_time) ? p.start_time : NaN;
    }

    let hr = new Float64Array(n);
    hr.fill(NaN);
    const liveFileName = idxLive !== -1 ? row[idxLive]?.trim() : '';
    if (liveFileName && jsonByName.has(liveFileName)) {
      try {
        const liveData: SamsungLivePoint[] = JSON.parse(await jsonByName.get(liveFileName)!.readText());
        if (Array.isArray(liveData)) hr = matchHeartRate(time, liveData);
      } catch { /* ignore malformed live_data */ }
    }

    const sport = mapSamsungSport(idxType !== -1 ? row[idxType]?.trim() : undefined);
    const customTitle = idxTitle !== -1 ? row[idxTitle]?.trim() : '';
    const startMs = Number.isFinite(time[0])
      ? time[0]
      : (idxStart !== -1 && row[idxStart] ? Date.parse(row[idxStart].replace(' ', 'T') + 'Z') : NaN);
    const dateLabel = Number.isFinite(startMs)
      ? new Date(startMs).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
      : '';
    const name = customTitle || `Samsung ${sportLabel(sport)}${dateLabel ? ' · ' + dateLabel : ''}`;

    const durMs = idxDur !== -1 ? Number.parseFloat(row[idxDur]) : NaN;
    const distM = idxDist !== -1 ? Number.parseFloat(row[idxDist]) : NaN;
    const gainM = idxGain !== -1 ? Number.parseFloat(row[idxGain]) : NaN;
    const uuid = idxUuid !== -1 ? row[idxUuid]?.trim() : '';

    const arrays: RawArrays = { name, lon, lat, ele, time, hr };
    candidates.push(summarizeRawArrays(arrays, {
      id: uuid ? `samsung_${uuid}` : `samsung_${i}_${Date.now()}`,
      externalId: uuid || undefined,
      source: 'samsung',
      sport,
      distanceMeters: Number.isFinite(distM) && distM > 0 ? distM : undefined,
      durationSec: Number.isFinite(durMs) && durMs > 0 ? durMs / 1000 : undefined,
      elevationGainMeters: Number.isFinite(gainM) && gainM > 0 ? gainM : undefined,
    }));
  }

  return candidates;
}

/** Parse a Samsung Health personal data export ZIP archive into ParsedActivityCandidate[]. */
export async function parseSamsungHealthZip(zip: JSZip): Promise<ParsedActivityCandidate[]> {
  const entries: SamsungExportEntry[] = Object.values(zip.files)
    .filter(f => !f.dir)
    .map(f => ({
      name: f.name,
      readText: () => f.async('string'),
    }));
  return parseSamsungHealthEntries(entries);
}
