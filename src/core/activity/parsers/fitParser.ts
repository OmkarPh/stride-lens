import FitParser from 'fit-file-parser';
import type { RawArrays } from '../../track/pipeline';
import { summarizeRawArrays } from '../dedup';
import type { ActivitySport, ParsedActivityCandidate } from '../types';

function mapFitSport(sport?: string | number, subSport?: string | number): ActivitySport {
  const s = String(sport ?? '').toLowerCase();
  const sub = String(subSport ?? '').toLowerCase();
  if (sub.includes('trail') || s === 'trail_running') return 'trail_run';
  if (s.includes('walk')) return 'walk';
  if (s.includes('hik')) return 'hike';
  if (s.includes('cycl') || s.includes('bik') || s.includes('rid')) return 'ride';
  return 'run';
}

/** Parse a binary .fit buffer into a ParsedActivityCandidate. */
export function parseFitBuffer(fileName: string, buffer: ArrayBuffer): Promise<ParsedActivityCandidate> {
  return new Promise((resolve, reject) => {
    const parser = new FitParser({
      force: true,
      speedUnit: 'm/s',
      lengthUnit: 'm',
      temperatureUnit: 'celsius',
      elapsedRecordField: true,
      mode: 'list',
    });

    parser.parse(buffer, (err, data) => {
      if (err || !data) {
        reject(new Error(`Failed to parse FIT file (${fileName}): ${err ?? 'Empty FIT payload'}`));
        return;
      }

      const records = (data?.records ?? []).filter(
        r => typeof r.position_lat === 'number' && typeof r.position_long === 'number'
          && Number.isFinite(r.position_lat) && Number.isFinite(r.position_long)
          && (Math.abs(r.position_lat) > 0.0001 || Math.abs(r.position_long) > 0.0001),
      );

      if (records.length < 2) {
        reject(new Error(`No GPS track points found in FIT file (${fileName}).`));
        return;
      }

      const n = records.length;
      const lon = new Float64Array(n);
      const lat = new Float64Array(n);
      const ele = new Float64Array(n);
      const time = new Float64Array(n);
      const hr = new Float64Array(n);

      for (let i = 0; i < n; i++) {
        const r = records[i];
        lon[i] = r.position_long!;
        lat[i] = r.position_lat!;
        const alt = r.enhanced_altitude ?? r.altitude;
        ele[i] = typeof alt === 'number' && Number.isFinite(alt) ? alt : NaN;
        const ts = r.timestamp instanceof Date
          ? r.timestamp.getTime()
          : typeof r.timestamp === 'number'
            ? r.timestamp
            : r.timestamp ? Date.parse(String(r.timestamp)) : NaN;
        time[i] = Number.isFinite(ts) ? ts : NaN;
        hr[i] = typeof r.heart_rate === 'number' && Number.isFinite(r.heart_rate) ? r.heart_rate : NaN;
      }

      const session = data?.sessions?.[0];
      const baseName = fileName.replace(/\.(fit|zip)$/i, '').replace(/^\d+_ACTIVITY$/i, '').trim();
      const firstTs = Number.isFinite(time[0]) ? new Date(time[0]) : null;
      const prettyTitle = baseName || (firstTs
        ? `Garmin Run · ${firstTs.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
        : 'Garmin Activity');

      const arrays: RawArrays = { name: prettyTitle, lon, lat, ele, time, hr };
      const id = `garmin_${crypto.randomUUID ? crypto.randomUUID() : Date.now() + '_' + Math.random().toString(36).slice(2, 8)}`;

      resolve(summarizeRawArrays(arrays, {
        id,
        source: 'garmin',
        sport: mapFitSport(session?.sport, session?.sub_sport),
        distanceMeters: session?.total_distance,
        durationSec: session?.total_timer_time ?? session?.total_elapsed_time,
        elevationGainMeters: session?.total_ascent,
      }));
    });
  });
}
