export const DEFAULT_RUNNER_AGE = 25;

export type ZoneNumber = 1 | 2 | 3 | 4 | 5;

export interface HeartRateZone {
  zone: ZoneNumber;
  name: string;
  color: string;
  minBpm: number;
  maxBpm: number;
}

export interface HrZoneConfig {
  age: number;
  maxHr: number;
  zones: HeartRateZone[];
}

export interface ZoneBreakdownRow extends HeartRateZone {
  seconds: number;
  percent: number;
}

export interface ZoneBreakdown {
  totalSeconds: number;
  totalSamples: number;
  zones: ZoneBreakdownRow[];
}

const ZONE_META: ReadonlyArray<{ zone: ZoneNumber; name: string; color: string; loPct: number; hiPct: number }> = [
  { zone: 1, name: 'Recovery', color: '#3b82f6', loPct: 0.50, hiPct: 0.60 },
  { zone: 2, name: 'Aerobic Base', color: '#2ed47a', loPct: 0.60, hiPct: 0.70 },
  { zone: 3, name: 'Tempo', color: '#f59e0b', loPct: 0.70, hiPct: 0.80 },
  { zone: 4, name: 'Threshold', color: '#ff5a1f', loPct: 0.80, hiPct: 0.90 },
  { zone: 5, name: 'VO2 Max', color: '#ef4444', loPct: 0.90, hiPct: 1.00 },
];

export function clampRunnerAge(age: number): number {
  if (!Number.isFinite(age)) return DEFAULT_RUNNER_AGE;
  return Math.max(10, Math.min(100, Math.round(age)));
}

export function maxHrFromAge(age: number): number {
  return 220 - clampRunnerAge(age);
}

export function buildDefaultZones(age: number = DEFAULT_RUNNER_AGE, customMaxHr?: number): HrZoneConfig {
  const safeAge = clampRunnerAge(age);
  const rawMax = customMaxHr !== undefined && Number.isFinite(customMaxHr)
    ? Math.max(100, Math.min(240, Math.round(customMaxHr)))
    : maxHrFromAge(safeAge);

  const zones: HeartRateZone[] = ZONE_META.map((m, idx) => {
    const prevMax = idx === 0
      ? Math.round(rawMax * m.loPct)
      : Math.round(rawMax * ZONE_META[idx - 1].hiPct) + 1;
    const hi = idx === ZONE_META.length - 1 ? rawMax : Math.round(rawMax * m.hiPct);
    return {
      zone: m.zone,
      name: m.name,
      color: m.color,
      minBpm: prevMax,
      maxBpm: Math.max(prevMax, hi),
    };
  });

  return { age: safeAge, maxHr: rawMax, zones };
}

/** Build a 5-zone config from explicit lower-bound BPM floors (e.g. Garmin heartRateZones/v2). */
export function buildZonesFromFloors(
  floors: [number, number, number, number, number],
  maxHr: number,
  age: number = DEFAULT_RUNNER_AGE,
): HrZoneConfig | null {
  if (floors.some(f => !Number.isFinite(f) || f <= 30 || f > 240)) return null;
  const sorted = floors.every((f, i) => i === 0 || f > floors[i - 1]);
  if (!sorted) return null;
  const safeMax = Math.max(floors[4], Math.min(240, Math.round(maxHr)));
  const zones: HeartRateZone[] = ZONE_META.map((m, idx) => {
    const minBpm = Math.round(floors[idx]);
    const maxBpm = idx === 4 ? safeMax : Math.max(minBpm, Math.round(floors[idx + 1]) - 1);
    return {
      zone: m.zone,
      name: m.name,
      color: m.color,
      minBpm,
      maxBpm,
    };
  });
  return {
    age: clampRunnerAge(age),
    maxHr: safeMax,
    zones,
  };
}

export function classifyHrZone(bpm: number, zones: HeartRateZone[]): ZoneNumber {
  if (zones.length === 0) return 1;
  for (let i = 0; i < zones.length - 1; i++) {
    if (bpm <= zones[i].maxBpm) return zones[i].zone;
  }
  return zones[zones.length - 1].zone;
}

export function computeZoneBreakdown(
  hr: ArrayLike<number>,
  time: ArrayLike<number>,
  config: HrZoneConfig,
): ZoneBreakdown {
  const n = hr.length;
  const buckets = new Map<ZoneNumber, number>();
  for (const z of config.zones) buckets.set(z.zone, 0);

  const hasValidTime = time.length === n && n > 1 && Number.isFinite(time[0]) && Number.isFinite(time[n - 1]) && time[n - 1] > time[0];
  let totalSeconds = 0;
  let totalSamples = 0;

  for (let i = 0; i < n; i++) {
    const val = hr[i];
    if (!Number.isFinite(val) || val <= 0) continue;
    totalSamples++;

    let dt = 1;
    if (hasValidTime && i > 0) {
      const rawDt = (time[i] - time[i - 1]) / 1000;
      dt = Number.isFinite(rawDt) && rawDt > 0 ? Math.min(rawDt, 30) : 1;
    }

    const z = classifyHrZone(val, config.zones);
    buckets.set(z, (buckets.get(z) ?? 0) + dt);
    totalSeconds += dt;
  }

  const zones: ZoneBreakdownRow[] = config.zones.map(z => {
    const sec = buckets.get(z.zone) ?? 0;
    const pct = totalSeconds > 0 ? Math.round((sec / totalSeconds) * 100) : 0;
    return {
      ...z,
      seconds: Math.round(sec),
      percent: pct,
    };
  });

  return {
    totalSeconds: Math.round(totalSeconds),
    totalSamples,
    zones,
  };
}
