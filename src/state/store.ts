import type { DemChoice } from '../core/dem/sources';
import { create } from 'zustand';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { z } from 'zod';
import type { Timeline, Track } from '../core/types';
import { DEFAULT_LAYOUT, Layout, aspectRatio } from '../core/overlays/schema';
import { parseGpx, toRawArrays } from '../core/gpx/parse';
import { sliceRawArrays } from '../core/activity/trim';
import type { RawArrays } from '../core/track/pipeline';
import { trackWorker } from '../workers/client';
import { autoExaggeration, type PlanSettings } from '../core/timeline/build';
import type { MapStyle } from '../core/map/createMap';
import { recordAction } from '../core/diagnostics/logger';

export const Settings = z.object({
  durationS: z.number().min(10).max(90).default(29),
  mode: z.enum(['distance', 'time']),
  cameraMode: z.enum(['cinematic', 'chase']).default('cinematic'),
  introStyle: z.enum(['area', 'globe']).default('globe'),
  pitch: z.number().min(35).max(75).default(50),
  distanceScale: z.number().min(0.5).max(2).default(1.1),
  distanceCinematic: z.number().min(0.5).max(2).default(1.1),
  distanceChase: z.number().min(0.5).max(2).default(1.1),
  pitchCinematic: z.number().min(35).max(75).default(50),
  pitchChase: z.number().min(35).max(75).default(62),
  exaggeration: z.union([z.literal('auto'), z.number().min(1).max(3)]),
  style: z.enum(['satellite', 'vector']).default('satellite'),
  plannedPaceSecPerKm: z.number().min(120).max(1200),
});
export type Settings = z.infer<typeof Settings>;

export const DEFAULT_SETTINGS: Settings = {
  durationS: 29, mode: 'distance', cameraMode: 'cinematic', introStyle: 'globe',
  pitch: 50, distanceScale: 1.1,
  distanceCinematic: 1.1, distanceChase: 1.1,
  pitchCinematic: 50, pitchChase: 62,
  exaggeration: 'auto', style: 'satellite', plannedPaceSecPerKm: 360,
};

export const effectiveDistance = (s: Settings): number =>
  s.cameraMode === 'chase' ? (s.distanceChase ?? s.distanceScale ?? 1.1) : (s.distanceCinematic ?? s.distanceScale ?? 1.1);

export const effectivePitch = (s: Settings): number =>
  s.cameraMode === 'chase' ? (s.pitchChase ?? s.pitch ?? 62) : (s.pitchCinematic ?? s.pitch ?? 50);

export interface LoadInfo { ms: number; demZoom: number; demTiles: number; points: number; dem: DemChoice }

export type ThemeChoice = 'system' | 'dark' | 'light';

export function applyTheme(t: ThemeChoice) {
  if (typeof document === 'undefined') return;
  const isDark = t === 'system'
    ? (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)').matches : true)
    : t === 'dark';
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  (window as unknown as { StrideLensNative?: { setTheme: (dark: boolean) => void } })
    .StrideLensNative?.setTheme(isDark);
}

interface State {
  status: 'empty' | 'loading' | 'ready' | 'error';
  message: string | null;
  fileName: string | null;
  track: Track | null;
  timeline: Timeline | null;
  loadInfo: LoadInfo | null;
  flyoverSourceArrays: RawArrays | null;
  flyoverTrimRange: [number, number] | null;
  settings: Settings;
  layout: Layout;
  theme: ThemeChoice;
  frame: number;
  playing: boolean;
  exporting: boolean;
  setSettings: (p: Partial<Settings>) => void;
  setLayout: (p: Partial<Layout>) => void;
  setTheme: (t: ThemeChoice) => void;
  setFrame: (f: number) => void;
  setPlaying: (p: boolean) => void;
  setExporting: (e: boolean) => void;
  loadGpx: (name: string, text: string, skipDem?: boolean) => Promise<void>;
  loadRawArrays: (name: string, arrays: RawArrays) => Promise<void>;
  trimFlyoverRange: (startIdx: number, endIdx: number) => Promise<void>;
  resetFlyoverTrim: () => Promise<void>;
  unloadTrack: () => void;
  replan: () => Promise<void>;
}

