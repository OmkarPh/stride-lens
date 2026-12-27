import { create } from 'zustand';
import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';
import type { RawArrays } from '../core/track/pipeline';
import { markDuplicates } from '../core/activity/dedup';
import { buildTrimmedStoredActivity, sliceRawArrays } from '../core/activity/trim';
import { enrichActivityAnalytics } from '../core/activity/cloudSummary';
import {
  computeBestEffortsFromStreams,
  computePaceBucketsFromStreams,
  computePaceHistogramFromStreams,
  type BestEffortsMap,
  type PaceBucketsKm,
  type PaceHistogramKm,
} from '../core/activity/bestEfforts';
import { type StatsTimeframe } from '../core/activity/stats';
import {
  computeAgeFromProfile,
  mergeAthleteProfile,
  normalizeAthleteProfile,
  type AthleteProfile,
} from '../core/activity/athleteProfile';
import { buildDefaultZones, DEFAULT_RUNNER_AGE, type HrZoneConfig } from '../core/activity/zones';
import { prefetchActivitiesInBackground } from '../core/map/prefetchTiles';
import {
  clearStravaTokens,
  fetchStravaActivities,
  fetchStravaActivityStreams,
  fetchStravaAthleteProfile,
  loadStravaTokens,
} from '../core/sync/strava';
import { fetchSamsungSdkActivitiesBatched, fetchSamsungSdkProfile } from '../core/sync/samsungSdk';
import {
  clearGarminPersonalAuth,
  fetchGarminHeartRateZones,
  fetchGarminPersonalActivities,
  fetchGarminPersonalActivityStreams,
  fetchGarminPersonalProfile,
  GarminKeyExpiredError,
  getGarminKeyExpiryStatus,
  loadGarminPersonalConfig,
} from '../core/sync/garminPersonal';
import {
  deleteFromCloud,
  isCloudSyncConfigured,
  pullFromCloud,
  pushToCloud,
  type CloudSyncPushResult,
} from '../core/sync/cloudSync';
import type {
  ParsedActivityCandidate,
  ProviderConnection,
  ProviderId,
  StoredActivity,
} from '../core/activity/types';

const ACTIVITIES_KEY = 'stridelens:activities';
const PROVIDERS_KEY = 'stridelens:providers';
const HR_ZONES_KEY = 'stridelens:hrZones';
const ATHLETE_PROFILE_KEY = 'stridelens:athleteProfile';
const STREAMS_PREFIX = 'stridelens:streams:';
const STATS_TIMEFRAME_KEY = 'stridelens:statsTimeframe';

function loadSavedStatsTimeframe(): StatsTimeframe {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(STATS_TIMEFRAME_KEY) : null;
    if (v === '7d' || v === '4w' || v === 'ytd' || v === 'all') return v;
  } catch {
    // ignore storage errors
  }
  return 'all';
}

interface SerializedRawArrays {
  name: string;
  lon: number[];
  lat: number[];
  ele: number[];
  time: number[];
  hr: number[];
}

function serializeRawArrays(r: RawArrays): SerializedRawArrays {
  return {
    name: r.name,
    lon: Array.from(r.lon),
    lat: Array.from(r.lat),
    ele: Array.from(r.ele),
    time: Array.from(r.time),
    hr: Array.from(r.hr),
  };
}

function deserializeRawArrays(s: SerializedRawArrays): RawArrays {
  return {
    name: s.name,
    lon: new Float64Array(s.lon),
    lat: new Float64Array(s.lat),
    ele: new Float64Array(s.ele),
    time: new Float64Array(s.time),
    hr: new Float64Array(s.hr),
  };
}

let cloudPushInFlight: Promise<CloudSyncPushResult> | null = null;
let autoCloudPushTimer: number | null = null;

function scheduleAutoCloudPush(run: () => Promise<unknown>) {
  if (!isCloudSyncConfigured()) return;
  if (autoCloudPushTimer !== null) window.clearTimeout(autoCloudPushTimer);
  autoCloudPushTimer = window.setTimeout(() => {
    autoCloudPushTimer = null;
    if (isCloudSyncConfigured()) void run().catch(() => {});
  }, 1200);
}

