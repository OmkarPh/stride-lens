import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';
import JSZip from 'jszip';
import type { AthleteProfile } from '../activity/athleteProfile';
import { buildZonesFromFloors, DEFAULT_RUNNER_AGE, type HrZoneConfig } from '../activity/zones';
import { computeDedupHash } from '../activity/dedup';
import { parseFitBuffer } from '../activity/parsers/fitParser';
import type { ActivitySport, ParsedActivityCandidate } from '../activity/types';
import { recordAction } from '../diagnostics/logger';
import type { RawArrays } from '../track/pipeline';

const GARMIN_CFG_KEY = 'stridelens:garmin:personal_cfg';
const GARMIN_TOKEN_KEY = 'stridelens:garmin:personal_token';

export interface GarminPersonalConfig {
  apiKey: string;
  region?: 'global' | 'cn';
  keyExpiresAtMs?: number;
}

export class GarminKeyExpiredError extends Error {
  constructor(message = 'Your Garmin Personal API Key has expired or been revoked. Please update it.') {
    super(message);
    this.name = 'GarminKeyExpiredError';
  }
}

export function decodeJwtExpMs(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const json = atob(b64 + pad);
    const payload = JSON.parse(json) as { exp?: unknown };
    return typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function getGarminKeyExpiryStatus(
  cfg: GarminPersonalConfig | null,
  nowMs = Date.now(),
): { state: 'ok' | 'expiring_soon' | 'expired'; daysLeft?: number } {
  if (!cfg?.keyExpiresAtMs || !Number.isFinite(cfg.keyExpiresAtMs)) {
    return { state: 'ok' };
  }
  const diffMs = cfg.keyExpiresAtMs - nowMs;
  const daysLeft = Math.ceil(diffMs / 86_400_000);
  if (diffMs <= 0) return { state: 'expired', daysLeft: 0 };
  if (daysLeft <= 14) return { state: 'expiring_soon', daysLeft };
  return { state: 'ok', daysLeft };
}

interface GarminPersonalToken {
  accessToken: string;
  expiresAtMs: number;
}

export interface GarminPersonalActivitySummary {
  activityId: number;
  activityName?: string;
  startTimeGMT?: string;
  beginTimestamp?: number;
  distance?: number;
  duration?: number;
  movingDuration?: number;
  elevationGain?: number;
  averageHR?: number;
  startLatitude?: number;
  startLongitude?: number;
  activityType?: {
    typeKey?: string;
  };
}

function baseUrl(region?: 'global' | 'cn'): string {
  const proxy = (import.meta.env.VITE_GARMIN_PROXY_URL as string | undefined)?.trim().replace(/\/+$/, '');
  if (!Capacitor.isNativePlatform() && proxy) {
    return `${proxy}/garmin`;
  }
  return region === 'cn'
    ? 'https://personal.connectapi.garmin.cn'
    : 'https://personal.connectapi.garmin.com';
}

function appendRegionIfProxy(url: string, region?: 'global' | 'cn'): string {
  const proxy = (import.meta.env.VITE_GARMIN_PROXY_URL as string | undefined)?.trim();
  if (Capacitor.isNativePlatform() || !proxy || region !== 'cn') return url;
  return `${url}${url.includes('?') ? '&' : '?'}region=cn`;
}

export async function loadGarminPersonalConfig(): Promise<GarminPersonalConfig | null> {
  return (await idbGet<GarminPersonalConfig>(GARMIN_CFG_KEY).catch(() => null)) ?? null;
}

export async function saveGarminPersonalConfig(cfg: GarminPersonalConfig): Promise<void> {
  await idbSet(GARMIN_CFG_KEY, {
    apiKey: cfg.apiKey.trim(),
    region: cfg.region === 'cn' ? 'cn' : 'global',
    keyExpiresAtMs: cfg.keyExpiresAtMs,
  });
  await idbDel(GARMIN_TOKEN_KEY).catch(() => {});
}

export async function clearGarminPersonalAuth(): Promise<void> {
  await Promise.all([
    idbDel(GARMIN_CFG_KEY).catch(() => {}),
    idbDel(GARMIN_TOKEN_KEY).catch(() => {}),
  ]);
}

async function httpJson<T>(
  url: string,
  method: 'GET' | 'POST',
  headers: Record<string, string>,
): Promise<{ status: number; data: T }> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({ url, method, headers });
    let data = res.data as T;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data) as T;
      } catch {
        // leave as string
      }
    }
    return { status: res.status, data };
  }
  try {
    const res = await fetch(url, { method, headers });
    const text = await res.text();
    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {
      // leave as string
    }
    return { status: res.status, data: data as T };
  } catch {
    throw new Error('Browser blocked Garmin API request (CORS). Use the Android app, configure a Garmin CORS proxy, or upload .FIT files in Upload.');
  }
}

