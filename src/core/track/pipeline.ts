import type { Track } from '../types';
import { haversine } from '../util/geo';
import { median, movingAverage } from './smooth';

/** Flat, transferable form of a parsed GPX (NaN marks missing values). */
export interface RawArrays {
  name: string;
  lon: Float64Array; lat: Float64Array; ele: Float64Array;
  time: Float64Array;   // epoch ms
  hr: Float64Array;
}

export interface PipelineOptions {
  /** Seconds per km used to synthesize time for untimed routes. */
  plannedPaceSecPerKm: number;
  /** Elevation provider used when GPX elevation is missing or garbage. */
  sampleDem?: (lon: number, lat: number) => number;
}

interface Pt { lon: number; lat: number; ele: number; t: number; hr: number }

const MAX_SPEED = 60;          // m/s, anything faster is a GPS spike (D21)
const STOP_SPEED = 0.5;        // m/s
const STOP_MIN_S = 10;

export function clean(raw: RawArrays): { pts: Pt[]; hasTime: boolean } {
  const all: Pt[] = [];
  for (let i = 0; i < raw.lon.length; i++) {
    if (!Number.isFinite(raw.lon[i]) || !Number.isFinite(raw.lat[i])) continue;
    all.push({ lon: raw.lon[i], lat: raw.lat[i], ele: raw.ele[i], t: raw.time[i], hr: raw.hr[i] });
  }
  const timed = all.filter(p => Number.isFinite(p.t));
  const hasTime = all.length > 1 && timed.length / all.length >= 0.8;
  const src = hasTime ? timed.sort((a, b) => a.t - b.t) : all;

  const pts: Pt[] = [];
  for (const p of src) {
    const prev = pts[pts.length - 1];
    if (!prev) { pts.push(p); continue; }
    if (hasTime) {
      if (p.t <= prev.t) continue;                              // duplicate timestamp
      const d = haversine(prev.lon, prev.lat, p.lon, p.lat);
      if (d / ((p.t - prev.t) / 1000) > MAX_SPEED) continue;    // spike
    } else if (p.lon === prev.lon && p.lat === prev.lat) continue;
    pts.push(p);
  }
  if (pts.length < 2) throw new Error('Not enough valid track points after cleaning.');
  return { pts, hasTime };
}

function elevationUsable(pts: Pt[]): boolean {
  const n = pts.filter(p => Number.isFinite(p.ele)).length;
  if (n / pts.length < 0.8) return false;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1].ele, b = pts[i].ele;
    if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(b - a) > 100) return false; // barometric garbage
  }
  return true;
}

/** Fill NaNs by linear interpolation (and edge extension). */
function fillGaps(a: Float64Array) {
  const n = a.length;
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(a[i])) continue;
    if (last === -1) for (let j = 0; j < i; j++) a[j] = a[i];
    else for (let j = last + 1; j < i; j++) a[j] = a[last] + (a[i] - a[last]) * (j - last) / (i - last);
    last = i;
  }
  if (last === -1) a.fill(0);
  else for (let j = last + 1; j < n; j++) a[j] = a[last];
}

