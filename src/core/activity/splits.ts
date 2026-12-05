import type { RawArrays } from '../track/pipeline';
import { haversine } from '../util/geo';

export interface SplitRow {
  index: number;
  distanceMeters: number;
  isPartial: boolean;
  durationSec: number;
  paceSecPerKm: number;
  gapSecPerKm: number;
  eleDeltaM: number;
  avgHr: number | null;
}

export interface CardiacDriftResult {
  driftPct: number;
  firstHalfHr: number;
  secondHalfHr: number;
  firstHalfGapSecPerKm: number;
  secondHalfGapSecPerKm: number;
  label: 'Strong aerobic efficiency' | 'Moderate drift' | 'High drift';
}

interface CleanSegment {
  distM: number;
  dtSec: number;
  eqDistM: number;
  eleDeltaM: number;
  hrWeightedSum: number;
  hrTimeSec: number;
}

const MAX_GPS_SPEED_MPS = 12;
const METERS_PER_MILE = 1609.344;

/** Minetti et al. (2002) running metabolic cost ratio relative to flat ground (3.6 J/kg/m). */
export function minettiCostRatio(grade: number): number {
  const g = Math.max(-0.3, Math.min(0.3, grade));
  const g2 = g * g;
  const g3 = g2 * g;
  const g4 = g3 * g;
  const g5 = g4 * g;
  const cost = 155.4 * g5 - 30.4 * g4 - 43.3 * g3 + 46.3 * g2 + 19.5 * g + 3.6;
  return Math.max(0.72, Math.min(2.6, cost / 3.6));
}

function buildCleanSegments(raw: RawArrays): CleanSegment[] {
  const n = Math.min(raw.lon.length, raw.lat.length, raw.time.length);
  if (n < 2) return [];

  const validIdx: number[] = [];
  const cumDist: number[] = [];
  let totalD = 0;

  for (let i = 0; i < n; i++) {
    const t = raw.time[i];
    const lat = raw.lat[i];
    const lon = raw.lon[i];
    if (!Number.isFinite(t) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (validIdx.length === 0) {
      validIdx.push(i);
      cumDist.push(0);
      continue;
    }
    const prev = validIdx[validIdx.length - 1];
    const dtSec = (t - raw.time[prev]) / 1000;
    if (dtSec <= 0) continue;
    const ds = haversine(raw.lon[prev], raw.lat[prev], lon, lat);
    if (ds <= 0 || ds / dtSec > MAX_GPS_SPEED_MPS) continue;
    totalD += ds;
    validIdx.push(i);
    cumDist.push(totalD);
  }

  const m = validIdx.length;
  if (m < 2) return [];

  // Smooth elevation with a +-25 m distance window to reject GPS altitude jitter.
  const smoothEle = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    const idx = validIdx[k];
    if (!Number.isFinite(raw.ele[idx])) {
      smoothEle[k] = NaN;
      continue;
    }
    const dCenter = cumDist[k];
    let sum = 0;
    let cnt = 0;
    for (let l = k; l >= 0 && dCenter - cumDist[l] <= 25; l--) {
      const e = raw.ele[validIdx[l]];
      if (Number.isFinite(e)) {
        sum += e;
        cnt++;
      }
    }
    for (let r = k + 1; r < m && cumDist[r] - dCenter <= 25; r++) {
      const e = raw.ele[validIdx[r]];
      if (Number.isFinite(e)) {
        sum += e;
        cnt++;
      }
    }
    smoothEle[k] = cnt > 0 ? sum / cnt : NaN;
  }

  const segments: CleanSegment[] = [];
  for (let k = 1; k < m; k++) {
    const i0 = validIdx[k - 1];
    const i1 = validIdx[k];
    const distM = cumDist[k] - cumDist[k - 1];
    const dtSec = (raw.time[i1] - raw.time[i0]) / 1000;
    if (distM <= 0 || dtSec <= 0) continue;

    // Skip long stationary pauses (> 15:00/km)
    if (dtSec / (distM / 1000) > 900) continue;

    const e0 = smoothEle[k - 1];
    const e1 = smoothEle[k];
    const hasEle = Number.isFinite(e0) && Number.isFinite(e1);
    const eleDeltaM = hasEle ? e1 - e0 : 0;
    const grade = hasEle ? eleDeltaM / distM : 0;
    const ratio = hasEle ? minettiCostRatio(grade) : 1;

    const hr0 = raw.hr[i0];
    const hr1 = raw.hr[i1];
    const hr =
      Number.isFinite(hr0) && hr0 > 30 && Number.isFinite(hr1) && hr1 > 30
        ? (hr0 + hr1) / 2
        : Number.isFinite(hr1) && hr1 > 30
          ? hr1
          : Number.isFinite(hr0) && hr0 > 30
            ? hr0
            : NaN;

    segments.push({
      distM,
      dtSec,
      eqDistM: distM * ratio,
      eleDeltaM,
      hrWeightedSum: Number.isFinite(hr) ? hr * dtSec : 0,
      hrTimeSec: Number.isFinite(hr) ? dtSec : 0,
    });
  }

  return segments;
}

/**
 * Computes boundary-interpolated 1 km or 1 mi splits (including partial final split >= 50 m)
 * with Grade-Adjusted Pace (GAP), elevation delta, and time-weighted average HR.
 */
