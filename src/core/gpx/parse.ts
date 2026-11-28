import { gpx } from '@tmcw/togeojson';

/** Raw output of the GPX parser. Runs on the main thread (needs DOMParser), see D18. */
export interface RawTrack {
  name: string;
  coords: number[][];          // [lon, lat, ele?]
  times: (string | null)[];
  hr: (number | null)[];
}

export function parseGpx(name: string, text: string): RawTrack {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('This file is not valid GPX.');
  const fc = gpx(doc);

  // Concatenate all LineString / MultiLineString parts (multi-segment tracks)
  const coords: number[][] = [];
  const times: (string | null)[] = [];
  const hr: (number | null)[] = [];
  for (const f of fc.features) {
    const g = f.geometry;
    const lines: number[][][] =
      g?.type === 'LineString' ? [g.coordinates] :
      g?.type === 'MultiLineString' ? g.coordinates : [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cp: any = f.properties?.coordinateProperties ?? {};
    const tList = Array.isArray(cp.times?.[0]) ? cp.times : [cp.times ?? []];
    const hList = Array.isArray(cp.heart?.[0]) ? cp.heart : [cp.heart ?? []];
    lines.forEach((line, i) => {
      line.forEach((c, j) => {
        coords.push(c);
        times.push(tList[i]?.[j] ?? null);
        hr.push(hList[i]?.[j] ?? null);
      });
    });
  }
  if (coords.length < 2) throw new Error('No track points found in this GPX.');

  // togeojson only recognises "hr"/"gpxtpx:hr"; Garmin Connect writes e.g. "ns3:hr". Match by local name (B11).
  if (!hr.some(h => h != null)) {
    const pts = doc.getElementsByTagName('trkpt');
    if (pts.length === coords.length) {
      let found = false;
      for (let i = 0; i < pts.length; i++) {
        const el = Array.from(pts[i].getElementsByTagName('*')).find(e => e.localName === 'hr');
        const v = el ? Number.parseFloat(el.textContent ?? '') : NaN;
        hr[i] = Number.isFinite(v) ? v : null;
        if (hr[i] != null) found = true;
      }
      if (!found) hr.fill(null);
    }
  }
  const trackName = (fc.features[0]?.properties?.name as string | undefined)?.trim() || name;
  return { name: prettyName(trackName, times.find(Boolean) ?? null), coords, times, hr };
}

/** Quick summary used by the phase-1 UI before the full worker pipeline exists. */
export function summarize(raw: RawTrack) {
  let dist = 0;
  const R = 6371008.8;
  const rad = Math.PI / 180;
  for (let i = 1; i < raw.coords.length; i++) {
    const [lon1, lat1] = raw.coords[i - 1];
    const [lon2, lat2] = raw.coords[i];
    const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    dist += 2 * R * Math.asin(Math.sqrt(a));
  }
  const timed = raw.times.filter(Boolean).length;
  const first = raw.times.find(Boolean), last = [...raw.times].reverse().find(Boolean);
  const durationS = first && last ? (Date.parse(last) - Date.parse(first)) / 1000 : null;
  const eles = raw.coords.map(c => c[2]).filter((e): e is number => typeof e === 'number');
  return {
    points: raw.coords.length,
    distanceM: dist,
    hasTime: timed / raw.coords.length >= 0.8,
    durationS,
    hasElevation: eles.length > 0,
    hasHeartRate: raw.hr.some(h => h != null),
  };
}

export function bboxOf(coords: number[][]): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [lon, lat] of coords) {
    if (lon < w) w = lon; if (lon > e) e = lon;
    if (lat < s) s = lat; if (lat > n) n = lat;
  }
  return [w, s, e, n];
}

import type { RawArrays } from '../track/pipeline';

/** Flatten to typed arrays for transfer to the worker. */
export function toRawArrays(raw: RawTrack): RawArrays {
  const n = raw.coords.length;
  const lon = new Float64Array(n), lat = new Float64Array(n), ele = new Float64Array(n);
  const time = new Float64Array(n), hr = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const c = raw.coords[i];
    lon[i] = c[0]; lat[i] = c[1];
    ele[i] = typeof c[2] === 'number' ? c[2] : NaN;
    const t = raw.times[i];
    time[i] = t ? Date.parse(t) : NaN;
    hr[i] = raw.hr[i] ?? NaN;
  }
  return { name: raw.name, lon, lat, ele, time, hr };
}

/** Device exports often name tracks like "20260905_170140.gpx"; turn those into "Activity · 5 Sep 2026" (D20). */
export function prettyName(name: string, firstTime: string | null): string {
  const base = name.replace(/\.gpx$/i, '').trim();
  const m = /^(\d{4})(\d{2})(\d{2})[_-]?\d{0,6}$/.exec(base);
  if (!m && base) return base;
  const d = firstTime ? new Date(firstTime) : m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  if (!d || Number.isNaN(d.getTime())) return base || 'Activity';
  const hour = d.getHours();
  const part = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
  return `${part} activity · ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}