const DEFAULT_PROVIDERS: Record<ProviderId, ProviderConnection> = {
  strava: { connected: false },
  samsung: { connected: false },
  garmin: { connected: false },
};

interface ActivitiesState {
  hydrated: boolean;
  activities: StoredActivity[];
  providers: Record<ProviderId, ProviderConnection>;
  activeActivityId: string | null;
  hrZoneConfig: HrZoneConfig;
  athleteProfile: AthleteProfile | null;
  statsTimeframe: StatsTimeframe;
  statsTimeframeExplicit: boolean;
  syncingStrava: boolean;
  syncingSamsungSdk: boolean;
  syncingGarmin: boolean;
  garminKeyAlert: 'none' | 'expiring_soon' | 'expired';
  garminDaysLeft?: number;
  samsungSyncAlert: 'none' | 'asleep' | 'outdated';

  restoreActivities: () => Promise<void>;
  addActivities: (candidates: ParsedActivityCandidate[], opts?: { skipDuplicates?: boolean }) => Promise<{ added: StoredActivity[]; skipped: number }>;
  loadActivityStreams: (id: string) => Promise<RawArrays | null>;
  syncStrava: (opts?: { full?: boolean }) => Promise<{ added: number; skipped: number }>;
  syncSamsungSdk: (opts?: { full?: boolean }) => Promise<{ added: number; skipped: number }>;
  syncGarmin: () => Promise<{ added: number; skipped: number }>;
  dismissGarminKeyAlert: () => void;
  dismissSamsungSyncAlert: () => void;
  renameActivity: (id: string, name: string) => Promise<void>;
  trimActivity: (id: string, startIdx: number, endIdx: number) => Promise<StoredActivity | null>;
  removeActivity: (id: string) => Promise<void>;
  clearAllActivities: () => Promise<void>;
  setActiveActivityId: (id: string | null) => void;
  setHrZoneConfig: (cfg: HrZoneConfig) => void;
  mergeProviderProfile: (incoming: Partial<AthleteProfile> | null | undefined) => void;
  saveAthleteProfile: (profile: AthleteProfile | null) => void;
  setStatsTimeframe: (tf: StatsTimeframe) => void;
  setProvider: (id: ProviderId, patch: Partial<ProviderConnection>) => void;
  disconnectProvider: (id: ProviderId) => void;
  syncToCloudNow: () => Promise<CloudSyncPushResult>;
  pullFromCloudNow: () => Promise<{ added: number }>;
}

let hydratingGarmin = false;

async function hydrateMissingGarminStreams(
  activities: StoredActivity[],
  loadStreams: (id: string) => Promise<RawArrays | null>,
) {
  if (hydratingGarmin) return;
  const pending = activities.filter(a => a.source === 'garmin' && !a.hasFullStreams && a.externalId);
  if (pending.length === 0) return;
  hydratingGarmin = true;
  try {
    for (const act of pending) {
      if (!useActivitiesStore.getState().providers.garmin.connected) break;
      try {
        await loadStreams(act.id);
      } catch (err) {
        if (err instanceof GarminKeyExpiredError) break;
      }
    }
  } finally {
    hydratingGarmin = false;
  }
}

function sortNewestFirst(list: StoredActivity[]): StoredActivity[] {
  return [...list].sort((a, b) => {
    const ta = Number.isFinite(a.startTime) ? a.startTime : 0;
    const tb = Number.isFinite(b.startTime) ? b.startTime : 0;
    return tb - ta;
  });
}

