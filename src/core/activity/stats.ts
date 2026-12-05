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

  // 'all': months (< 12) -> quarters Y26Q1 (<= 12) -> halves Y26H1 (<= 12) -> years
  if (runs.length === 0) return [];
  let minStart = Infinity;
  let maxStart = -Infinity;
  for (const r of runs) {
    if (r.startTime < minStart) minStart = r.startTime;
    if (r.startTime > maxStart) maxStart = r.startTime;
  }
  const first = new Date(minStart);
  const last = new Date(maxStart);
  const firstYear = first.getFullYear();
  const firstMonth = first.getMonth();
  const lastYear = last.getFullYear();
  const lastMonth = last.getMonth();

  const monthCount = (lastYear - firstYear) * 12 + (lastMonth - firstMonth) + 1;
  if (monthCount < 12) {
    const byMonth = new Map<string, number>();
    for (const r of runs) {
      const d = new Date(r.startTime);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      byMonth.set(key, (byMonth.get(key) ?? 0) + r.distanceMeters / 1000);
    }
    const bars: VolumeBar[] = [];
    let y = firstYear;
    let m = firstMonth;
    for (let i = 0; i < monthCount; i++) {
      const monthShort = new Date(y, m, 1).toLocaleDateString(undefined, { month: 'short' });
      const label = firstYear === lastYear ? monthShort : `${monthShort}'${String(y).slice(-2)}`;
      const km = byMonth.get(`${y}-${m}`) ?? 0;
      bars.push({ label, km: Math.round(km * 10) / 10 });
      m += 1;
      if (m === 12) {
        m = 0;
        y += 1;
      }
    }
    return bars;
  }

  const firstQ = Math.floor(firstMonth / 3);
  const lastQ = Math.floor(lastMonth / 3);
  const quarterCount = (lastYear - firstYear) * 4 + (lastQ - firstQ) + 1;
  if (quarterCount <= 12) {
    const byQ = new Map<string, number>();
    for (const r of runs) {
      const d = new Date(r.startTime);
      const q = Math.floor(d.getMonth() / 3);
      const key = `${d.getFullYear()}-${q}`;
      byQ.set(key, (byQ.get(key) ?? 0) + r.distanceMeters / 1000);
    }
    const bars: VolumeBar[] = [];
    let y = firstYear;
    let q = firstQ;
    for (let i = 0; i < quarterCount; i++) {
      const label = `Y${String(y).slice(-2)}Q${q + 1}`;
      const km = byQ.get(`${y}-${q}`) ?? 0;
      bars.push({ label, km: Math.round(km * 10) / 10 });
      q += 1;
      if (q === 4) {
        q = 0;
        y += 1;
      }
    }
    return bars;
  }

  const firstH = Math.floor(firstMonth / 6);
  const lastH = Math.floor(lastMonth / 6);
  const halfCount = (lastYear - firstYear) * 2 + (lastH - firstH) + 1;
  if (halfCount <= 12) {
    const byH = new Map<string, number>();
    for (const r of runs) {
      const d = new Date(r.startTime);
      const h = Math.floor(d.getMonth() / 6);
      const key = `${d.getFullYear()}-${h}`;
      byH.set(key, (byH.get(key) ?? 0) + r.distanceMeters / 1000);
    }
    const bars: VolumeBar[] = [];
    let y = firstYear;
    let h = firstH;
    for (let i = 0; i < halfCount; i++) {
      const label = `Y${String(y).slice(-2)}H${h + 1}`;
      const km = byH.get(`${y}-${h}`) ?? 0;
      bars.push({ label, km: Math.round(km * 10) / 10 });
      h += 1;
      if (h === 2) {
        h = 0;
        y += 1;
      }
    }
    return bars;
  }

  const byYear = new Map<number, number>();
  for (const r of runs) {
    const y = new Date(r.startTime).getFullYear();
    byYear.set(y, (byYear.get(y) ?? 0) + r.distanceMeters / 1000);
  }
  const years: number[] = [];
  for (let y = Math.max(firstYear, lastYear - 11); y <= lastYear; y++) {
    years.push(y);
  }
  return years.map(y => ({ label: String(y), km: Math.round((byYear.get(y) ?? 0) * 10) / 10 }));
}

const PACE_COLORS = ['#FF3D7F', '#FF5A1F', '#2ED47A', '#22B8F0'] as const;