async function httpBinary(url: string, headers: Record<string, string>): Promise<{ status: number; buffer: ArrayBuffer }> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      url,
      method: 'GET',
      headers,
      responseType: 'arraybuffer',
    });
    if (res.status < 200 || res.status >= 300) {
      return { status: res.status, buffer: new ArrayBuffer(0) };
    }
    const b64 = String(res.data ?? '');
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { status: res.status, buffer: bytes.buffer };
  }
  try {
    const res = await fetch(url, { method: 'GET', headers });
    const buffer = res.ok ? await res.arrayBuffer() : new ArrayBuffer(0);
    return { status: res.status, buffer };
  } catch {
    throw new Error('Browser blocked Garmin FIT download (CORS). Use the Android app, configure a Garmin CORS proxy, or upload .FIT files in Upload.');
  }
}

export async function ensureGarminPersonalToken(): Promise<{ accessToken: string; base: string }> {
  const cfg = await loadGarminPersonalConfig();
  if (!cfg?.apiKey) throw new Error('Garmin Personal API Key is not configured.');
  const base = baseUrl(cfg.region);

  const cached = await idbGet<GarminPersonalToken>(GARMIN_TOKEN_KEY).catch(() => null);
  if (cached && cached.expiresAtMs > Date.now() + 5 * 60_000) {
    return { accessToken: cached.accessToken, base };
  }

  const { status, data } = await httpJson<Record<string, unknown> | string>(
    appendRegionIfProxy(`${base}/personalapitoken-service/personal-api/personal-api-key/token`, cfg.region),
    'POST',
    { Authorization: `ApiKey ${cfg.apiKey}` },
  );

  if (status === 401 || status === 403) {
    await idbDel(GARMIN_TOKEN_KEY).catch(() => {});
    throw new GarminKeyExpiredError();
  }
  if (status < 200 || status >= 300) {
    throw new Error(`Garmin token request failed (${status}). Check your Personal API Key.`);
  }

  let accessToken = '';
  let expiresInSec = 23 * 3600;
  if (typeof data === 'string') {
    accessToken = data.trim();
  } else if (data && typeof data === 'object') {
    accessToken = String(data.access_token ?? data.accessToken ?? data.token ?? '').trim();
    const exp = Number(data.expires_in ?? data.expiresIn);
    if (Number.isFinite(exp) && exp > 60) expiresInSec = exp;
  }

  if (!accessToken) {
    throw new Error('Garmin Personal API did not return an access token.');
  }

  const jwtExpMs = decodeJwtExpMs(accessToken);
  const expiresAtMs = jwtExpMs ?? Date.now() + expiresInSec * 1000;
  await idbSet(GARMIN_TOKEN_KEY, {
    accessToken,
    expiresAtMs,
  } satisfies GarminPersonalToken);

  return { accessToken, base };
}

export function mapGarminSport(typeKey?: string): ActivitySport {
  const k = (typeKey || '').toLowerCase();
  if (k.includes('trail')) return 'trail_run';
  if (k.includes('hik')) return 'hike';
  if (k.includes('walk')) return 'walk';
  if (k.includes('cycl') || k.includes('bik') || k.includes('ride')) return 'ride';
  return 'run';
}

export function garminPersonalActivityToCandidate(
  act: GarminPersonalActivitySummary,
): ParsedActivityCandidate | null {
  const hasStart = typeof act.startLatitude === 'number' && typeof act.startLongitude === 'number'
    && Number.isFinite(act.startLatitude) && Number.isFinite(act.startLongitude);
  if (!hasStart) return null;

  const startTime = typeof act.beginTimestamp === 'number' && Number.isFinite(act.beginTimestamp)
    ? act.beginTimestamp
    : act.startTimeGMT
      ? Date.parse(act.startTimeGMT.endsWith('Z') ? act.startTimeGMT : `${act.startTimeGMT}Z`)
      : NaN;

  const distanceMeters = act.distance ?? 0;
  const durationSec = act.movingDuration && act.movingDuration > 0 ? act.movingDuration : (act.duration ?? 0);
  const avgPaceSecPerKm = distanceMeters > 10 && durationSec > 0
    ? durationSec / (distanceMeters / 1000)
    : 0;
  const startCoordinate: [number, number] = [act.startLongitude!, act.startLatitude!];

  return {
    id: `garmin-${act.activityId}`,
    source: 'garmin',
    externalId: String(act.activityId),
    name: act.activityName || 'Garmin Activity',
    sport: mapGarminSport(act.activityType?.typeKey),
    startTime,
    durationSec,
    distanceMeters,
    elevationGainMeters: Math.round(act.elevationGain ?? 0),
    avgPaceSecPerKm,
    avgHeartRate: act.averageHR ? Math.round(act.averageHR) : undefined,
    startCoordinate,
    thumbnailPoints: [startCoordinate, startCoordinate],
    dedupHash: computeDedupHash({
      startTime,
      startCoordinate,
      distanceMeters,
    }),
    hasFullStreams: false,
  };
}

