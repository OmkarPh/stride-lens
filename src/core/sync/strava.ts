import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';
import type { AthleteProfile } from '../activity/athleteProfile';
import type { ActivitySport, ParsedActivityCandidate } from '../activity/types';
import { computeDedupHash } from '../activity/dedup';
import type { RawArrays } from '../track/pipeline';
import { decodePolyline, downsamplePolyline } from './polyline';

const STRAVA_TOKENS_KEY = 'stridelens:strava:tokens';
const STRAVA_CONFIG_KEY = 'stridelens:strava:config';

export interface StravaConfig {
  clientId: string;
  proxyUrl?: string;
  /** Personal single-player dev fallback only when no proxyUrl is configured. */
  personalClientSecret?: string;
}

export interface StravaTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // Epoch seconds
  athleteName?: string;
  athleteId?: number;
}

export interface StravaApiActivity {
  id: number;
  name: string;
  sport_type?: string;
  type?: string;
  start_date: string;
  moving_time: number;
  elapsed_time: number;
  distance: number;
  total_elevation_gain: number;
  average_heartrate?: number;
  start_latlng?: [number, number] | null;
  map?: {
    summary_polyline?: string | null;
  };
}

export interface StravaStreamEntry<T> {
  data: T[];
}

export interface StravaStreamsResponse {
  latlng?: StravaStreamEntry<[number, number]>;
  time?: StravaStreamEntry<number>;
  altitude?: StravaStreamEntry<number>;
  heartrate?: StravaStreamEntry<number>;
}

export function getEnvStravaConfig(): StravaConfig {
  const clientId = (import.meta.env.VITE_STRAVA_CLIENT_ID as string | undefined)?.trim() ?? '';
  const proxyUrl = (import.meta.env.VITE_STRAVA_AUTH_PROXY_URL as string | undefined)?.trim() ?? '';
  return {
    clientId,
    proxyUrl: proxyUrl ? proxyUrl.replace(/\/+$/, '') : undefined,
  };
}

export async function loadStravaConfig(): Promise<StravaConfig> {
  const saved = await idbGet<StravaConfig>(STRAVA_CONFIG_KEY).catch(() => undefined);
  const env = getEnvStravaConfig();
  return {
    clientId: saved?.clientId?.trim() || env.clientId,
    proxyUrl: saved?.proxyUrl?.trim()?.replace(/\/+$/, '') || env.proxyUrl,
    personalClientSecret: saved?.personalClientSecret?.trim() || undefined,
  };
}

export async function saveStravaConfig(cfg: StravaConfig): Promise<void> {
  await idbSet(STRAVA_CONFIG_KEY, {
    clientId: cfg.clientId.trim(),
    proxyUrl: cfg.proxyUrl?.trim().replace(/\/+$/, '') || undefined,
    personalClientSecret: cfg.personalClientSecret?.trim() || undefined,
  });
}

export async function loadStravaTokens(): Promise<StravaTokens | null> {
  return (await idbGet<StravaTokens>(STRAVA_TOKENS_KEY).catch(() => null)) ?? null;
}

export async function clearStravaTokens(): Promise<void> {
  await idbDel(STRAVA_TOKENS_KEY).catch(() => {});
}

export function buildStravaAuthorizeUrl(
  cfg: StravaConfig,
  opts: { isNative: boolean },
): string {
  const redirectUri = opts.isNative && cfg.proxyUrl
    ? `${cfg.proxyUrl}/strava/callback`
    : `${window.location.origin}${window.location.pathname}`;

  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    approval_prompt: 'auto',
    scope: 'read,activity:read_all',
    state: opts.isNative ? 'android' : 'web',
  });
  return `https://www.strava.com/oauth/authorize?${params.toString()}`;
}

interface StravaTokenPayload {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
  athlete?: { id?: number; firstname?: string; lastname?: string; username?: string };
  message?: string;
}

function parseTokenPayload(data: StravaTokenPayload): StravaTokens {
  if (!data.access_token || !data.refresh_token || !data.expires_at) {
    throw new Error(data.message || 'Strava did not return valid OAuth tokens.');
  }
  const fullName = [data.athlete?.firstname, data.athlete?.lastname].filter(Boolean).join(' ').trim();
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_at,
    athleteName: fullName || data.athlete?.username,
    athleteId: data.athlete?.id,
  };
}