export const FPS = 30;

export const effectiveExaggeration = (s: Settings, t: Track | null) =>
  s.exaggeration === 'auto' ? (t ? autoExaggeration(t) : 1.3) : s.exaggeration;

let planSeq = 0;
let planTimer: ReturnType<typeof setTimeout> | null = null;

export const useStore = create<State>((set, get) => ({
  status: 'empty',
  message: null,
  fileName: null,
  track: null,
  timeline: null,
  loadInfo: null,
  flyoverSourceArrays: null,
  flyoverTrimRange: null,
  settings: DEFAULT_SETTINGS,
  layout: DEFAULT_LAYOUT,
  theme: 'system',
  frame: 0,
  playing: false,
  exporting: false,

  setSettings: p => {
    // planned pace is baked into synthetic timestamps during buildTrack, so it needs a reload (D5)
    const needsReload = p.plannedPaceSecPerKm !== undefined && p.plannedPaceSecPerKm !== get().settings.plannedPaceSecPerKm;
    set({ settings: { ...get().settings, ...p } });
    recordAction('settings:update', p as Record<string, unknown>);
    persist();
    if (needsReload && lastFile) get().loadGpx(lastFile.name, lastFile.text, lastFile.skipDem);
    else if (needsReload && lastRawArrays) get().loadRawArrays(lastRawArrays.name, lastRawArrays);
    else schedulePlan();
  },
  setLayout: p => {
    const prevAspect = get().layout.aspect;
    const patch = p.profile !== undefined && p.profileUserOverride === undefined
      ? { ...p, profileUserOverride: true }
      : p;
    set({ layout: { ...get().layout, ...patch } });
    recordAction('layout:update', patch as Record<string, unknown>);
    persist();
    if (p.aspect && p.aspect !== prevAspect) schedulePlan();
  },
  setTheme: t => {
    set({ theme: t });
    recordAction('theme:update', { theme: t });
    applyTheme(t);
    persist();
  },
  setFrame: f => set({ frame: f }),
  setPlaying: p => set({ playing: p }),
  setExporting: e => set({ exporting: e, playing: false }),

  loadGpx: async (name, text, skipDem) => {
    lastFile = { name, text, skipDem };
    lastRawArrays = null;
    recordAction('track:load_gpx', { skipDem: Boolean(skipDem) });
    set({ status: 'loading', message: 'Reading track…', fileName: name, playing: false });
    try {
      const raw = parseGpx(name, text);
      const arrays = toRawArrays(raw);
      set({ flyoverSourceArrays: arrays, flyoverTrimRange: null });
      await loadArraysIntoStore(name, arrays, raw.coords.length, set, get, skipDem);
    } catch (e) {
      set({ status: get().track ? 'ready' : 'error', message: (e as Error).message });
    }
  },

  loadRawArrays: async (name, arrays) => {
    lastFile = null;
    lastRawArrays = arrays;
    recordAction('track:load_activity', { points: arrays.lon.length });
    set({ status: 'loading', message: 'Loading activity…', fileName: name, playing: false, flyoverSourceArrays: arrays, flyoverTrimRange: null });
    try {
      await loadArraysIntoStore(name, arrays, arrays.lon.length, set, get);
    } catch (e) {
      set({ status: get().track ? 'ready' : 'error', message: (e as Error).message });
    }
  },

  trimFlyoverRange: async (startIdx, endIdx) => {
    const src = get().flyoverSourceArrays;
    if (!src) return;
    const isFull = startIdx <= 0 && endIdx >= src.lon.length - 1;
    const target = isFull ? src : sliceRawArrays(src, startIdx, endIdx);
    lastRawArrays = target;
    const skipDem = lastFile?.skipDem;
    set({
      status: 'loading',
      message: isFull ? 'Restoring full route…' : 'Applying temporary trim…',
      playing: false,
      flyoverTrimRange: isFull ? null : [startIdx, endIdx],
    });
    try {
      await loadArraysIntoStore(src.name, target, target.lon.length, set, get, skipDem);
    } catch (e) {
      set({ status: get().track ? 'ready' : 'error', message: (e as Error).message });
    }
  },

  resetFlyoverTrim: async () => {
    const src = get().flyoverSourceArrays;
    if (!src) return;
    await get().trimFlyoverRange(0, src.lon.length - 1);
  },

  unloadTrack: () => {
    lastFile = null;
    lastRawArrays = null;
    recordAction('track:unload');
    set({
      status: 'empty',
      message: null,
      fileName: null,
      track: null,
      timeline: null,
      loadInfo: null,
      flyoverSourceArrays: null,
      flyoverTrimRange: null,
      frame: 0,
      playing: false,
    });
  },

  replan: async () => {
    const { track, settings, layout } = get();
    if (!track) return;
    const seq = ++planSeq;
    const ps: PlanSettings = {
      durationS: settings.durationS, fps: FPS, mode: settings.mode, cameraMode: settings.cameraMode,
      introStyle: settings.introStyle,
      pitch: effectivePitch(settings), distanceScale: effectiveDistance(settings), aspect: aspectRatio(layout.aspect),
      exaggeration: effectiveExaggeration(settings, track),
    };
    const timeline = await trackWorker().plan(ps);
    if (seq !== planSeq) return;
    const prev = get().timeline;
    const frac = prev ? get().frame / Math.max(1, prev.frames.length - 1) : 0;
    set({ timeline, frame: Math.round(frac * (timeline.frames.length - 1)) });
  },
}));

