import type { AthleteProfile } from '../activity/athleteProfile';
import type { StoredActivity } from '../activity/types';
import type { HrZoneConfig } from '../activity/zones';

const CLOUD_SYNC_KEY = 'stridelens:cloudSync';
const AUTH_STORAGE_KEY = 'stridelens:auth';
export const DEFAULT_CLOUD_SYNC_URL = 'https://stridelens-api.stridelens.workers.dev/api/sync';

function normalizeSyncUrl(raw?: string): string {
  const trimmed = raw?.trim() || '';
  if (!trimmed || trimmed === '/api/sync' || /^https?:\/\/stride-lens\.vercel\.app(\/|$)/i.test(trimmed)) {
    return DEFAULT_CLOUD_SYNC_URL;
  }
  return trimmed;
}

function getSessionToken(): string | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { sessionToken?: string };
    return parsed.sessionToken?.trim() || null;
  } catch {
    return null;
  }
}

export interface CloudSyncConfig {
  userId?: string;
  syncUrl: string;
  syncKey: string;
  mcpToken?: string;
  lastSyncedAt?: number;
  lastSyncedCount?: number;
  syncedSignatures?: Record<string, string>;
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
  athleteProfile?: AthleteProfile | null;
  serverTime: number;
}

export function loadCloudSyncConfig(): CloudSyncConfig {
  try {
    const raw = localStorage.getItem(CLOUD_SYNC_KEY);
    if (!raw) return { syncUrl: DEFAULT_CLOUD_SYNC_URL, syncKey: '' };
    const parsed = JSON.parse(raw) as Partial<CloudSyncConfig>;
    return {
      userId: parsed.userId?.trim() || undefined,
      syncUrl: normalizeSyncUrl(parsed.syncUrl),
      syncKey: parsed.syncKey?.trim() || '',
      mcpToken: parsed.mcpToken?.trim() || '',
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : undefined,
      lastSyncedCount: typeof parsed.lastSyncedCount === 'number' ? parsed.lastSyncedCount : undefined,
      syncedSignatures: parsed.syncedSignatures && typeof parsed.syncedSignatures === 'object'
        ? parsed.syncedSignatures
        : undefined,
    };
  } catch {
    return { syncUrl: DEFAULT_CLOUD_SYNC_URL, syncKey: '' };
  }
}

export function saveCloudSyncConfig(config: CloudSyncConfig): void {
  try {
    const prev = loadCloudSyncConfig();
    const targetChanged = prev.syncUrl !== config.syncUrl || (prev.syncKey && prev.syncKey !== config.syncKey);
    const merged: CloudSyncConfig = {
      ...config,
      syncedSignatures: targetChanged
        ? undefined
        : (config.syncedSignatures ?? prev.syncedSignatures),
    };
    localStorage.setItem(CLOUD_SYNC_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
}

export function activitySyncSignature(a: StoredActivity): string {
  return `${a.name}|${a.sport}|${Math.round(a.distanceMeters)}|${Math.round(a.durationSec)}|${a.hasFullStreams ? 1 : 0}|${a.bestEfforts ? 1 : 0}|${a.splitsSummary ? 1 : 0}|${a.hrZones ? 1 : 0}|${a.traceSample ? 1 : 0}`;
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
  return Boolean(cfg.syncUrl && (getSessionToken() || cfg.syncKey));
}

function buildSyncAuthHeaders(
  sessionToken: string | null,
  cfg: CloudSyncConfig,
  json = false
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (json) headers['Content-Type'] = 'application/json';
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  else headers['x-stridelens-key'] = cfg.syncKey;
  return headers;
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
  initialCfg = loadCloudSyncConfig(),
  athleteProfile?: AthleteProfile | null
): Promise<CloudSyncPushResult> {
  const sessionToken = getSessionToken();
  const cfg = sessionToken ? initialCfg : await ensureCloudAccount(initialCfg);
  const prevSigs = cfg.syncedSignatures ?? {};
  const changed = activities.filter(a => prevSigs[a.id] !== activitySyncSignature(a));

  if (changed.length === 0 && !hrZoneConfig && !athleteProfile) {
    return {
      upserted: 0,
      modified: 0,
      total: cfg.lastSyncedCount ?? activities.length,
      serverTime: Date.now(),
    };
  }

  const res = await fetch(cfg.syncUrl, {
    method: 'POST',
    headers: buildSyncAuthHeaders(sessionToken, cfg, true),
    body: JSON.stringify({
      activities: changed,
      hrZoneConfig,
      ...(athleteProfile ? { athleteProfile } : {}),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<CloudSyncPushResult> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Cloud push failed (${res.status})`);
  }

  const nextSigs: Record<string, string> = { ...prevSigs };
  for (const a of changed) {
    nextSigs[a.id] = activitySyncSignature(a);
  }

  const result: CloudSyncPushResult = {
    upserted: data.upserted ?? changed.length,
    modified: data.modified ?? 0,
    total: data.total ?? activities.length,
    serverTime: data.serverTime ?? Date.now(),
  };

  saveCloudSyncConfig({
    ...cfg,
    lastSyncedAt: result.serverTime,
    lastSyncedCount: result.total,
    syncedSignatures: nextSigs,
  });

  return result;
}

export async function pullFromCloud(
  sinceMs = 0,
  initialCfg = loadCloudSyncConfig()
): Promise<CloudSyncPullResult> {
  const sessionToken = getSessionToken();
  const cfg = sessionToken ? initialCfg : await ensureCloudAccount(initialCfg);

  const url = sinceMs > 0 ? `${cfg.syncUrl}?since=${encodeURIComponent(String(sinceMs))}` : cfg.syncUrl;
  const res = await fetch(url, {
    method: 'GET',
    headers: buildSyncAuthHeaders(sessionToken, cfg),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<CloudSyncPullResult> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Cloud pull failed (${res.status})`);
  }

  return {
    activities: Array.isArray(data.activities) ? data.activities : [],
    hrZoneConfig: data.hrZoneConfig ?? null,
    athleteProfile: data.athleteProfile ?? null,
    serverTime: data.serverTime ?? Date.now(),
  };
}

/** Delete one/many activities or all activities for the active cloud account. */
export async function deleteFromCloud(
  opts: { ids?: string[]; all?: boolean },
  initialCfg = loadCloudSyncConfig()
): Promise<void> {
  if (!isCloudSyncConfigured(initialCfg)) return;
  const sessionToken = getSessionToken();
  const url = opts.all ? `${initialCfg.syncUrl}?all=true` : initialCfg.syncUrl;

  const res = await fetch(url, {
    method: 'DELETE',
    headers: buildSyncAuthHeaders(sessionToken, initialCfg, !opts.all),
    body: opts.all ? undefined : JSON.stringify({ ids: opts.ids ?? [] }),
  });

  const data = (await res.json().catch(() => ({}))) as { total?: number; serverTime?: number; error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Cloud delete failed (${res.status})`);
  }

  const nextSigs: Record<string, string> = opts.all ? {} : { ...(initialCfg.syncedSignatures ?? {}) };
  if (!opts.all && opts.ids) {
    for (const id of opts.ids) delete nextSigs[id];
  }

  saveCloudSyncConfig({
    ...initialCfg,
    lastSyncedAt: data.serverTime ?? Date.now(),
    lastSyncedCount: typeof data.total === 'number' ? data.total : opts.all ? 0 : initialCfg.lastSyncedCount,
    syncedSignatures: nextSigs,
  });
}