export async function exchangeStravaCode(code: string): Promise<StravaTokens> {
  const cfg = await loadStravaConfig();
  if (!cfg.clientId) throw new Error('Strava Client ID is not configured.');

  let res: Response;
  if (cfg.proxyUrl) {
    res = await fetch(`${cfg.proxyUrl}/strava/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
  } else if (cfg.personalClientSecret) {
    res = await fetch('https://www.strava.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: cfg.clientId,
        client_secret: cfg.personalClientSecret,
        code,
        grant_type: 'authorization_code',
      }),
    });
  } else {
    throw new Error('Configure either Strava Auth Proxy URL or Personal Client Secret first.');
  }

  const data = (await res.json()) as StravaTokenPayload;
  if (!res.ok) throw new Error(data.message || `Strava token exchange failed (${res.status})`);
  const tokens = parseTokenPayload(data);
  await idbSet(STRAVA_TOKENS_KEY, tokens);
  return tokens;
}

export async function ensureValidStravaToken(): Promise<StravaTokens> {
  const tokens = await loadStravaTokens();
  if (!tokens) throw new Error('Strava is not connected.');

  const nowSec = Math.floor(Date.now() / 1000);
  if (tokens.expiresAt > nowSec + 300) return tokens;

  const cfg = await loadStravaConfig();
  let res: Response;
  if (cfg.proxyUrl) {
    res = await fetch(`${cfg.proxyUrl}/strava/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: tokens.refreshToken }),
    });
  } else if (cfg.personalClientSecret && cfg.clientId) {
    res = await fetch('https://www.strava.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: cfg.clientId,
        client_secret: cfg.personalClientSecret,
        refresh_token: tokens.refreshToken,
        grant_type: 'refresh_token',
      }),
    });
  } else {
    throw new Error('Cannot refresh Strava token without Auth Proxy URL or Personal Client Secret.');
  }

  const data = (await res.json()) as StravaTokenPayload;
  if (!res.ok) throw new Error(data.message || `Strava token refresh failed (${res.status})`);
  const refreshed = parseTokenPayload({
    ...data,
    athlete: data.athlete ?? { id: tokens.athleteId, username: tokens.athleteName },
  });
  if (!refreshed.athleteName && tokens.athleteName) refreshed.athleteName = tokens.athleteName;
  if (!refreshed.athleteId && tokens.athleteId) refreshed.athleteId = tokens.athleteId;
  await idbSet(STRAVA_TOKENS_KEY, refreshed);
  return refreshed;
}

export function mapStravaSport(sportType?: string): ActivitySport {
  const s = (sportType || '').toLowerCase();
  if (s.includes('trail')) return 'trail_run';
  if (s.includes('hike')) return 'hike';
  if (s.includes('walk')) return 'walk';
  if (s.includes('ride') || s.includes('cycling') || s.includes('gravel') || s.includes('bike')) return 'ride';
  return 'run';
}

export function stravaActivityToCandidate(act: StravaApiActivity): ParsedActivityCandidate | null {
  const decoded = act.map?.summary_polyline ? decodePolyline(act.map.summary_polyline) : [];
  const startCoord: [number, number] | null =
    act.start_latlng && act.start_latlng.length === 2
      ? [act.start_latlng[1], act.start_latlng[0]]
      : decoded[0] ?? null;

  if (!startCoord || decoded.length < 2) return null;

  const startTime = Date.parse(act.start_date);
  const durationSec = act.moving_time > 0 ? act.moving_time : act.elapsed_time;
  const distanceMeters = act.distance;
  const avgPaceSecPerKm = distanceMeters > 10 && durationSec > 0
    ? durationSec / (distanceMeters / 1000)
    : 0;

  return {
    id: `strava-${act.id}`,
    source: 'strava',
    externalId: String(act.id),
    name: act.name || 'Strava Activity',
    sport: mapStravaSport(act.sport_type || act.type),
    startTime,
    durationSec,
    distanceMeters,
    elevationGainMeters: act.total_elevation_gain || 0,
    avgPaceSecPerKm,
    avgHeartRate: act.average_heartrate ? Math.round(act.average_heartrate) : undefined,
    startCoordinate: startCoord,
    thumbnailPoints: downsamplePolyline(decoded, 48),
    dedupHash: computeDedupHash({
      startTime,
      startCoordinate: startCoord,
      distanceMeters,
    }),
    hasFullStreams: false,
  };
}