export async function fetchGarminPersonalActivities(limit = 50): Promise<ParsedActivityCandidate[]> {
  const cfg = await loadGarminPersonalConfig();
  const { accessToken, base } = await ensureGarminPersonalToken();
  const url = appendRegionIfProxy(
    `${base}/activitylist-service/activities/search/activities?start=0&limit=${limit}`,
    cfg?.region,
  );
  const { status, data } = await httpJson<GarminPersonalActivitySummary[]>(url, 'GET', {
    Authorization: `Bearer ${accessToken}`,
  });

  if (status < 200 || status >= 300 || !Array.isArray(data)) {
    throw new Error(`Garmin activities fetch failed (${status}).`);
  }

  const out: ParsedActivityCandidate[] = [];
  for (const act of data) {
    const cand = garminPersonalActivityToCandidate(act);
    if (cand) out.push(cand);
  }
  return out;
}

export async function fetchGarminPersonalActivityStreams(
  externalId: string,
  fallbackName: string,
): Promise<{ rawArrays: RawArrays; thumbnailPoints: [number, number][] }> {
  const cfg = await loadGarminPersonalConfig();
  const { accessToken, base } = await ensureGarminPersonalToken();
  const url = appendRegionIfProxy(
    `${base}/download-service/files/activity/${encodeURIComponent(externalId)}`,
    cfg?.region,
  );
  const { status, buffer } = await httpBinary(url, {
    Authorization: `Bearer ${accessToken}`,
  });
  if (status < 200 || status >= 300 || buffer.byteLength < 16) {
    throw new Error(`Garmin FIT download failed (${status}).`);
  }

  const bytes = new Uint8Array(buffer);
  let fitBuffer = buffer;
  let fileName = `${externalId}.fit`;

  // Garmin download endpoint often wraps the .fit file inside a .zip archive ("PK")
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const zip = await JSZip.loadAsync(buffer);
    const fitEntry = Object.values(zip.files).find(f => !f.dir && f.name.toLowerCase().endsWith('.fit'));
    if (!fitEntry) throw new Error('Downloaded Garmin archive has no .fit file.');
    fileName = fitEntry.name;
    fitBuffer = await fitEntry.async('arraybuffer');
  }

  const parsed = await parseFitBuffer(fileName, fitBuffer);
  if (!parsed.rawArrays) throw new Error('Garmin FIT file contains no GPS coordinates.');
  return {
    rawArrays: { ...parsed.rawArrays, name: fallbackName || parsed.rawArrays.name },
    thumbnailPoints: parsed.thumbnailPoints,
  };
}