function buildDynamicPaceDistribution(
  periodRuns: StoredActivity[],
  units: 'metric' | 'imperial'
): PaceBucket[] {
  const factor = units === 'imperial' ? 1.609344 : 1;
  const unitSuffix = units === 'imperial' ? 'mi' : 'km';
  const entries: Array<{ pace: number; km: number }> = [];

  for (const r of periodRuns) {
    if (r.paceHist && Object.keys(r.paceHist).length > 0) {
      for (const [binStr, km] of Object.entries(r.paceHist)) {
        if (km > 0) {
          entries.push({ pace: (Number(binStr) + 7.5) * factor, km });
        }
      }
      continue;
    }
    if (r.paceBuckets) {
      const legacy: Array<[number, number]> = [
        [255, r.paceBuckets.fast],
        [285, r.paceBuckets.tempo],
        [315, r.paceBuckets.steady],
        [350, r.paceBuckets.easy],
      ];
      for (const [secKm, km] of legacy) {
        if (km > 0) entries.push({ pace: secKm * factor, km });
      }
      continue;
    }
    const p = r.avgPaceSecPerKm;
    const km = r.distanceMeters / 1000;
    if (Number.isFinite(p) && p > 0 && km > 0) {
      entries.push({ pace: p * factor, km });
    }
  }

  if (entries.length === 0) return [];
  entries.sort((a, b) => a.pace - b.pace);

  const totalKm = entries.reduce((s, e) => s + e.km, 0);
  if (totalKm <= 0) return [];

  let cum = 0;
  let p20 = entries[0].pace;
  let p80 = entries[entries.length - 1].pace;
  let got20 = false;
  for (const e of entries) {
    cum += e.km;
    if (!got20 && cum >= totalKm * 0.2) {
      p20 = e.pace;
      got20 = true;
    }
    if (cum >= totalKm * 0.8) {
      p80 = e.pace;
      break;
    }
  }

  const spread = Math.max(0, p80 - p20);
  const stepSec = spread <= 70 ? 30 : spread <= 150 ? 60 : 90;
  const minPace = entries[0].pace;
  const maxPace = entries[entries.length - 1].pace;

  let c1 = Math.ceil(p20 / 30) * 30;
  if (c1 <= minPace) c1 += 30;
  let c2 = c1 + stepSec;
  let c3 = c2 + stepSec;
  if (c3 >= maxPace && c1 - 30 > minPace) {
    c1 -= 30;
    c2 -= 30;
    c3 -= 30;
  }

  const rawBands = [
    { id: 'fast', label: `< ${formatPaceMinSec(c1)}/${unitSuffix}`, km: 0, color: PACE_COLORS[0] },
    { id: 'tempo', label: `${formatPaceMinSec(c1)}–${formatPaceMinSec(c2)}`, km: 0, color: PACE_COLORS[1] },
    { id: 'steady', label: `${formatPaceMinSec(c2)}–${formatPaceMinSec(c3)}`, km: 0, color: PACE_COLORS[2] },
    { id: 'easy', label: `> ${formatPaceMinSec(c3)}/${unitSuffix}`, km: 0, color: PACE_COLORS[3] },
  ];

  for (const e of entries) {
    if (e.pace < c1) rawBands[0].km += e.km;
    else if (e.pace < c2) rawBands[1].km += e.km;
    else if (e.pace < c3) rawBands[2].km += e.km;
    else rawBands[3].km += e.km;
  }

  // Trim empty 0-km outer bands so runners never see irrelevant fast/slow ranges
  let startIdx = 0;
  while (startIdx < rawBands.length - 1 && Math.round(rawBands[startIdx].km * 10) === 0) {
    startIdx++;
  }
  let endIdx = rawBands.length - 1;
  while (endIdx > startIdx && Math.round(rawBands[endIdx].km * 10) === 0) {
    endIdx--;
  }

  const visible = rawBands.slice(startIdx, endIdx + 1);
  const maxBucketKm = Math.max(...visible.map(b => b.km), 0);
  return visible.map(b => ({
    id: b.id,
    label: b.label,
    km: Math.round(b.km * 10) / 10,
    pct: maxBucketKm > 0 ? Math.round((b.km / maxBucketKm) * 100) : 0,
    color: b.color,
  }));
}

export function computeRunningStats(
  activities: StoredActivity[],
  tf: StatsTimeframe,
  nowMs = Date.now(),
  units: 'metric' | 'imperial' = 'metric'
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

  const paceDistribution = buildDynamicPaceDistribution(periodRuns, units);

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
 * Returns a map of `activityId -> ActivityPrBadge[]` for any run holding a top-3
 * all-time effort across 1K, 1 Mile, 5K, 10K, 21K, 42K, 50K, 50Mi, 100K, 100Mi, or Longest Run.
 */
export function computeActivityPrBadges(activities: StoredActivity[]): Map<string, ActivityPrBadge[]> {
  const { prCategories } = computeRunningStats(activities, 'all');
  const map = new Map<string, ActivityPrBadge[]>();

  for (const cat of prCategories) {
    const top3 = cat.entries.slice(0, 3);
    for (let i = 0; i < top3.length; i++) {
      const entry = top3[i];
      const rank = (i + 1) as 1 | 2 | 3;
      const list = map.get(entry.activity.id) ?? [];
      list.push({
        categoryId: cat.id,
        badge: cat.badge,
        title: cat.title,
        rank,
        valueLabel: entry.valueLabel,
      });
      map.set(entry.activity.id, list);
    }
  }

  for (const list of map.values()) {
    list.sort((a, b) => a.rank - b.rank);
  }
  return map;
}

/**
 * Picks the narrowest timeframe ('7d' -> '4w' -> 'ytd' -> 'all') that contains at least
 * one running activity, falling back to 'all' if earlier windows are empty.
 */
export function pickDefaultStatsTimeframe(
  activities: StoredActivity[],
  nowMs = Date.now()
): StatsTimeframe {
  const runs = activities.filter(
    a => isRunningActivity(a) && Number.isFinite(a.startTime) && a.distanceMeters > 0
  );
  if (runs.length === 0) return 'all';

  const thisWeekStart = startOfMondayWeekMs(nowMs);
  if (runs.some(r => r.startTime >= thisWeekStart && r.startTime <= nowMs)) return '7d';

  const fourWeeksStart = thisWeekStart - 3 * WEEK_MS;
  if (runs.some(r => r.startTime >= fourWeeksStart && r.startTime <= nowMs)) return '4w';

  const ytdStart = new Date(new Date(nowMs).getFullYear(), 0, 1).getTime();
  if (runs.some(r => r.startTime >= ytdStart && r.startTime <= nowMs)) return 'ytd';

  return 'all';
}