export function stravaStreamsToRawArrays(
  name: string,
  startTimeMs: number,
  streams: StravaStreamsResponse,
): RawArrays | null {
  const latlng = streams.latlng?.data;
  if (!latlng || latlng.length < 2) return null;

  const n = latlng.length;
  const lon = new Float64Array(n);
  const lat = new Float64Array(n);
  const ele = new Float64Array(n);
  const time = new Float64Array(n);
  const hr = new Float64Array(n);

  const alt = streams.altitude?.data;
  const t = streams.time?.data;
  const heart = streams.heartrate?.data;
  const baseMs = Number.isFinite(startTimeMs) ? startTimeMs : 0;

  for (let i = 0; i < n; i++) {
    lat[i] = latlng[i][0];
    lon[i] = latlng[i][1];
    ele[i] = alt && i < alt.length ? alt[i] : NaN;
    time[i] = t && i < t.length ? baseMs + t[i] * 1000 : NaN;
    hr[i] = heart && i < heart.length && heart[i] > 0 ? heart[i] : NaN;
  }

  return { name, lon, lat, ele, time, hr };
}

/**
 * Fetches recent Strava activities (up to `maxPages * 50`) using `/api/v3/athlete/activities`.
 * Leaves `hasFullStreams: false` so individual runs lazy-load streams only when opened.
 */
export async function fetchStravaActivities(opts?: {
  afterEpochSec?: number;
  maxPages?: number;
}): Promise<ParsedActivityCandidate[]> {
  const tokens = await ensureValidStravaToken();
  const maxPages = opts?.maxPages ?? 4;
  const out: ParsedActivityCandidate[] = [];

  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams({
      per_page: '50',
      page: String(page),
    });
    if (opts?.afterEpochSec && opts.afterEpochSec > 0) {
      params.set('after', String(Math.floor(opts.afterEpochSec)));
    }
    const res = await fetch(`https://www.strava.com/api/v3/athlete/activities?${params.toString()}`, {
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    });
    if (res.status === 429) {
      throw new Error('Strava rate limit reached. Please try syncing again in a few minutes.');
    }
    if (!res.ok) {
      throw new Error(`Strava activities fetch failed (${res.status})`);
    }
    const batch = (await res.json()) as StravaApiActivity[];
    if (!Array.isArray(batch) || batch.length === 0) break;

    for (const act of batch) {
      const cand = stravaActivityToCandidate(act);
      if (cand) out.push(cand);
    }
    if (batch.length < 50) break;
  }

  return out;
}

export async function fetchStravaActivityStreams(
  externalId: string,
  name: string,
  startTimeMs: number,
): Promise<RawArrays> {
  const tokens = await ensureValidStravaToken();
  const params = new URLSearchParams({
    keys: 'latlng,time,altitude,distance,heartrate,velocity_smooth',
    key_by_type: 'true',
  });
  const res = await fetch(
    `https://www.strava.com/api/v3/activities/${encodeURIComponent(externalId)}/streams?${params.toString()}`,
    { headers: { Authorization: `Bearer ${tokens.accessToken}` } },
  );
  if (res.status === 429) {
    throw new Error('Strava rate limit reached while loading GPS streams.');
  }
  if (!res.ok) {
    throw new Error(`Strava streams fetch failed (${res.status})`);
  }
  const streams = (await res.json()) as StravaStreamsResponse;
  const raw = stravaStreamsToRawArrays(name, startTimeMs, streams);
  if (!raw) throw new Error('This Strava activity has no GPS coordinates.');
  return raw;
}

/** Best-effort read of Strava athlete weight. */
export async function fetchStravaAthleteProfile(): Promise<AthleteProfile | null> {
  try {
    const tokens = await ensureValidStravaToken();
    const res = await fetch('https://www.strava.com/api/v3/athlete', {
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { weight?: number } | null;
    if (!data || typeof data.weight !== 'number' || data.weight <= 0) return null;
    return { weightKg: data.weight, source: 'strava', updatedAt: Date.now() };
  } catch {
    return null;
  }
}