/** Best-effort read of Garmin user settings & weight range (height, weight, birth date). */
export async function fetchGarminPersonalProfile(): Promise<AthleteProfile | null> {
  try {
    const cfg = await loadGarminPersonalConfig();
    const { accessToken, base } = await ensureGarminPersonalToken();
    const headers = { Authorization: `Bearer ${accessToken}` };

    const settingsUrl = appendRegionIfProxy(`${base}/userprofile-service/userprofile/settings`, cfg?.region);
    const { status: settingsStatus, data } = await httpJson<{
      userData?: { weight?: number; height?: number; birthDate?: string; birthYear?: number };
      weight?: number;
      height?: number;
      birthDate?: string;
      birthYear?: number;
    }>(settingsUrl, 'GET', headers);

    const out: AthleteProfile = { source: 'garmin', updatedAt: Date.now() };
    if (settingsStatus >= 200 && settingsStatus < 300 && data) {
      const src = data.userData ?? data;
      if (typeof src.height === 'number') out.heightCm = src.height;
      if (typeof src.weight === 'number') out.weightKg = src.weight;
      if (typeof src.birthDate === 'string') out.birthDate = src.birthDate;
      if (typeof src.birthYear === 'number') out.birthYear = src.birthYear;
    }

    let infoStatus: number | undefined;
    if (!out.birthDate) {
      const infoUrl = appendRegionIfProxy(`${base}/userprofile-service/userprofile/personal-information`, cfg?.region);
      const infoRes = await httpJson<{ birthDate?: string; userInfo?: { birthDate?: string } }>(infoUrl, 'GET', headers);
      infoStatus = infoRes.status;
      if (infoRes.status >= 200 && infoRes.status < 300) {
        const bd = infoRes.data?.birthDate ?? infoRes.data?.userInfo?.birthDate;
        if (typeof bd === 'string') out.birthDate = bd;
      }
    }

    let weightStatus: number | undefined;
    if (out.weightKg == null) {
      const end = new Date().toISOString().slice(0, 10);
      const start = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
      const weightUrl = appendRegionIfProxy(`${base}/weight-service/weight/range/${start}/${end}`, cfg?.region);
      const weightRes = await httpJson<{
        dailyWeightSummaries?: Array<{ latestWeight?: { weight?: number }; allWeightMetrics?: Array<{ weight?: number }> }>;
        totalAverage?: { weight?: number };
      }>(weightUrl, 'GET', headers);
      weightStatus = weightRes.status;
      if (weightRes.status >= 200 && weightRes.status < 300 && weightRes.data) {
        const summaries = weightRes.data.dailyWeightSummaries;
        const latest = Array.isArray(summaries) && summaries.length > 0 ? summaries[summaries.length - 1] : undefined;
        const rawW =
          latest?.latestWeight?.weight ??
          latest?.allWeightMetrics?.[0]?.weight ??
          weightRes.data.totalAverage?.weight;
        if (typeof rawW === 'number' && rawW > 0) out.weightKg = rawW;
      }
    }

    recordAction('garmin:profile_fetch', {
      settingsStatus,
      settingsKeys: data && typeof data === 'object' ? Object.keys(data).slice(0, 15).join(',') : typeof data,
      userDataKeys: data?.userData && typeof data.userData === 'object' ? Object.keys(data.userData).slice(0, 15).join(',') : undefined,
      infoStatus,
      weightStatus,
      gotHeight: out.heightCm != null,
      gotWeight: out.weightKg != null,
      gotBirthDate: Boolean(out.birthDate),
    });

    if (out.heightCm == null && out.weightKg == null && !out.birthDate && out.birthYear == null) return null;
    return out;
  } catch (err) {
    recordAction('garmin:profile_fetch_err', {
      msg: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

interface GarminHrZoneEntry {
  sport?: string;
  zone1Floor?: number;
  zone2Floor?: number;
  zone3Floor?: number;
  zone4Floor?: number;
  zone5Floor?: number;
  maxHeartRate?: number;
  maxHeartRateUsed?: number;
}

/** Best-effort read of Garmin configured heart rate zones (`/biometric-service/heartRateZones/v2`). */
export async function fetchGarminHeartRateZones(fallbackAge = DEFAULT_RUNNER_AGE): Promise<HrZoneConfig | null> {
  try {
    const cfg = await loadGarminPersonalConfig();
    const { accessToken, base } = await ensureGarminPersonalToken();
    const url = appendRegionIfProxy(`${base}/biometric-service/heartRateZones/v2`, cfg?.region);
    const { status, data } = await httpJson<GarminHrZoneEntry[] | { heartRateZones?: GarminHrZoneEntry[] }>(
      url,
      'GET',
      { Authorization: `Bearer ${accessToken}` },
    );

    const list = Array.isArray(data)
      ? data
      : Array.isArray(data?.heartRateZones)
        ? data.heartRateZones
        : [];

    const entry =
      list.find(z => z.sport?.toUpperCase() === 'RUNNING') ??
      list.find(z => z.sport?.toUpperCase() === 'GENERIC' || z.sport?.toUpperCase() === 'DEFAULT') ??
      list[0];

    if (
      status < 200 ||
      status >= 300 ||
      !entry ||
      typeof entry.zone1Floor !== 'number' ||
      typeof entry.zone2Floor !== 'number' ||
      typeof entry.zone3Floor !== 'number' ||
      typeof entry.zone4Floor !== 'number' ||
      typeof entry.zone5Floor !== 'number'
    ) {
      recordAction('garmin:hr_zones', { status, count: list.length, ok: false });
      return null;
    }

    const rawMax = entry.maxHeartRateUsed ?? entry.maxHeartRate ?? entry.zone5Floor + 15;
    const ageEstimate =
      fallbackAge === DEFAULT_RUNNER_AGE && rawMax >= 120 && rawMax <= 215
        ? Math.max(15, Math.min(90, Math.round(220 - rawMax)))
        : fallbackAge;

    const config = buildZonesFromFloors(
      [entry.zone1Floor, entry.zone2Floor, entry.zone3Floor, entry.zone4Floor, entry.zone5Floor],
      rawMax,
      ageEstimate,
    );

    recordAction('garmin:hr_zones', {
      status,
      sport: entry.sport,
      maxHr: rawMax,
      ok: Boolean(config),
    });

    return config;
  } catch (err) {
    recordAction('garmin:hr_zones_err', {
      msg: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
