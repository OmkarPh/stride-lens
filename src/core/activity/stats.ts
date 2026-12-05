import type { StoredActivity } from './types';

export type StatsTimeframe = '7d' | '4w' | 'ytd' | 'all';

export interface VolumeBar {
  label: string;
  km: number;
}

export interface PaceBucket {
  id: string;
  label: string;
  km: number;
  pct: number;
  color: string;
}

export interface PrEntry {
  activity: StoredActivity;
  valueLabel: string;
  subLabel: string;
  sortScore: number;
}

export type PrCategoryId = '1k' | '1mi' | '5k' | '10k' | '21k' | '42k' | '50k' | '50mi' | '100k' | '100mi' | 'longest';

export interface PrCategory {
  id: PrCategoryId;
  badge: string;
  title: string;
  entries: PrEntry[];
}

export interface ActivityPrBadge {
  categoryId: PrCategoryId;
  badge: string;
  title: string;
  rank: 1 | 2 | 3;
  valueLabel: string;
}

export interface RunningStatsSummary {
  timeframe: StatsTimeframe;
  periodLabel: string;
  totalDistanceMeters: number;
  runCount: number;
  totalDurationSec: number;
  totalElevationGainMeters: number;
  avgPaceSecPerKm: number;
  avgHeartRate: number | null;
  prevDeltaPct: number | null;
  bars: VolumeBar[];
  paceDistribution: PaceBucket[];
  /** Main card PRs (max 5; omits 1k & 1mi when >= 21k is present) */
  summaryPrCategories: PrCategory[];
  /** All qualifying PR categories with full sorted entries for the "More" view */
  prCategories: PrCategory[];
  streak: {
    currentWeeks: number;
    bestWeeks: number;
  };
}

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

export function isRunningActivity(activity: StoredActivity): boolean {
  return activity.sport === 'run' || activity.sport === 'trail_run';
}