let lastFile: { name: string; text: string; skipDem?: boolean } | null = null;
let lastRawArrays: RawArrays | null = null;

async function loadArraysIntoStore(
  name: string,
  arrays: RawArrays,
  pointCount: number,
  set: (partial: Partial<State>) => void,
  get: () => State,
  skipDem?: boolean,
) {
  set({ message: 'Fetching terrain and processing…' });
  const res = await trackWorker().load(arrays, get().settings.plannedPaceSecPerKm, skipDem);
  const n = res.track.ele.length;
  let eleMin = Infinity, eleMax = -Infinity;
  for (let i = 0; i < n; i++) {
    if (res.track.ele[i] < eleMin) eleMin = res.track.ele[i];
    if (res.track.ele[i] > eleMax) eleMax = res.track.ele[i];
  }
  const totalGain = res.track.gain[n - 1] ?? 0;
  const eleDiff = n > 0 ? Math.max(eleMax - eleMin, totalGain) : 0;
  const hasDecentClimb = eleDiff >= 60;
  const curLayout = get().layout;
  const nextLayout = curLayout.profileUserOverride !== undefined
    ? curLayout
    : { ...curLayout, profile: hasDecentClimb };

  set({
    track: res.track,
    loadInfo: { ms: res.ms, demZoom: res.demZoom, demTiles: res.demTiles, points: pointCount, dem: res.dem },
    frame: 0,
    layout: nextLayout,
    fileName: name,
  });
  await get().replan();
  set({ status: 'ready', message: null });
}

/** Debounced, sequenced replanning; stale worker results are dropped (D17). */
function schedulePlan() {
  if (planTimer) clearTimeout(planTimer);
  planTimer = setTimeout(() => useStore.getState().replan(), 120);
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
function persist() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const { settings, layout, theme } = useStore.getState();
    idbSet('flyover:prefs', { settings, layout, theme }).catch(() => {});
  }, 300);
}

if (typeof window !== 'undefined') {
  (window as any).__store = useStore;
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (useStore.getState().theme === 'system') {
        applyTheme('system');
      }
    });
  }
  applyTheme('system');
}

/** Restore saved settings and layout; invalid or old shapes fall back to defaults (D17). */
export async function restorePrefs() {
  try {
    const saved = await idbGet('flyover:prefs');
    if (!saved) return;
    const s = Settings.safeParse(saved.settings);
    const l = Layout.safeParse(saved.layout);
    const theme: ThemeChoice = (saved.theme === 'light' || saved.theme === 'dark' || saved.theme === 'system')
      ? saved.theme
      : 'system';
    useStore.setState({
      ...(s.success ? { settings: s.data } : {}),
      ...(l.success ? { layout: l.data } : {}),
      theme,
    });
    applyTheme(theme);
  } catch { /* storage unavailable: defaults */ }
}

export type { MapStyle };
