import type { StoredActivity } from '../activity/types';
import type { HrZoneConfig } from '../activity/zones';

const CLOUD_SYNC_KEY = 'stridelens:cloudSync';
export const DEFAULT_CLOUD_SYNC_URL = 'https://stride-lens.vercel.app/api/sync';

export interface CloudSyncConfig {
  syncUrl: string;
  syncKey: string;
  mcpToken?: string;
  lastSyncedAt?: number;
  lastSyncedCount?: number;
}

export interface CloudSyncPushResult {
  upserted: number;
  modified: number;
  total: number;
  serverTime: number;
}

export interface CloudSyncPullResult {
  activities: StoredActivity[];
  hrZoneConfig: HrZoneConfig | null;
  serverTime: number;
}

export function loadCloudSyncConfig(): CloudSyncConfig {
  try {
    const raw = localStorage.getItem(CLOUD_SYNC_KEY);
    if (!raw) return { syncUrl: DEFAULT_CLOUD_SYNC_URL, syncKey: '' };
    const parsed = JSON.parse(raw) as Partial<CloudSyncConfig>;
    return {
      syncUrl: parsed.syncUrl?.trim() || DEFAULT_CLOUD_SYNC_URL,
      syncKey: parsed.syncKey?.trim() || '',
      mcpToken: parsed.mcpToken?.trim() || '',
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : undefined,
      lastSyncedCount: typeof parsed.lastSyncedCount === 'number' ? parsed.lastSyncedCount : undefined,
    };
  } catch {
    return { syncUrl: DEFAULT_CLOUD_SYNC_URL, syncKey: '' };
  }
}

export function saveCloudSyncConfig(config: CloudSyncConfig): void {
  try {
    localStorage.setItem(CLOUD_SYNC_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function deriveMcpUrl(syncUrl: string): string {
  const trimmed = (syncUrl || DEFAULT_CLOUD_SYNC_URL).trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/api/sync')) {
    return `${trimmed.slice(0, -'/api/sync'.length)}/api/mcp`;
  }
  return `${trimmed}/api/mcp`;
}

export function isCloudSyncConfigured(cfg = loadCloudSyncConfig()): boolean {
  return Boolean(cfg.syncUrl && cfg.syncKey);
}

export async function pushToCloud(
  activities: StoredActivity[],
  hrZoneConfig?: HrZoneConfig,
  cfg = loadCloudSyncConfig()
): Promise<CloudSyncPushResult> {
  if (!cfg.syncUrl || !cfg.syncKey) {
    throw new Error('Cloud sync URL or key is not configured');
  }

  const res = await fetch(cfg.syncUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-stridelens-key': cfg.syncKey,
    },
    body: JSON.stringify({ activities, hrZoneConfig }),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<CloudSyncPushResult> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Cloud push failed (${res.status})`);
  }

  const result: CloudSyncPushResult = {
    upserted: data.upserted ?? 0,
    modified: data.modified ?? 0,
    total: data.total ?? activities.length,
    serverTime: data.serverTime ?? Date.now(),
  };

  saveCloudSyncConfig({
    ...cfg,
    lastSyncedAt: result.serverTime,
    lastSyncedCount: result.total,
  });

  return result;
}

export async function pullFromCloud(
  sinceMs = 0,
  cfg = loadCloudSyncConfig()
): Promise<CloudSyncPullResult> {
  if (!cfg.syncUrl || !cfg.syncKey) {
    throw new Error('Cloud sync URL or key is not configured');
  }

  const url = sinceMs > 0 ? `${cfg.syncUrl}?since=${encodeURIComponent(String(sinceMs))}` : cfg.syncUrl;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'x-stridelens-key': cfg.syncKey,
    },
  });

  const data = (await res.json().catch(() => ({}))) as Partial<CloudSyncPullResult> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Cloud pull failed (${res.status})`);
  }

  return {
    activities: Array.isArray(data.activities) ? data.activities : [],
    hrZoneConfig: data.hrZoneConfig ?? null,
    serverTime: data.serverTime ?? Date.now(),
  };
}