export function computeDetailedSplits(
  raw: RawArrays,
  units: 'metric' | 'imperial' = 'metric'
): SplitRow[] {
  const segments = buildCleanSegments(raw);
  if (segments.length === 0) return [];

  const splitTargetM = units === 'imperial' ? METERS_PER_MILE : 1000;
  const splits: SplitRow[] = [];

  let curDist = 0;
  let curDt = 0;
  let curEqDist = 0;
  let curEle = 0;
  let curHrSum = 0;
  let curHrTime = 0;

  const pushSplit = (isPartial: boolean) => {
    if (curDist <= 0 || curDt <= 0) return;
    splits.push({
      index: splits.length + 1,
      distanceMeters: Math.round(curDist * 10) / 10,
      isPartial,
      durationSec: Math.round(curDt * 10) / 10,
      paceSecPerKm: curDt / (curDist / 1000),
      gapSecPerKm: curEqDist > 0 ? curDt / (curEqDist / 1000) : curDt / (curDist / 1000),
      eleDeltaM: Math.round(curEle),
      avgHr: curHrTime > 0 ? Math.round(curHrSum / curHrTime) : null,
    });
    curDist = 0;
    curDt = 0;
    curEqDist = 0;
    curEle = 0;
    curHrSum = 0;
    curHrTime = 0;
  };

  for (const seg of segments) {
    let remDist = seg.distM;
    let remDt = seg.dtSec;
    let remEq = seg.eqDistM;
    let remEle = seg.eleDeltaM;
    let remHrSum = seg.hrWeightedSum;
    let remHrTime = seg.hrTimeSec;

    while (curDist + remDist >= splitTargetM && splits.length < 100) {
      const need = splitTargetM - curDist;
      const frac = Math.max(0, Math.min(1, need / remDist));
      curDist += remDist * frac;
      curDt += remDt * frac;
      curEqDist += remEq * frac;
      curEle += remEle * frac;
      curHrSum += remHrSum * frac;
      curHrTime += remHrTime * frac;

      pushSplit(false);

      const rest = 1 - frac;
      remDist *= rest;
      remDt *= rest;
      remEq *= rest;
      remEle *= rest;
      remHrSum *= rest;
      remHrTime *= rest;
    }

    curDist += remDist;
    curDt += remDt;
    curEqDist += remEq;
    curEle += remEle;
    curHrSum += remHrSum;
    curHrTime += remHrTime;
  }

  if (curDist >= 50 && splits.length < 100) {
    pushSplit(true);
  }

  return splits;
}

/**
 * Computes aerobic decoupling (Cardiac Drift / Pa:Hr) between the 1st and 2nd halves
 * using GAP speed / HR Efficiency Factor. Returns null if duration < 20 min or < 70% HR coverage.
 */
export function computeCardiacDrift(raw: RawArrays): CardiacDriftResult | null {
  const segments = buildCleanSegments(raw);
  if (segments.length < 4) return null;

  let totalDt = 0;
  let totalHrTime = 0;
  for (const s of segments) {
    totalDt += s.dtSec;
    totalHrTime += s.hrTimeSec;
  }
  if (totalDt < 1200 || totalHrTime / totalDt < 0.7) return null;

  const midTime = totalDt / 2;
  let elapsed = 0;

  let eq1 = 0, dt1 = 0, hrSum1 = 0, hrTime1 = 0;
  let eq2 = 0, dt2 = 0, hrSum2 = 0, hrTime2 = 0;

  for (const seg of segments) {
    if (elapsed + seg.dtSec <= midTime) {
      eq1 += seg.eqDistM; dt1 += seg.dtSec; hrSum1 += seg.hrWeightedSum; hrTime1 += seg.hrTimeSec;
    } else if (elapsed >= midTime) {
      eq2 += seg.eqDistM; dt2 += seg.dtSec; hrSum2 += seg.hrWeightedSum; hrTime2 += seg.hrTimeSec;
    } else {
      const f1 = (midTime - elapsed) / seg.dtSec;
      const f2 = 1 - f1;
      eq1 += seg.eqDistM * f1; dt1 += seg.dtSec * f1; hrSum1 += seg.hrWeightedSum * f1; hrTime1 += seg.hrTimeSec * f1;
      eq2 += seg.eqDistM * f2; dt2 += seg.dtSec * f2; hrSum2 += seg.hrWeightedSum * f2; hrTime2 += seg.hrTimeSec * f2;
    }
    elapsed += seg.dtSec;
  }

  if (dt1 <= 0 || dt2 <= 0 || hrTime1 <= 0 || hrTime2 <= 0 || eq1 <= 0 || eq2 <= 0) return null;

  const hr1 = hrSum1 / hrTime1;
  const hr2 = hrSum2 / hrTime2;
  const vGap1 = eq1 / (dt1 / 60); // m/min
  const vGap2 = eq2 / (dt2 / 60); // m/min
  const ef1 = vGap1 / hr1;
  const ef2 = vGap2 / hr2;
  if (ef1 <= 0) return null;

  const driftPct = Math.round(((ef1 - ef2) / ef1) * 1000) / 10;
  const label: CardiacDriftResult['label'] =
    driftPct < 5
      ? 'Strong aerobic efficiency'
      : driftPct <= 10
        ? 'Moderate drift'
        : 'High drift';

  return {
    driftPct,
    firstHalfHr: Math.round(hr1),
    secondHalfHr: Math.round(hr2),
    firstHalfGapSecPerKm: dt1 / (eq1 / 1000),
    secondHalfGapSecPerKm: dt2 / (eq2 / 1000),
    label,
  };
}
