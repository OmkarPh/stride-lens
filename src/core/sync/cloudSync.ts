import type { StoredActivity } from '../activity/types';
import type { HrZoneConfig } from '../activity/zones';

const CLOUD_SYNC_KEY = 'stridelens:cloudSync';
export const DEFAULT_CLOUD_SYNC_URL = 'https://stride-lens.vercel.app/api/sync';

export interface CloudSyncConfig {
  userId?: string;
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
      userId: parsed.userId?.trim() || undefined,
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

function replaceApiSuffix(syncUrl: string, endpoint: 'mcp' | 'register'): string {
  const trimmed = (syncUrl || DEFAULT_CLOUD_SYNC_URL).trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/api/sync')) {
    return `${trimmed.slice(0, -'/api/sync'.length)}/api/${endpoint}`;
  }
  return `${trimmed}/api/${endpoint}`;
}

export function deriveMcpUrl(syncUrl: string): string {
  return replaceApiSuffix(syncUrl, 'mcp');
}

export function isCloudSyncConfigured(cfg = loadCloudSyncConfig()): boolean {
  return Boolean(cfg.syncUrl && cfg.syncKey);
}

export async function ensureCloudAccount(cfg = loadCloudSyncConfig()): Promise<CloudSyncConfig> {
  if (cfg.syncKey) return cfg;

  const registerUrl = replaceApiSuffix(cfg.syncUrl, 'register');
  const res = await fetch(registerUrl, { method: 'POST' });
  const data = (await res.json().catch(() => ({}))) as {
    userId?: string;
    syncToken?: string;
    mcpToken?: string;
    error?: string;
  };
  if (!res.ok || !data.syncToken) {
    throw new Error(data.error || `Failed to initialize cloud account (${res.status})`);
  }

  const next: CloudSyncConfig = {
    ...cfg,
    userId: data.userId,
    syncKey: data.syncToken,
    mcpToken: data.mcpToken || cfg.mcpToken,
  };
  saveCloudSyncConfig(next);
  return next;
}

export async function pushToCloud(
  activities: StoredActivity[],
  hrZoneConfig?: HrZoneConfig,
  initialCfg = loadCloudSyncConfig()
): Promise<CloudSyncPushResult> {
  const cfg = await ensureCloudAccount(initialCfg);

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
  initialCfg = loadCloudSyncConfig()
): Promise<CloudSyncPullResult> {
  const cfg = await ensureCloudAccount(initialCfg);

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