export const useActivitiesStore = create<ActivitiesState>((set, get) => ({
  hydrated: false,
  activities: [],
  providers: DEFAULT_PROVIDERS,
  activeActivityId: null,
  hrZoneConfig: buildDefaultZones(DEFAULT_RUNNER_AGE),
  athleteProfile: null,
  statsTimeframe: loadSavedStatsTimeframe(),
  statsTimeframeExplicit: true,
  syncingStrava: false,
  syncingSamsungSdk: false,
  syncingGarmin: false,
  garminKeyAlert: 'none',
  garminDaysLeft: undefined,
  samsungSyncAlert: 'none',

  restoreActivities: async () => {
    try {
      const [savedActs, savedProviders, savedZones, savedProfile] = await Promise.all([
        idbGet<StoredActivity[]>(ACTIVITIES_KEY),
        idbGet<Record<ProviderId, ProviderConnection>>(PROVIDERS_KEY),
        idbGet<HrZoneConfig>(HR_ZONES_KEY),
        idbGet<AthleteProfile>(ATHLETE_PROFILE_KEY),
      ]);
      const restored = Array.isArray(savedActs) ? sortNewestFirst(savedActs) : [];
      const hrZoneConfig =
        savedZones && Array.isArray(savedZones.zones) && savedZones.zones.length === 5
          ? savedZones
          : buildDefaultZones(DEFAULT_RUNNER_AGE);
      const providers = savedProviders ? { ...DEFAULT_PROVIDERS, ...savedProviders } : DEFAULT_PROVIDERS;
      let garminKeyAlert: 'none' | 'expiring_soon' | 'expired' = 'none';
      let garminDaysLeft: number | undefined;
      if (providers.garmin.connected) {
        const cfg = await loadGarminPersonalConfig();
        const expStatus = getGarminKeyExpiryStatus(cfg);
        if (expStatus.state === 'expired') {
          garminKeyAlert = 'expired';
          garminDaysLeft = 0;
        } else if (expStatus.state === 'expiring_soon') {
          garminKeyAlert = 'expiring_soon';
          garminDaysLeft = expStatus.daysLeft;
        }
      }
      const athleteProfile = normalizeAthleteProfile(savedProfile);
      set({
        hydrated: true,
        activities: restored,
        providers,
        hrZoneConfig,
        athleteProfile,
        garminKeyAlert,
        garminDaysLeft,
      });
      prefetchActivitiesInBackground(restored);
      if (providers.garmin.connected) {
        void hydrateMissingGarminStreams(restored, get().loadActivityStreams);
      }
      // Lazily backfill / recalibrate Strava-style sliding-window Best Efforts, Pace Buckets & Pace Histogram
      const needsBackfill = restored.filter(
        a => a.hasFullStreams && (!a.bestEfforts || !a.bestEffortsCalibrated || !a.paceBuckets || !a.paceHist) && (a.sport === 'run' || a.sport === 'trail_run')
      );
      if (needsBackfill.length > 0) {
        void (async () => {
          const updates = new Map<string, { bestEfforts: BestEffortsMap; bestEffortsCalibrated: boolean; paceBuckets: PaceBucketsKm; paceHist: PaceHistogramKm }>();
          for (const act of needsBackfill) {
            try {
              const raw = await idbGet<SerializedRawArrays>(`${STREAMS_PREFIX}${act.id}`);
              if (raw) {
                const decoded = deserializeRawArrays(raw);
                updates.set(act.id, {
                  bestEfforts: !act.bestEffortsCalibrated || !act.bestEfforts
                    ? computeBestEffortsFromStreams(decoded, act.distanceMeters)
                    : act.bestEfforts,
                  bestEffortsCalibrated: true,
                  paceBuckets: act.paceBuckets ?? computePaceBucketsFromStreams(decoded),
                  paceHist: act.paceHist ?? computePaceHistogramFromStreams(decoded),
                });
              }
            } catch {
              // ignore individual read errors
            }
          }
          if (updates.size === 0) return;
          const updated = get().activities.map(a =>
            updates.has(a.id) ? { ...a, ...updates.get(a.id) } : a
          );
          set({ activities: updated });
          await idbSet(ACTIVITIES_KEY, updated).catch(() => {});
        })();
      }
    } catch {
      set({ hydrated: true });
    }
  },

  addActivities: async (candidates, opts) => {
    const existing = get().activities;
    const checked = markDuplicates(candidates, existing);
    const skipDuplicates = opts?.skipDuplicates ?? true;

    const toAdd = skipDuplicates
      ? checked.filter(c => !c.isDuplicate)
      : checked;

    const storedToAdd: StoredActivity[] = [];
    for (const item of toAdd) {
      const { rawArrays, isDuplicate: _d, duplicateOf: _do, ...meta } = item;
      const hasStreams = Boolean(rawArrays && rawArrays.lon.length >= 2);
      let bestEfforts: BestEffortsMap | undefined = meta.bestEfforts;
      let paceBuckets: PaceBucketsKm | undefined = meta.paceBuckets;
      let paceHist: PaceHistogramKm | undefined = meta.paceHist;
      if (rawArrays && hasStreams) {
        await idbSet(`${STREAMS_PREFIX}${meta.id}`, serializeRawArrays(rawArrays)).catch(() => {});
        if (meta.sport === 'run' || meta.sport === 'trail_run') {
          if (!bestEfforts) bestEfforts = computeBestEffortsFromStreams(rawArrays, meta.distanceMeters);
          if (!paceBuckets) paceBuckets = computePaceBucketsFromStreams(rawArrays);
          if (!paceHist) paceHist = computePaceHistogramFromStreams(rawArrays);
        }
      }
      storedToAdd.push({
        ...meta,
        hasFullStreams: hasStreams,
        bestEfforts,
        ...(bestEfforts ? { bestEffortsCalibrated: true } : {}),
        paceBuckets,
        paceHist,
      });
    }

    const next = sortNewestFirst([...storedToAdd, ...existing]);
    set({ activities: next });
    await idbSet(ACTIVITIES_KEY, next).catch(() => {});
    if (storedToAdd.length > 0) {
      prefetchActivitiesInBackground(storedToAdd);
      scheduleAutoCloudPush(() => get().syncToCloudNow());
    }

    return {
      added: storedToAdd,
      skipped: checked.length - toAdd.length,
    };
  },

  loadActivityStreams: async (id) => {
    try {
      const raw = await idbGet<SerializedRawArrays>(`${STREAMS_PREFIX}${id}`);
      if (raw) return deserializeRawArrays(raw);
    } catch {
      // fall through to remote fetch if applicable
    }
    const act = get().activities.find(a => a.id === id);
    if (act && act.source === 'strava' && act.externalId) {
      const fetched = await fetchStravaActivityStreams(act.externalId, act.name, act.startTime);
      await idbSet(`${STREAMS_PREFIX}${id}`, serializeRawArrays(fetched)).catch(() => {});
      const bestEfforts = (act.sport === 'run' || act.sport === 'trail_run')
        ? computeBestEffortsFromStreams(fetched, act.distanceMeters)
        : act.bestEfforts;
      const next = get().activities.map(a => (a.id === id ? { ...a, hasFullStreams: true, bestEfforts, bestEffortsCalibrated: Boolean(bestEfforts) } : a));
      set({ activities: next });
      await idbSet(ACTIVITIES_KEY, next).catch(() => {});
      return fetched;
    }
      if (act && act.source === 'garmin' && act.externalId) {
      try {
        const { rawArrays, thumbnailPoints } = await fetchGarminPersonalActivityStreams(act.externalId, act.name);
        await idbSet(`${STREAMS_PREFIX}${id}`, serializeRawArrays(rawArrays)).catch(() => {});
        const bestEfforts = (act.sport === 'run' || act.sport === 'trail_run')
          ? computeBestEffortsFromStreams(rawArrays, act.distanceMeters)
          : act.bestEfforts;
        const updatedAct = { ...act, hasFullStreams: true, thumbnailPoints, bestEfforts, bestEffortsCalibrated: Boolean(bestEfforts) };
        const next = get().activities.map(a => (a.id === id ? updatedAct : a));
        set({ activities: next });
        await idbSet(ACTIVITIES_KEY, next).catch(() => {});
        prefetchActivitiesInBackground([updatedAct]);
        return rawArrays;
      } catch (err) {
        if (err instanceof GarminKeyExpiredError) {
          set({ garminKeyAlert: 'expired', garminDaysLeft: 0 });
        }
        throw err;
      }
    }
    return null;
  },

  syncStrava: async (opts) => {
    if (get().syncingStrava) return { added: 0, skipped: 0 };
    set({ syncingStrava: true });
    try {
      const prevSync = get().providers.strava.lastSyncAt;
      const hasStravaActs = get().activities.some(a => a.source === 'strava');
      const afterEpochSec = !opts?.full && hasStravaActs && prevSync
        ? Math.max(0, Math.floor(prevSync / 1000) - 3600)
        : undefined;
      const candidates = await fetchStravaActivities({ afterEpochSec });
      const { added, skipped } = await get().addActivities(candidates, { skipDuplicates: true });
      const prof = await fetchStravaAthleteProfile().catch(() => null);
      if (prof) get().mergeProviderProfile(prof);
      const tokens = await loadStravaTokens();
      const stravaCount = get().activities.filter(a => a.source === 'strava').length;
      get().setProvider('strava', {
        connected: true,
        accountName: tokens?.athleteName || get().providers.strava.accountName,
        lastSyncAt: Date.now(),
        activityCount: stravaCount,
      });
      return { added: added.length, skipped };
    } finally {
      set({ syncingStrava: false });
    }
  },

  syncSamsungSdk: async (opts) => {
    if (get().syncingSamsungSdk) return { added: 0, skipped: 0 };
    set({ syncingSamsungSdk: true });
    try {
      const prevSync = get().providers.samsung.lastSyncAt;
      const hasSamsungSdkActs = get().activities.some(a => a.id.startsWith('shealth-'));
      const sinceEpochMs = !opts?.full && hasSamsungSdkActs && prevSync
        ? Math.max(0, prevSync - 3600_000)
        : undefined;
      let totalAdded = 0;
      let totalSkipped = 0;
      await fetchSamsungSdkActivitiesBatched({
        sinceEpochMs,
        pageSize: 20,
        onBatch: async (batch) => {
          const { added, skipped } = await get().addActivities(batch.candidates, { skipDuplicates: true });
          totalAdded += added.length;
          totalSkipped += skipped;
        },
      });
      const prof = await fetchSamsungSdkProfile().catch(() => null);
      if (prof) get().mergeProviderProfile(prof);
      const samsungCount = get().activities.filter(a => a.source === 'samsung').length;
      get().setProvider('samsung', {
        connected: true,
        accountName: 'Samsung Health',
        lastSyncAt: Date.now(),
        activityCount: samsungCount,
      });
      set({ samsungSyncAlert: 'none' });
      return { added: totalAdded, skipped: totalSkipped };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('asleep in the background')) {
        set({ samsungSyncAlert: 'asleep' });
      } else if (msg.includes('needs an update')) {
        set({ samsungSyncAlert: 'outdated' });
      }
      throw err;
    } finally {
      set({ syncingSamsungSdk: false });
    }
  },

  syncGarmin: async () => {
    if (get().syncingGarmin) return { added: 0, skipped: 0 };
    set({ syncingGarmin: true });
    try {
      const candidates = await fetchGarminPersonalActivities(50);
      const { added, skipped } = await get().addActivities(candidates, { skipDuplicates: true });
      const [prof, hrZones] = await Promise.all([
        fetchGarminPersonalProfile().catch(() => null),
        fetchGarminHeartRateZones(get().hrZoneConfig.age).catch(() => null),
      ]);
      if (prof) get().mergeProviderProfile(prof);
      if (hrZones) get().setHrZoneConfig(hrZones);
      const garminCount = get().activities.filter(a => a.source === 'garmin').length;
      const cfg = await loadGarminPersonalConfig();
      const expStatus = getGarminKeyExpiryStatus(cfg);
      get().setProvider('garmin', {
        connected: true,
        accountName: 'Garmin Personal API',
        lastSyncAt: Date.now(),
        activityCount: garminCount,
      });
      set({
        garminKeyAlert: expStatus.state === 'ok' ? 'none' : expStatus.state,
        garminDaysLeft: expStatus.daysLeft,
      });
      void hydrateMissingGarminStreams(get().activities, get().loadActivityStreams);
      return { added: added.length, skipped };
    } catch (err) {
      if (err instanceof GarminKeyExpiredError) {
        set({ garminKeyAlert: 'expired', garminDaysLeft: 0 });
      }
      throw err;
    } finally {
      set({ syncingGarmin: false });
    }
  },

  dismissGarminKeyAlert: () => set({ garminKeyAlert: 'none' }),
  dismissSamsungSyncAlert: () => set({ samsungSyncAlert: 'none' }),

  renameActivity: async (id, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const next = get().activities.map(a => (a.id === id ? { ...a, name: trimmed } : a));
    set({ activities: next });
    await idbSet(ACTIVITIES_KEY, next).catch(() => {});
    try {
      const raw = await idbGet<SerializedRawArrays>(`${STREAMS_PREFIX}${id}`);
      if (raw) await idbSet(`${STREAMS_PREFIX}${id}`, { ...raw, name: trimmed }).catch(() => {});
    } catch {
      // ignore stream rename error
    }
    if (isCloudSyncConfigured()) {
      const updated = next.find(a => a.id === id);
      if (updated) void pushToCloud([updated]).catch(() => {});
    }
  },

  trimActivity: async (id, startIdx, endIdx) => {
    const existing = get().activities.find(a => a.id === id);
    if (!existing) return null;
    const rawSer = await idbGet<SerializedRawArrays>(`${STREAMS_PREFIX}${id}`).catch(() => undefined);
    if (!rawSer) return null;
    const raw = deserializeRawArrays(rawSer);
    const trimmedRaw = sliceRawArrays(raw, startIdx, endIdx);
    const updated = enrichActivityAnalytics(
      buildTrimmedStoredActivity(existing, trimmedRaw),
      trimmedRaw,
      get().hrZoneConfig,
    );
    const next = get().activities.map(a => (a.id === id ? updated : a));
    set({ activities: next });
    await Promise.all([
      idbSet(ACTIVITIES_KEY, next).catch(() => {}),
      idbSet(`${STREAMS_PREFIX}${id}`, serializeRawArrays(trimmedRaw)).catch(() => {}),
    ]);
    if (isCloudSyncConfigured()) {
      void pushToCloud([updated]).catch(() => {});
    }
    return updated;
  },

  removeActivity: async (id) => {
    const next = get().activities.filter(a => a.id !== id);
    set({
      activities: next,
      activeActivityId: get().activeActivityId === id ? null : get().activeActivityId,
    });
    await Promise.all([
      idbSet(ACTIVITIES_KEY, next).catch(() => {}),
      idbDel(`${STREAMS_PREFIX}${id}`).catch(() => {}),
      isCloudSyncConfigured() ? deleteFromCloud({ ids: [id] }).catch(() => {}) : Promise.resolve(),
    ]);
  },

  clearAllActivities: async () => {
    const ids = get().activities.map(a => a.id);
    set({ activities: [], activeActivityId: null });
    await Promise.all([
      idbSet(ACTIVITIES_KEY, []).catch(() => {}),
      ...ids.map(id => idbDel(`${STREAMS_PREFIX}${id}`).catch(() => {})),
      isCloudSyncConfigured() ? deleteFromCloud({ all: true }).catch(() => {}) : Promise.resolve(),
    ]);
  },

  setActiveActivityId: (id) => set({ activeActivityId: id }),

  setHrZoneConfig: (cfg) => {
    set({ hrZoneConfig: cfg });
    idbSet(HR_ZONES_KEY, cfg).catch(() => {});
    if (isCloudSyncConfigured()) {
      void pushToCloud([], cfg).catch(() => {});
    }
  },

  mergeProviderProfile: (incoming) => {
    const merged = mergeAthleteProfile(get().athleteProfile, incoming);
    if (!merged) return;
    const syncedAge = computeAgeFromProfile(merged);
    const curZones = get().hrZoneConfig;
    const nextZones =
      syncedAge && curZones.age === DEFAULT_RUNNER_AGE && syncedAge !== DEFAULT_RUNNER_AGE
        ? buildDefaultZones(syncedAge)
        : undefined;
    set({
      athleteProfile: merged,
      ...(nextZones ? { hrZoneConfig: nextZones } : {}),
    });
    idbSet(ATHLETE_PROFILE_KEY, merged).catch(() => {});
    if (nextZones) idbSet(HR_ZONES_KEY, nextZones).catch(() => {});
    if (isCloudSyncConfigured()) {
      void pushToCloud([], nextZones, undefined, merged).catch(() => {});
    }
  },

  saveAthleteProfile: (profile) => {
    const normalized = normalizeAthleteProfile(profile);
    const next = normalized ? { ...normalized, updatedAt: Date.now() } : null;
    const syncedAge = computeAgeFromProfile(next);
    const curZones = get().hrZoneConfig;
    const nextZones =
      syncedAge && curZones.age === DEFAULT_RUNNER_AGE && syncedAge !== DEFAULT_RUNNER_AGE
        ? buildDefaultZones(syncedAge)
        : undefined;
    set({
      athleteProfile: next,
      ...(nextZones ? { hrZoneConfig: nextZones } : {}),
    });
    if (next) idbSet(ATHLETE_PROFILE_KEY, next).catch(() => {});
    else idbDel(ATHLETE_PROFILE_KEY).catch(() => {});
    if (nextZones) idbSet(HR_ZONES_KEY, nextZones).catch(() => {});
    if (isCloudSyncConfigured()) {
      void pushToCloud([], nextZones, undefined, next).catch(() => {});
    }
  },

  syncToCloudNow: async () => {
    if (cloudPushInFlight) {
      await cloudPushInFlight.catch(() => {});
    }
    const run = (async () => {
      const { activities, hrZoneConfig, athleteProfile } = get();
      let changed = false;
      const enrichedList = await Promise.all(
        activities.map(async (a) => {
          if (!a.hasFullStreams || (a.splitsSummary && a.traceSample)) return a;
          const ser = await idbGet<SerializedRawArrays>(`${STREAMS_PREFIX}${a.id}`).catch(() => undefined);
          if (!ser) return a;
          changed = true;
          return enrichActivityAnalytics(a, deserializeRawArrays(ser), hrZoneConfig);
        })
      );
      if (changed) {
        set({ activities: enrichedList });
        await idbSet(ACTIVITIES_KEY, enrichedList).catch(() => {});
      }
      return pushToCloud(enrichedList, hrZoneConfig, undefined, athleteProfile);
    })();
    cloudPushInFlight = run;
    try {
      return await run;
    } finally {
      if (cloudPushInFlight === run) cloudPushInFlight = null;
    }
  },

  pullFromCloudNow: async () => {
    const res = await pullFromCloud(0);
    if (res.hrZoneConfig) {
      set({ hrZoneConfig: res.hrZoneConfig });
      idbSet(HR_ZONES_KEY, res.hrZoneConfig).catch(() => {});
    }
    if (res.athleteProfile) {
      const merged = mergeAthleteProfile(get().athleteProfile, res.athleteProfile);
      if (merged) {
        set({ athleteProfile: merged });
        idbSet(ATHLETE_PROFILE_KEY, merged).catch(() => {});
      }
    }
    if (res.activities.length === 0) return { added: 0 };

    const existing = get().activities;
    const existingIds = new Set(existing.map(a => a.id));
    const existingHashes = new Set(existing.map(a => a.dedupHash));
    const incoming = res.activities.filter(
      a => !existingIds.has(a.id) && !existingHashes.has(a.dedupHash)
    );
    if (incoming.length === 0) return { added: 0 };

    const next = [...incoming, ...existing].sort((a, b) => (b.startTime || 0) - (a.startTime || 0));
    set({ activities: next });
    await idbSet(ACTIVITIES_KEY, next).catch(() => {});
    return { added: incoming.length };
  },

  setStatsTimeframe: (tf) => {
    try {
      localStorage.setItem(STATS_TIMEFRAME_KEY, tf);
    } catch {
      // ignore storage errors
    }
    set({ statsTimeframe: tf, statsTimeframeExplicit: true });
  },

  setProvider: (id, patch) => {
    const next = {
      ...get().providers,
      [id]: { ...get().providers[id], ...patch },
    };
    set({ providers: next });
    idbSet(PROVIDERS_KEY, next).catch(() => {});
  },

  disconnectProvider: (id) => {
    if (id === 'strava') {
      void clearStravaTokens();
    } else if (id === 'garmin') {
      void clearGarminPersonalAuth();
      set({ garminKeyAlert: 'none', garminDaysLeft: undefined });
    }
    const next = {
      ...get().providers,
      [id]: { connected: false },
    };
    set({ providers: next });
    idbSet(PROVIDERS_KEY, next).catch(() => {});
  },
}));