export function buildTrack(raw: RawArrays, opts: PipelineOptions): Track {
  const { pts, hasTime } = clean(raw);
  const n0 = pts.length;

  // --- elevation source
  const ele0 = new Float64Array(n0);
  let useGpx = elevationUsable(pts);
  if (useGpx && opts.sampleDem) {
    const diffs: number[] = [];
    const step = Math.max(1, Math.floor(n0 / 200));
    for (let i = 0; i < n0; i += step) {
      const d = opts.sampleDem(pts[i].lon, pts[i].lat);
      if (Number.isFinite(d) && Number.isFinite(pts[i].ele)) diffs.push(pts[i].ele - d);
    }
    diffs.sort((a, b) => a - b);
    const medianOffset = diffs.length ? diffs[diffs.length >> 1] : 0;
    if (Math.abs(medianOffset) > 40) useGpx = false;   // e.g. ellipsoid heights or a bad barometer (D4, B9)
  }
  for (let i = 0; i < n0; i++) {
    ele0[i] = useGpx ? pts[i].ele : (opts.sampleDem?.(pts[i].lon, pts[i].lat) ?? NaN);
  }
  fillGaps(ele0);
  const hr0 = new Float64Array(n0);
  for (let i = 0; i < n0; i++) hr0[i] = pts[i].hr;
  const hasHeartRate = hr0.some(Number.isFinite);
  if (hasHeartRate) fillGaps(hr0);

  // --- cumulative raw distance, raw time
  const d0 = new Float64Array(n0);
  for (let i = 1; i < n0; i++) d0[i] = d0[i - 1] + haversine(pts[i - 1].lon, pts[i - 1].lat, pts[i].lon, pts[i].lat);
  const startTime = hasTime ? pts[0].t : NaN;
  const t0 = new Float64Array(n0);
  if (hasTime) for (let i = 0; i < n0; i++) t0[i] = (pts[i].t - startTime) / 1000;
  else { const v = 1000 / opts.plannedPaceSecPerKm; for (let i = 0; i < n0; i++) t0[i] = d0[i] / v; }

  // --- resample onto a uniform grid: 1 s (timed) or 10 m (untimed) (D3)
  const key = hasTime ? t0 : d0;
  const step = hasTime ? 1 : 10;
  const n = Math.max(2, Math.floor(key[n0 - 1] / step) + 1);
  const lon = new Float64Array(n), lat = new Float64Array(n), eleR = new Float64Array(n), hrR = new Float64Array(n);
  const t = new Float64Array(n);
  const dist = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.min(i * step, key[n0 - 1]);
    while (j < n0 - 2 && key[j + 1] < k) j++;
    const span = key[j + 1] - key[j];
    const f = span > 0 ? Math.min(1, Math.max(0, (k - key[j]) / span)) : 0;
    lon[i] = pts[j].lon + (pts[j + 1].lon - pts[j].lon) * f;
    lat[i] = pts[j].lat + (pts[j + 1].lat - pts[j].lat) * f;
    eleR[i] = ele0[j] + (ele0[j + 1] - ele0[j]) * f;
    hrR[i] = hr0[j] + (hr0[j + 1] - hr0[j]) * f;
    t[i] = t0[j] + (t0[j + 1] - t0[j]) * f;
    dist[i] = d0[j] + (d0[j + 1] - d0[j]) * f;   // raw cumulative distance, so switchbacks are not cut (D3, B5)
  }

  // --- smoothing: position light, elevation heavy (both centered = zero-phase)
  const lonS = movingAverage(lon, 3), latS = movingAverage(lat, 3);
  lonS[0] = lon[0]; latS[0] = lat[0]; lonS[n - 1] = lon[n - 1]; latS[n - 1] = lat[n - 1];
  const eleWin = hasTime ? 15 : 5;   // untimed samples are 10 m apart
  const ele = movingAverage(median(eleR, 5), eleWin);

  // --- stats

  // Net displacement of the smoothed positions, not path length: GPS jitter while standing still
  // zig-zags and would otherwise look like ~1–2 m/s of movement, hiding stops. (D15, B14)
  const speed = new Float32Array(n);
  const half = hasTime ? 5 : 1;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half), b = Math.min(n - 1, i + half);
    const dt = t[b] - t[a];
    speed[i] = dt > 0 ? haversine(lonS[a], latS[a], lonS[b], latS[b]) / dt : 0;
  }

  const gradeRaw = new Float64Array(n);
  let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) {
    while (lo < i && dist[i] - dist[lo] > 50) lo++;
    while (hi < n - 1 && dist[hi] - dist[i] < 50) hi++;
    const dd = dist[hi] - dist[lo];
    gradeRaw[i] = dd > 20 ? ((ele[hi] - ele[lo]) / dd) * 100 : 0;
  }
  const grade = Float32Array.from(movingAverage(gradeRaw, 5));

  const gain = new Float32Array(n);
  let ref = ele[0], acc = 0;
  for (let i = 0; i < n; i++) {
    if (ele[i] > ref + 3) { acc += ele[i] - ref; ref = ele[i]; }
    else if (ele[i] < ref) ref = ele[i];
    gain[i] = acc;
  }

  // moving time: exclude runs slower than STOP_SPEED lasting > STOP_MIN_S
  const isStop = new Uint8Array(n);
  if (hasTime) {
    let runStart = -1;
    for (let i = 0; i <= n; i++) {
      const slow = i < n && speed[i] < STOP_SPEED;
      if (slow && runStart < 0) runStart = i;
      if (!slow && runStart >= 0) {
        if (t[i - 1] - t[runStart] > STOP_MIN_S) for (let k = runStart; k < i; k++) isStop[k] = 1;
        runStart = -1;
      }
    }
  }
  const moving = new Float64Array(n);
  for (let i = 1; i < n; i++) moving[i] = moving[i - 1] + (isStop[i] ? 0 : t[i] - t[i - 1]);

  const paceSpeed = displaySpeed(dist, moving, isStop, hasTime);

  let w = Infinity, s = Infinity, e = -Infinity, nn = -Infinity;
  for (let i = 0; i < n; i++) {
    if (lonS[i] < w) w = lonS[i]; if (lonS[i] > e) e = lonS[i];
    if (latS[i] < s) s = latS[i]; if (latS[i] > nn) nn = latS[i];
  }

  return {
    name: raw.name, hasTime, hasHeartRate, startTime,
    t, lon: lonS, lat: latS, ele: Float32Array.from(ele), dist, speed, paceSpeed, grade, gain, moving,
    hr: hasHeartRate ? Float32Array.from(movingAverage(hrR, 3)) : undefined,
    bbox: [w, s, e, nn],
    elevationSource: useGpx ? 'gpx' : opts.sampleDem ? 'dem' : 'none',
  };
}

/**
 * Speed for the on-screen pace card. Instantaneous GPS pace jumps by 30–60 s/km from second to second,
 * and a 25 s video skips several seconds of activity per frame, so the raw number flickers. Instead use
 * distance over moving time across a centered ~400 m window (at least ±20 s), then a gentle zero-phase
 * moving average. Pauses are skipped, so a stop doesn't drag the number down; during a stop it reads 0.
 * See D14, B13. The timeline widens the window further for compressed videos (paceForVideo).
 */
export function displaySpeed(dist: Float64Array, moving: Float64Array, isStop: Uint8Array, hasTime: boolean,
                             halfM = 200, minHalfS = 20): Float32Array {
  const n = dist.length;
  // distance covered while moving (GPS drift during a stop would otherwise inflate the pace around it)
  const movDist = new Float64Array(n);
  for (let i = 1; i < n; i++) movDist[i] = movDist[i - 1] + (isStop[i] ? 0 : dist[i] - dist[i - 1]);
  dist = movDist;
  const raw = new Float64Array(n);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    while (a < i && dist[i] - dist[a + 1] >= halfM && moving[i] - moving[a + 1] >= minHalfS) a++;
    if (b < i) b = i;
    while (b < n - 1 && (dist[b] - dist[i] < halfM || moving[b] - moving[i] < minHalfS)) b++;
    const dm = moving[b] - moving[a];
    raw[i] = dm > 0 ? (dist[b] - dist[a]) / dm : 0;
  }
  const sm = movingAverage(raw, hasTime ? 31 : 3);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = isStop[i] ? 0 : sm[i];
  return out;
}