export function formatDurationClock(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function formatPaceMinSec(secPerKm: number): string {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) return '—';
  const total = Math.round(secPerKm);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function startOfMondayWeekMs(epochMs: number): number {
  const d = new Date(epochMs);
  const day = d.getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const diffToMon = (day + 6) % 7;
  d.setHours(0, 0, 0, 0);
  return d.getTime() - diffToMon * DAY_MS;
}

function formatShortDate(epochMs: number): string {
  return new Date(epochMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function buildDistancePrCategory(
  runs: StoredActivity[],
  id: Exclude<PrCategoryId, 'longest'>,
  badge: string,
  title: string,
  targetMeters: number
): PrCategory | null {
  const entries: PrEntry[] = [];
  for (const a of runs) {
    if (a.distanceMeters < targetMeters || a.durationSec <= 0) continue;

    let effortSec: number | undefined;
    if (a.bestEfforts) {
      effortSec = a.bestEfforts[id];
    } else if (a.avgPaceSecPerKm > 0) {
      effortSec = a.avgPaceSecPerKm * (targetMeters / 1000);
    }

    if (!effortSec || !Number.isFinite(effortSec) || effortSec <= 0) continue;
    const effortPaceSecPerKm = effortSec / (targetMeters / 1000);
    entries.push({
      activity: a,
      valueLabel: formatDurationClock(effortSec),
      subLabel: `${formatShortDate(a.startTime)} · ${formatPaceMinSec(effortPaceSecPerKm)}/km`,
      sortScore: effortSec,
    });
  }

  entries.sort((a, b) => a.sortScore - b.sortScore);
  if (entries.length === 0) return null;
  return { id, badge, title, entries };
}

function computeWeeklyStreak(runs: StoredActivity[], nowMs: number): { currentWeeks: number; bestWeeks: number } {
  if (runs.length === 0) return { currentWeeks: 0, bestWeeks: 0 };
  const weekStarts = Array.from(new Set(runs.map(r => startOfMondayWeekMs(r.startTime)))).sort((a, b) => a - b);

  let bestWeeks = 0;
  let runLen = 0;
  for (let i = 0; i < weekStarts.length; i++) {
    if (i === 0 || weekStarts[i] - weekStarts[i - 1] === WEEK_MS) {
      runLen += 1;
    } else {
      runLen = 1;
    }
    if (runLen > bestWeeks) bestWeeks = runLen;
  }

  const thisWeek = startOfMondayWeekMs(nowMs);
  const lastWeek = thisWeek - WEEK_MS;
  const weekSet = new Set(weekStarts);
  let anchor = weekSet.has(thisWeek) ? thisWeek : weekSet.has(lastWeek) ? lastWeek : -1;
  let currentWeeks = 0;
  while (anchor > 0 && weekSet.has(anchor)) {
    currentWeeks += 1;
    anchor -= WEEK_MS;
  }

  return { currentWeeks, bestWeeks };
}

function buildBars(runs: StoredActivity[], tf: StatsTimeframe, nowMs: number): VolumeBar[] {
  if (tf === '7d') {
    const mon = startOfMondayWeekMs(nowMs);
    const labels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    const totals = new Array<number>(7).fill(0);
    for (const r of runs) {
      const idx = Math.floor((r.startTime - mon) / DAY_MS);
      if (idx >= 0 && idx < 7) totals[idx] += r.distanceMeters / 1000;
    }
    return labels.map((label, i) => ({ label, km: Math.round(totals[i] * 10) / 10 }));
  }

  if (tf === '4w') {
    const thisMon = startOfMondayWeekMs(nowMs);
    const bars: VolumeBar[] = [];
    for (let w = 3; w >= 0; w--) {
      const start = thisMon - w * WEEK_MS;
      const end = start + WEEK_MS;
      const km = runs
        .filter(r => r.startTime >= start && r.startTime < end)
        .reduce((s, r) => s + r.distanceMeters / 1000, 0);
      bars.push({ label: `W${4 - w}`, km: Math.round(km * 10) / 10 });
    }
    return bars;
  }

  if (tf === 'ytd') {
    const now = new Date(nowMs);
    const year = now.getFullYear();
    const curMonth = now.getMonth();
    const startMonth = Math.max(0, curMonth - 6);
    const bars: VolumeBar[] = [];
    for (let m = startMonth; m <= curMonth; m++) {
      const lbl = new Date(year, m, 1).toLocaleDateString(undefined, { month: 'short' });
      const km = runs
        .filter(r => {
          const d = new Date(r.startTime);
          return d.getFullYear() === year && d.getMonth() === m;
        })
        .reduce((s, r) => s + r.distanceMeters / 1000, 0);
      bars.push({ label: lbl, km: Math.round(km * 10) / 10 });
    }
    return bars;
  }

  // 'all': group by year (up to last 6 years) or quarters if only 1 year
  const byYear = new Map<number, number>();
  for (const r of runs) {
    const y = new Date(r.startTime).getFullYear();
    byYear.set(y, (byYear.get(y) ?? 0) + r.distanceMeters / 1000);
  }
  const years = Array.from(byYear.keys()).sort((a, b) => a - b).slice(-6);
  if (years.length <= 1) {
    const y = years[0] ?? new Date(nowMs).getFullYear();
    return [1, 2, 3, 4].map(q => {
      const km = runs
        .filter(r => {
          const d = new Date(r.startTime);
          return d.getFullYear() === y && Math.floor(d.getMonth() / 3) + 1 === q;
        })
        .reduce((s, r) => s + r.distanceMeters / 1000, 0);
      return { label: `Q${q}`, km: Math.round(km * 10) / 10 };
    });
  }
  return years.map(y => ({ label: String(y), km: Math.round((byYear.get(y) ?? 0) * 10) / 10 }));
}

export function computeRunningStats(
  activities: StoredActivity[],
  tf: StatsTimeframe,
  nowMs = Date.now()
): RunningStatsSummary {
  const allRuns = activities.filter(
    a => isRunningActivity(a) && Number.isFinite(a.startTime) && a.distanceMeters > 0
  );

  let windowStart = 0;
  let prevStart = 0;
  let prevEnd = 0;
  let periodLabel = 'All-Time Distance';

  if (tf === '7d') {
    windowStart = startOfMondayWeekMs(nowMs);
    prevStart = windowStart - WEEK_MS;
    prevEnd = windowStart;
    periodLabel = 'Weekly Distance';
  } else if (tf === '4w') {
    windowStart = startOfMondayWeekMs(nowMs) - 3 * WEEK_MS;
    prevStart = windowStart - 4 * WEEK_MS;
    prevEnd = windowStart;
    periodLabel = '4-Week Distance';
  } else if (tf === 'ytd') {
    const y = new Date(nowMs).getFullYear();
    windowStart = new Date(y, 0, 1).getTime();
    prevStart = new Date(y - 1, 0, 1).getTime();
    prevEnd = new Date(y - 1, new Date(nowMs).getMonth(), new Date(nowMs).getDate() + 1).getTime();
    periodLabel = `${y} Distance`;
  }

  const periodRuns = tf === 'all' ? allRuns : allRuns.filter(r => r.startTime >= windowStart && r.startTime <= nowMs);
  const prevRuns = tf === 'all' ? [] : allRuns.filter(r => r.startTime >= prevStart && r.startTime < prevEnd);

  const totalDistanceMeters = periodRuns.reduce((s, r) => s + r.distanceMeters, 0);
  const prevDistanceMeters = prevRuns.reduce((s, r) => s + r.distanceMeters, 0);
  const prevDeltaPct =
    tf !== 'all' && prevDistanceMeters > 100
      ? Math.round(((totalDistanceMeters - prevDistanceMeters) / prevDistanceMeters) * 100)
      : null;

  const totalDurationSec = periodRuns.reduce((s, r) => s + Math.max(0, r.durationSec), 0);
  const totalElevationGainMeters = Math.round(
    periodRuns.reduce((s, r) => s + Math.max(0, r.elevationGainMeters || 0), 0)
  );
  const avgPaceSecPerKm =
    totalDistanceMeters > 10 && totalDurationSec > 0 ? totalDurationSec / (totalDistanceMeters / 1000) : 0;

  let hrWeighted = 0;
  let hrDur = 0;
  for (const r of periodRuns) {
    if (r.avgHeartRate && r.avgHeartRate > 0 && r.durationSec > 0) {
      hrWeighted += r.avgHeartRate * r.durationSec;
      hrDur += r.durationSec;
    }
  }
  const avgHeartRate = hrDur > 0 ? Math.round(hrWeighted / hrDur) : null;

  // Pace distribution buckets
  const buckets = [
    { id: 'fast', label: '< 4:30/km', km: 0, color: '#FF3D7F' },
    { id: 'tempo', label: '4:30–5:00', km: 0, color: '#FF5A1F' },
    { id: 'steady', label: '5:00–5:30', km: 0, color: '#2ED47A' },
    { id: 'easy', label: '> 5:30/km', km: 0, color: '#22B8F0' },
  ];
  for (const r of periodRuns) {
    const p = r.avgPaceSecPerKm;
    const km = r.distanceMeters / 1000;
    if (!Number.isFinite(p) || p <= 0) continue;
    if (p < 270) buckets[0].km += km;
    else if (p < 300) buckets[1].km += km;
    else if (p < 330) buckets[2].km += km;
    else buckets[3].km += km;
  }
  const maxBucketKm = Math.max(...buckets.map(b => b.km), 0);
  const paceDistribution: PaceBucket[] = buckets.map(b => ({
    id: b.id,
    label: b.label,
    km: Math.round(b.km * 10) / 10,
    pct: maxBucketKm > 0 ? Math.round((b.km / maxBucketKm) * 100) : 0,
    color: b.color,
  }));

  // All-time PR categories (full sorted entries for expandable "More" view)
  const prCategories: PrCategory[] = [];
  const distanceDefs: Array<{ id: Exclude<PrCategoryId, 'longest'>; badge: string; title: string; meters: number }> = [
    { id: '1k', badge: '1K', title: 'Fastest 1K', meters: 1000 },
    { id: '1mi', badge: '1Mi', title: 'Fastest 1 Mile', meters: 1609.34 },
    { id: '5k', badge: '5K', title: 'Fastest 5K', meters: 5000 },
    { id: '10k', badge: '10K', title: 'Fastest 10K', meters: 10000 },
    { id: '21k', badge: '21K', title: 'Half Marathon', meters: 21097.5 },
    { id: '42k', badge: '42K', title: 'Marathon', meters: 42195 },
    { id: '50k', badge: '50K', title: '50K Ultra', meters: 50000 },
    { id: '50mi', badge: '50Mi', title: '50 Mile Ultra', meters: 80467 },
    { id: '100k', badge: '100K', title: '100K Ultra', meters: 100000 },
    { id: '100mi', badge: '100Mi', title: '100 Mile Ultra', meters: 160934 },
  ];
  for (const def of distanceDefs) {
    const cat = buildDistancePrCategory(allRuns, def.id, def.badge, def.title, def.meters);
    if (cat) prCategories.push(cat);
  }

  let longestCat: PrCategory | null = null;
  if (allRuns.length > 0) {
    const longestEntries: PrEntry[] = [...allRuns]
      .sort((a, b) => b.distanceMeters - a.distanceMeters)
      .map(a => ({
        activity: a,
        valueLabel: `${(a.distanceMeters / 1000).toFixed(1)} km`,
        subLabel: `${formatShortDate(a.startTime)} · ${formatDurationClock(a.durationSec)}`,
        sortScore: a.distanceMeters,
      }));
    longestCat = {
      id: 'longest',
      badge: 'MAX',
      title: 'Longest Run',
      entries: longestEntries,
    };
    prCategories.push(longestCat);
  }

  const has21kOrMore = prCategories.some(
    c => c.id === '21k' || c.id === '42k' || c.id === '50k' || c.id === '50mi' || c.id === '100k' || c.id === '100mi'
  );
  const distCandidates = prCategories.filter(
    c => c.id !== 'longest' && (!has21kOrMore || (c.id !== '1k' && c.id !== '1mi'))
  );
  const summaryPrCategories: PrCategory[] = longestCat
    ? [...distCandidates.slice(-4), longestCat]
    : distCandidates.slice(0, 5);

  return {
    timeframe: tf,
    periodLabel,
    totalDistanceMeters,
    runCount: periodRuns.length,
    totalDurationSec,
    totalElevationGainMeters,
    avgPaceSecPerKm,
    avgHeartRate,
    prevDeltaPct,
    bars: buildBars(periodRuns, tf, nowMs),
    paceDistribution,
    summaryPrCategories,
    prCategories,
    streak: computeWeeklyStreak(allRuns, nowMs),
  };
}

/**
 * Returns a map of `activityId -> ActivityPrBadge[]` for any run holding an all-time #1 PR
 * across 1K, 1 Mile, 5K, 10K, 21K, 41K, or Longest Run.
 */
export function computeActivityPrBadges(activities: StoredActivity[]): Map<string, ActivityPrBadge[]> {
  const { prCategories } = computeRunningStats(activities, 'all');
  const map = new Map<string, ActivityPrBadge[]>();

  for (const cat of prCategories) {
    const best = cat.entries[0];
    if (!best) continue;
    const list = map.get(best.activity.id) ?? [];
    list.push({
      categoryId: cat.id,
      badge: cat.badge,
      title: cat.title,
      rank: 1,
      valueLabel: best.valueLabel,
    });
    map.set(best.activity.id, list);
  }

  return map;
}
