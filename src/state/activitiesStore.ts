import { create } from 'zustand';
import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';
import type { RawArrays } from '../core/track/pipeline';
import { markDuplicates } from '../core/activity/dedup';
import type {
  ParsedActivityCandidate,
  ProviderConnection,
  ProviderId,
  StoredActivity,
} from '../core/activity/types';

const ACTIVITIES_KEY = 'stridelens:activities';
const PROVIDERS_KEY = 'stridelens:providers';
const STREAMS_PREFIX = 'stridelens:streams:';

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

  restoreActivities: () => Promise<void>;
  addActivities: (candidates: ParsedActivityCandidate[], opts?: { skipDuplicates?: boolean }) => Promise<{ added: StoredActivity[]; skipped: number }>;
  loadActivityStreams: (id: string) => Promise<RawArrays | null>;
  removeActivity: (id: string) => Promise<void>;
  clearAllActivities: () => Promise<void>;
  setActiveActivityId: (id: string | null) => void;
  setProvider: (id: ProviderId, patch: Partial<ProviderConnection>) => void;
  disconnectProvider: (id: ProviderId) => void;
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

  restoreActivities: async () => {
    try {
      const [savedActs, savedProviders] = await Promise.all([
        idbGet<StoredActivity[]>(ACTIVITIES_KEY),
        idbGet<Record<ProviderId, ProviderConnection>>(PROVIDERS_KEY),
      ]);
      set({
        hydrated: true,
        activities: Array.isArray(savedActs) ? sortNewestFirst(savedActs) : [],
        providers: savedProviders ? { ...DEFAULT_PROVIDERS, ...savedProviders } : DEFAULT_PROVIDERS,
      });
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
      if (rawArrays && rawArrays.lon.length >= 2) {
        await idbSet(`${STREAMS_PREFIX}${meta.id}`, serializeRawArrays(rawArrays)).catch(() => {});
      }
      storedToAdd.push({ ...meta, hasFullStreams: Boolean(rawArrays && rawArrays.lon.length >= 2) });
    }

    const next = sortNewestFirst([...storedToAdd, ...existing]);
    set({ activities: next });
    await idbSet(ACTIVITIES_KEY, next).catch(() => {});

    return {
      added: storedToAdd,
      skipped: checked.length - toAdd.length,
    };
  },

  loadActivityStreams: async (id) => {
    try {
      const raw = await idbGet<SerializedRawArrays>(`${STREAMS_PREFIX}${id}`);
      return raw ? deserializeRawArrays(raw) : null;
    } catch {
      return null;
    }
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
    ]);
  },

  clearAllActivities: async () => {
    const ids = get().activities.map(a => a.id);
    set({ activities: [], activeActivityId: null });
    await idbSet(ACTIVITIES_KEY, []).catch(() => {});
    await Promise.all(ids.map(id => idbDel(`${STREAMS_PREFIX}${id}`).catch(() => {})));
  },

  setActiveActivityId: (id) => set({ activeActivityId: id }),

  setProvider: (id, patch) => {
    const next = {
      ...get().providers,
      [id]: { ...get().providers[id], ...patch },
    };
    set({ providers: next });
    idbSet(PROVIDERS_KEY, next).catch(() => {});
  },

  disconnectProvider: (id) => {
    const next = {
      ...get().providers,
      [id]: { connected: false },
    };
    set({ providers: next });
    idbSet(PROVIDERS_KEY, next).catch(() => {});
  },
}));
