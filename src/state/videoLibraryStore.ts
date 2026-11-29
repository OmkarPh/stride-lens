import { create } from 'zustand';
import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';

export const MAX_CACHED_VIDEOS = 4;
const VIDEOS_META_KEY = 'stridelens:videos:meta';
const VIDEO_BLOB_PREFIX = 'stridelens:video:blob:';

export interface StoredVideoMeta {
  id: string;
  activityId: string | null;
  activityName: string;
  fileName: string;
  width: number;
  height: number;
  durationSec: number;
  bytes: number;
  createdAt: number;
  bookmarked: boolean;
}

export interface SaveVideoInput {
  activityId: string | null;
  activityName: string;
  fileName: string;
  width: number;
  height: number;
  durationSec: number;
  blob: Blob;
}

export function applyCacheLimit(
  list: StoredVideoMeta[],
  maxCached: number = MAX_CACHED_VIDEOS,
): { kept: StoredVideoMeta[]; evictedIds: string[] } {
  const sorted = [...list].sort((a, b) => b.createdAt - a.createdAt);
  const kept: StoredVideoMeta[] = [];
  const evictedIds: string[] = [];
  let cachedCount = 0;

  for (const item of sorted) {
    if (item.bookmarked) {
      kept.push(item);
    } else if (cachedCount < maxCached) {
      kept.push(item);
      cachedCount++;
    } else {
      evictedIds.push(item.id);
    }
  }
  return { kept, evictedIds };
}

interface VideoLibraryState {
  hydrated: boolean;
  videos: StoredVideoMeta[];

  restoreVideos: () => Promise<void>;
  saveGeneratedVideo: (input: SaveVideoInput) => Promise<StoredVideoMeta>;
  loadVideoBlob: (id: string) => Promise<Blob | null>;
  toggleBookmark: (id: string) => Promise<boolean>;
  deleteVideo: (id: string) => Promise<void>;
  clearCachedVideos: () => Promise<void>;
}

export const useVideoLibraryStore = create<VideoLibraryState>((set, get) => ({
  hydrated: false,
  videos: [],

  restoreVideos: async () => {
    try {
      const saved = await idbGet<StoredVideoMeta[]>(VIDEOS_META_KEY);
      const list = Array.isArray(saved)
        ? [...saved].sort((a, b) => b.createdAt - a.createdAt)
        : [];
      set({ hydrated: true, videos: list });
    } catch {
      set({ hydrated: true });
    }
  },

  saveGeneratedVideo: async (input) => {
    const id = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const meta: StoredVideoMeta = {
      id,
      activityId: input.activityId,
      activityName: input.activityName,
      fileName: input.fileName,
      width: input.width,
      height: input.height,
      durationSec: input.durationSec,
      bytes: input.blob.size,
      createdAt: Date.now(),
      bookmarked: false,
    };

    const buf = await input.blob.arrayBuffer();
    await idbSet(`${VIDEO_BLOB_PREFIX}${id}`, buf).catch(() => {});

    const { kept, evictedIds } = applyCacheLimit([meta, ...get().videos], MAX_CACHED_VIDEOS);
    set({ videos: kept });
    await idbSet(VIDEOS_META_KEY, kept).catch(() => {});
    if (evictedIds.length > 0) {
      await Promise.all(evictedIds.map(eid => idbDel(`${VIDEO_BLOB_PREFIX}${eid}`).catch(() => {})));
    }
    return meta;
  },

  loadVideoBlob: async (id) => {
    try {
      const data = await idbGet<ArrayBuffer | Blob>(`${VIDEO_BLOB_PREFIX}${id}`);
      if (!data) return null;
      if (data instanceof Blob) return data;
      return new Blob([data], { type: 'video/mp4' });
    } catch {
      return null;
    }
  },

  toggleBookmark: async (id) => {
    let nextBookmarked = false;
    const updated = get().videos.map(v => {
      if (v.id !== id) return v;
      nextBookmarked = !v.bookmarked;
      return { ...v, bookmarked: nextBookmarked };
    });
    const { kept, evictedIds } = applyCacheLimit(updated, MAX_CACHED_VIDEOS);
    set({ videos: kept });
    await idbSet(VIDEOS_META_KEY, kept).catch(() => {});
    if (evictedIds.length > 0) {
      await Promise.all(evictedIds.map(eid => idbDel(`${VIDEO_BLOB_PREFIX}${eid}`).catch(() => {})));
    }
    return nextBookmarked;
  },

  deleteVideo: async (id) => {
    const next = get().videos.filter(v => v.id !== id);
    set({ videos: next });
    await Promise.all([
      idbSet(VIDEOS_META_KEY, next).catch(() => {}),
      idbDel(`${VIDEO_BLOB_PREFIX}${id}`).catch(() => {}),
    ]);
  },

  clearCachedVideos: async () => {
    const toDelete = get().videos.filter(v => !v.bookmarked);
    const kept = get().videos.filter(v => v.bookmarked);
    set({ videos: kept });
    await idbSet(VIDEOS_META_KEY, kept).catch(() => {});
    await Promise.all(toDelete.map(v => idbDel(`${VIDEO_BLOB_PREFIX}${v.id}`).catch(() => {})));
  },
}));
