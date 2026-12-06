import type { RawArrays } from '../track/pipeline';
import { haversine } from '../util/geo';
import { computeCardiacDrift, computeDetailedSplits } from './splits';
import type {
  CardiacDriftSummary,
  HrZoneSummaryRow,
  SplitSummary,
  StoredActivity,
  TraceSamplePoint,
} from './types';
import { computeZoneBreakdown, type HrZoneConfig } from './zones';

export function buildTraceSample(raw: RawArrays, maxPoints = 120): TraceSamplePoint[] {
  const n = Math.min(raw.lon.length, raw.lat.length);
  if (n === 0) return [];

  const t0 = Number.isFinite(raw.time[0]) ? raw.time[0] : 0;
  const cumDist = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const lon1 = raw.lon[i - 1], lat1 = raw.lat[i - 1];
    const lon2 = raw.lon[i], lat2 = raw.lat[i];
    const d = Number.isFinite(lon1) && Number.isFinite(lat1) && Number.isFinite(lon2) && Number.isFinite(lat2)
      ? haversine(lon1, lat1, lon2, lat2)
      : 0;
    cumDist[i] = cumDist[i - 1] + (d <= 200 ? d : 0);
  }

  const count = Math.min(maxPoints, n);
  const out: TraceSamplePoint[] = [];
  for (let k = 0; k < count; k++) {
    const idx = count === 1 ? 0 : Math.round((k * (n - 1)) / (count - 1));
    const distM = Math.round(cumDist[idx]);
    const elapsedSec = Number.isFinite(raw.time[idx]) && t0 > 0
      ? Math.max(0, Math.round((raw.time[idx] - t0) / 1000))
      : 0;
    const hrVal = raw.hr?.[idx];
    const hr = Number.isFinite(hrVal) && hrVal > 20 ? Math.round(hrVal) : null;
    const eleVal = raw.ele?.[idx];
    const ele = Number.isFinite(eleVal) ? Math.round(eleVal) : null;
    const lon = Math.round(raw.lon[idx] * 1e5) / 1e5;
    const lat = Math.round(raw.lat[idx] * 1e5) / 1e5;
    if (Number.isFinite(lon) && Number.isFinite(lat)) {
      out.push([distM, elapsedSec, hr, ele, lon, lat]);
    }
  }
  return out;
}

export function enrichActivityAnalytics(
  activity: StoredActivity,
  raw: RawArrays,
  hrZoneConfig: HrZoneConfig
): StoredActivity {
  const splits = computeDetailedSplits(raw, 'metric');
  const splitsSummary: SplitSummary[] | undefined = splits.length > 0
    ? splits.map(s => ({
        km: s.index,
        paceSec: Math.round(s.paceSecPerKm),
        gapSec: Math.round(s.gapSecPerKm),
        ...(s.avgHr != null ? { avgHr: Math.round(s.avgHr) } : {}),
        elevDelta: Math.round(s.eleDeltaM),
      }))
    : activity.splitsSummary;

  const zoneBreakdown = computeZoneBreakdown(raw.hr, raw.time, hrZoneConfig);
  const hrZones: HrZoneSummaryRow[] | undefined = zoneBreakdown.totalSamples > 0
    ? zoneBreakdown.zones.map(z => ({
        zone: z.zone,
        label: z.name,
        sec: z.seconds,
        pct: z.percent,
      }))
    : activity.hrZones;

  const drift = computeCardiacDrift(raw);
  const cardiacDrift: CardiacDriftSummary | undefined = drift
    ? {
        driftPct: drift.driftPct,
        firstHalfHr: drift.firstHalfHr,
        secondHalfHr: drift.secondHalfHr,
        label: drift.label,
      }
    : activity.cardiacDrift;

  const traceSample = buildTraceSample(raw, 120);

  return {
    ...activity,
    ...(splitsSummary ? { splitsSummary } : {}),
    ...(hrZones ? { hrZones } : {}),
    ...(cardiacDrift ? { cardiacDrift } : {}),
    ...(traceSample.length > 0 ? { traceSample } : {}),
  };
}
