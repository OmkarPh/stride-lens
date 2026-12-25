import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { computeRacePredictions } from '../../../src/core/activity/predictor';
import {
  computeRunningStats,
  formatDurationClock,
  formatPaceMinSec,
  type StatsTimeframe,
} from '../../../src/core/activity/stats';
import { computeRunHealth } from '../../../src/core/activity/trainingLoad';
import type { ActivitySource, ActivitySport, StoredActivity } from '../../../src/core/activity/types';
import type { HrZoneConfig } from '../../../src/core/activity/zones';

import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  randomHex,
  sha256Hex,
  signJwt,
  verifyJwt,
  verifyPassword,
} from './auth';
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run(): Promise<unknown>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

interface Env {
  DB: D1Database;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  AUTH_JWT_SECRET?: string;
}

interface UserRow {
  id: string;
  email: string | null;
  password_hash: string | null;
  google_sub: string | null;
  display_name: string | null;
  auth_provider: string | null;
  mcp_token_enc: string | null;
}

interface ActivityRow {
  id: string;
  activity_id: string;
  user_id: string;
  source: ActivitySource;
  external_id: string | null;
  dedup_hash: string;
  name: string;
  sport: ActivitySport;
  start_time: number;
  duration_sec: number;
  distance_meters: number;
  elevation_gain_meters: number;
  avg_pace_sec_per_km: number;
  avg_heart_rate: number | null;
  start_lon: number;
  start_lat: number;
  thumbnail_points_json: string | null;
  has_full_streams: number;
  best_efforts_json: string | null;
  pace_buckets_json: string | null;
  pace_hist_json: string | null;
  splits_summary_json: string | null;
  hr_zones_json: string | null;
  cardiac_drift_json: string | null;
  trace_sample_json: string | null;
  updated_at: number;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-stridelens-key, mcp-session-id, mcp-protocol-version',
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

async function ensureUserMcpToken(user: UserRow, env: Env): Promise<string> {
  const secret = env.AUTH_JWT_SECRET || '';
  if (user.mcp_token_enc && secret) {
    const decrypted = await decryptSecret(user.mcp_token_enc, secret);
    if (decrypted) return decrypted;
  }
  const fresh = `sl_mcp_${randomHex(24)}`;
  const enc = secret ? await encryptSecret(fresh, secret) : null;
  await env.DB.prepare('UPDATE users SET mcp_token_hash = ?, mcp_token_enc = ? WHERE id = ?')
    .bind(await sha256Hex(fresh), enc, user.id)
    .run();
  return fresh;
}

function formatUser(user: UserRow, avatarUrl?: string | null) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name || user.email?.split('@')[0] || 'Runner',
    authProvider: user.auth_provider || 'email',
    avatarUrl: avatarUrl || null,
  };
}

async function resolveSessionPayload(req: Request, env: Env) {
  const auth = req.headers.get('authorization');
  const bearer = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!bearer || !env.AUTH_JWT_SECRET) return null;
  return verifyJwt(bearer, env.AUTH_JWT_SECRET);
}

async function resolveSessionUserId(req: Request, env: Env): Promise<string | null> {
  const payload = await resolveSessionPayload(req, env);
  return payload?.sub ?? null;
}

async function resolveSyncUserId(req: Request, env: Env): Promise<string | null> {
  const jwtUser = await resolveSessionUserId(req, env);
  if (jwtUser) return jwtUser;

  const keyHeader = req.headers.get('x-stridelens-key')?.trim();
  const auth = req.headers.get('authorization');
  const bearer = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const token = keyHeader || bearer;
  if (!token) return null;

  const hash = await sha256Hex(token);
  const row = await env.DB.prepare('SELECT id FROM users WHERE sync_token_hash = ?').bind(hash).first<{ id: string }>();
  return row?.id ?? null;
}

function parseJson<T>(raw: string | null | undefined): T | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function rowToStoredActivity(row: ActivityRow): StoredActivity {
  return {
    id: row.activity_id,
    source: row.source,
    externalId: row.external_id ?? undefined,
    name: row.name,
    sport: row.sport,
    startTime: row.start_time,
    durationSec: row.duration_sec,
    distanceMeters: row.distance_meters,
    elevationGainMeters: row.elevation_gain_meters,
    avgPaceSecPerKm: row.avg_pace_sec_per_km,
    avgHeartRate: row.avg_heart_rate ?? undefined,
    startCoordinate: [row.start_lon, row.start_lat],
    thumbnailPoints: parseJson<[number, number][]>(row.thumbnail_points_json) ?? [],
    dedupHash: row.dedup_hash,
    hasFullStreams: Boolean(row.has_full_streams),
    bestEfforts: parseJson(row.best_efforts_json),
    paceBuckets: parseJson(row.pace_buckets_json),
    paceHist: parseJson(row.pace_hist_json),
    splitsSummary: parseJson(row.splits_summary_json),
    hrZones: parseJson(row.hr_zones_json),
    cardiacDrift: parseJson(row.cardiac_drift_json),
    traceSample: parseJson(row.trace_sample_json),
  };
}

function formatSummary(row: ActivityRow) {
  return {
    id: row.activity_id,
    name: row.name,
    sport: row.sport,
    source: row.source,
    date: Number.isFinite(row.start_time) ? new Date(row.start_time).toISOString() : null,
    distanceKm: Math.round((row.distance_meters / 1000) * 100) / 100,
    duration: formatDurationClock(row.duration_sec),
    durationSec: Math.round(row.duration_sec),
    avgPace: row.avg_pace_sec_per_km > 0 ? `${formatPaceMinSec(row.avg_pace_sec_per_km)} /km` : null,
    avgPaceSecPerKm: row.avg_pace_sec_per_km > 0 ? Math.round(row.avg_pace_sec_per_km) : null,
    elevationGainMeters: Math.round(row.elevation_gain_meters),
    avgHeartRate: row.avg_heart_rate ? Math.round(row.avg_heart_rate) : null,
  };
}

function mcpText(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

async function resolveMcpUserId(req: Request, url: URL, db: D1Database): Promise<string | null> {
  const auth = req.headers.get('authorization');
  const bearer = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const queryToken = url.searchParams.get('token')?.trim() || '';
  const token = bearer || queryToken;
  if (!token) return null;

  const hash = await sha256Hex(token);
  const row = await db.prepare('SELECT id FROM users WHERE mcp_token_hash = ?').bind(hash).first<{ id: string }>();
  return row?.id ?? null;
}

function createMcpServer(userId: string, db: D1Database): McpServer {
  const server = new McpServer({ name: 'stridelens', version: '0.1.0' });

  server.tool(
    'list_activities',
    'List recent StrideLens activities with optional sport, date range, and name search filters.',
    {
      limit: z.number().int().min(1).max(100).default(20),
      sport: z.enum(['run', 'trail_run', 'walk', 'hike', 'ride']).optional(),
      fromDate: z.string().optional(),
      toDate: z.string().optional(),
      search: z.string().optional(),
    },
    async ({ limit, sport, fromDate, toDate, search }) => {
      const where: string[] = ['user_id = ?'];
      const binds: unknown[] = [userId];

      if (sport) {
        where.push('sport = ?');
        binds.push(sport);
      }
      if (fromDate) {
        const ms = Date.parse(fromDate);
        if (Number.isFinite(ms)) {
          where.push('start_time >= ?');
          binds.push(ms);
        }
      }
      if (toDate) {
        const ms = Date.parse(toDate);
        if (Number.isFinite(ms)) {
          where.push('start_time <= ?');
          binds.push(toDate.length <= 10 ? ms + 86_399_999 : ms);
        }
      }
      if (search?.trim()) {
        where.push('LOWER(name) LIKE ?');
        binds.push(`%${search.trim().toLowerCase()}%`);
      }

      binds.push(limit);
      const sql = `SELECT * FROM activities WHERE ${where.join(' AND ')} ORDER BY start_time DESC LIMIT ?`;
      const { results } = await db.prepare(sql).bind(...binds).all<ActivityRow>();

      return mcpText({
        count: results.length,
        activities: results.map(formatSummary),
      });
    }
  );

  server.tool(
    'get_activity_details',
    'Get full metrics, best efforts, and per-km splits for a single StrideLens activity.',
    {
      activityId: z.string().min(1),
    },
    async ({ activityId }) => {
      const row = await db
        .prepare('SELECT * FROM activities WHERE user_id = ? AND activity_id = ? LIMIT 1')
        .bind(userId, activityId)
        .first<ActivityRow>();

      if (!row) {
        return mcpText({ error: `Activity not found: ${activityId}` });
      }

      const bestEfforts = parseJson<Record<string, number>>(row.best_efforts_json);
      const formattedBestEfforts = bestEfforts
        ? Object.fromEntries(
            Object.entries(bestEfforts).map(([k, sec]) => [
              k,
              typeof sec === 'number' ? { sec: Math.round(sec), formatted: formatDurationClock(sec) } : sec,
            ])
          )
        : null;

      return mcpText({
        ...formatSummary(row),
        externalId: row.external_id,
        bestEfforts: formattedBestEfforts,
        splitsSummary: parseJson(row.splits_summary_json) ?? null,
        hrZones: parseJson(row.hr_zones_json) ?? null,
        cardiacDrift: parseJson(row.cardiac_drift_json) ?? null,
        traceSampleColumns: ['distM', 'elapsedSec', 'hr', 'eleM', 'lon', 'lat'],
        traceSample: parseJson(row.trace_sample_json) ?? null,
      });
    }
  );

  server.tool(
    'get_training_load',
    'Compute Acute-to-Chronic Workload Ratio (ACWR: 7-day vs 28-day weekly avg), injury/overtraining risk zone, and weekly volume.',
    {
      asOfDate: z.string().optional(),
    },
    async ({ asOfDate }) => {
      const asOfMs = asOfDate && Number.isFinite(Date.parse(asOfDate)) ? Date.parse(asOfDate) : Date.now();
      const cutoff = asOfMs - 35 * 86_400_000;

      const [{ results }, profileRow] = await Promise.all([
        db
          .prepare('SELECT * FROM activities WHERE user_id = ? AND start_time >= ? AND start_time <= ?')
          .bind(userId, cutoff, asOfMs)
          .all<ActivityRow>(),
        db
          .prepare('SELECT hr_zone_config_json, athlete_profile_json FROM user_profiles WHERE user_id = ?')
          .bind(userId)
          .first<{ hr_zone_config_json: string; athlete_profile_json: string | null }>(),
      ]);

      const hrConfig = parseJson<HrZoneConfig>(profileRow?.hr_zone_config_json);
      const athleteProfile = parseJson<Record<string, unknown>>(profileRow?.athlete_profile_json);
      const health = computeRunHealth(results.map(rowToStoredActivity), asOfMs, hrConfig);
      if (!health) {
        return mcpText({
          status: 'insufficient_data',
          message: 'Need at least 2 runs in the last 28 days to compute ACWR training load.',
          ...(athleteProfile ? { athleteProfile } : {}),
        });
      }

      return mcpText({
        asOf: new Date(asOfMs).toISOString(),
        ...health,
        ...(athleteProfile ? { athleteProfile } : {}),
      });
    }
  );

  server.tool(
    'get_fitness_summary',
    'Get aggregated running stats, pace/HR trends, and PRs for a timeframe (7d, 4w, ytd, or all).',
    {
      timeframe: z.enum(['7d', '4w', 'ytd', 'all']).default('4w'),
    },
    async ({ timeframe }) => {
      const { results } = await db
        .prepare('SELECT * FROM activities WHERE user_id = ? ORDER BY start_time DESC')
        .bind(userId)
        .all<ActivityRow>();

      const summary = computeRunningStats(results.map(rowToStoredActivity), timeframe as StatsTimeframe, Date.now(), 'metric');

      // Aggregate HR zone time across matching runs
      const zoneTotals = new Map<number, { zone: number; label: string; sec: number }>();
      let totalHrSec = 0;
      for (const r of results) {
        const hz = parseJson<Array<{ zone: number; label: string; sec: number }>>(r.hr_zones_json);
        if (!hz) continue;
        for (const z of hz) {
          const cur = zoneTotals.get(z.zone) ?? { zone: z.zone, label: z.label, sec: 0 };
          cur.sec += z.sec;
          zoneTotals.set(z.zone, cur);
          totalHrSec += z.sec;
        }
      }
      const hrZoneDistribution = totalHrSec > 0
        ? Array.from(zoneTotals.values())
            .sort((a, b) => a.zone - b.zone)
            .map(z => ({
              zone: z.zone,
              label: z.label,
              minutes: Math.round(z.sec / 60),
              pct: Math.round((z.sec / totalHrSec) * 100),
            }))
        : null;

      return mcpText({
        timeframe,
        periodLabel: summary.periodLabel,
        runCount: summary.runCount,
        totalDistanceKm: Math.round((summary.totalDistanceMeters / 1000) * 100) / 100,
        totalDuration: formatDurationClock(summary.totalDurationSec),
        totalElevationGainMeters: Math.round(summary.totalElevationGainMeters),
        avgPace: summary.avgPaceSecPerKm > 0 ? `${formatPaceMinSec(summary.avgPaceSecPerKm)} /km` : null,
        avgHeartRate: summary.avgHeartRate ? Math.round(summary.avgHeartRate) : null,
        prevDeltaPct: summary.prevDeltaPct,
        streak: summary.streak,
        hrZoneDistribution,
        prs: summary.summaryPrCategories.map(cat => {
          const top = cat.entries[0];
          return {
            category: cat.title,
            best: top ? top.valueLabel : null,
            activityName: top ? top.activity.name : null,
            date: top && Number.isFinite(top.activity.startTime)
              ? new Date(top.activity.startTime).toISOString().slice(0, 10)
              : null,
          };
        }),
      });
    }
  );

  server.tool(
    'get_race_predictions',
    'Predict 5K, 10K, Half Marathon, and Marathon finish times using volume-adjusted Riegel scaling.',
    {},
    async () => {
      const { results } = await db
        .prepare('SELECT * FROM activities WHERE user_id = ? ORDER BY start_time DESC')
        .bind(userId)
        .all<ActivityRow>();

      const predictions = computeRacePredictions(results.map(rowToStoredActivity), Date.now());
      if (!predictions) {
        return mcpText({
          status: 'insufficient_data',
          message: 'Need at least one timed run >= 1 km to compute race predictions.',
        });
      }

      return mcpText({
        ...predictions,
        predictions: predictions.predictions.map(p => ({
          ...p,
          pace: `${formatPaceMinSec(p.paceSecPerKm)} /km`,
        })),
      });
    }
  );

  server.tool(
    'compare_runs',
    'Compare 2 to 5 runs side-by-side (distance, pace, HR, elevation gain, and best efforts).',
    {
      activityIds: z.array(z.string().min(1)).min(2).max(5),
    },
    async ({ activityIds }) => {
      const placeholders = activityIds.map(() => '?').join(', ');
      const { results } = await db
        .prepare(`SELECT * FROM activities WHERE user_id = ? AND activity_id IN (${placeholders})`)
        .bind(userId, ...activityIds)
        .all<ActivityRow>();

      const byId = new Map(results.map(r => [r.activity_id, r]));
      const ordered = activityIds.map(id => byId.get(id)).filter((r): r is ActivityRow => Boolean(r));

      return mcpText({
        found: ordered.length,
        runs: ordered.map(row => ({
          ...formatSummary(row),
          bestEfforts: parseJson(row.best_efforts_json) ?? null,
          splitsSummary: parseJson(row.splits_summary_json) ?? null,
          hrZones: parseJson(row.hr_zones_json) ?? null,
          cardiacDrift: parseJson(row.cardiac_drift_json) ?? null,
        })),
      });
    }
  );

  return server;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(req.url);

    try {
      if (url.pathname === '/api/auth/signup') {
        if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);
        if (!env.AUTH_JWT_SECRET) return jsonResponse({ error: 'Server auth not configured' }, 500);

        const body = (await req.json().catch(() => ({}))) as {
          email?: string;
          password?: string;
          name?: string;
        };
        const email = body.email?.trim().toLowerCase() || '';
        const password = body.password || '';
        const displayName = body.name?.trim() || email.split('@')[0] || 'Runner';

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return jsonResponse({ error: 'Enter a valid email address' }, 400);
        }
        if (password.length < 6) {
          return jsonResponse({ error: 'Password must be at least 6 characters' }, 400);
        }

        const existing = await env.DB
          .prepare('SELECT id FROM users WHERE email = ?')
          .bind(email)
          .first<{ id: string }>();
        if (existing) {
          return jsonResponse({ error: 'An account with this email already exists' }, 409);
        }

        const userId = `usr_${randomHex(9)}`;
        const syncToken = `sl_sync_${randomHex(24)}`;
        const mcpToken = `sl_mcp_${randomHex(24)}`;
        const pwHash = await hashPassword(password);
        const mcpEnc = await encryptSecret(mcpToken, env.AUTH_JWT_SECRET);

        await env.DB.prepare(
          `INSERT INTO users (
            id, sync_token_hash, mcp_token_hash, email, password_hash,
            display_name, auth_provider, mcp_token_enc, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'email', ?, ?)`
        )
          .bind(
            userId,
            await sha256Hex(syncToken),
            await sha256Hex(mcpToken),
            email,
            pwHash,
            displayName,
            mcpEnc,
            Date.now()
          )
          .run();

        const token = await signJwt({ sub: userId, email, name: displayName }, env.AUTH_JWT_SECRET);
        return jsonResponse(
          { ok: true, token, user: { id: userId, email, displayName, authProvider: 'email' }, mcpToken },
          201
        );
      }

      if (url.pathname === '/api/auth/login') {
        if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);
        if (!env.AUTH_JWT_SECRET) return jsonResponse({ error: 'Server auth not configured' }, 500);

        const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
        const email = body.email?.trim().toLowerCase() || '';
        const password = body.password || '';

        const user = await env.DB
          .prepare('SELECT id, email, password_hash, google_sub, display_name, auth_provider, mcp_token_enc FROM users WHERE email = ?')
          .bind(email)
          .first<UserRow>();

        if (!user || !user.password_hash) {
          return jsonResponse({ error: 'Invalid email or password' }, 401);
        }
        const ok = await verifyPassword(password, user.password_hash);
        if (!ok) {
          return jsonResponse({ error: 'Invalid email or password' }, 401);
        }

        const mcpToken = await ensureUserMcpToken(user, env);
        const token = await signJwt(
          { sub: user.id, email: user.email ?? undefined, name: user.display_name ?? undefined },
          env.AUTH_JWT_SECRET
        );
        return jsonResponse({ ok: true, token, user: formatUser(user), mcpToken });
      }

      if (url.pathname === '/api/auth/me') {
        if (req.method !== 'GET') return jsonResponse({ error: 'Method not allowed' }, 405);
        const session = await resolveSessionPayload(req, env);
        if (!session?.sub) return jsonResponse({ error: 'Unauthorized' }, 401);

        const user = await env.DB
          .prepare('SELECT id, email, password_hash, google_sub, display_name, auth_provider, mcp_token_enc FROM users WHERE id = ?')
          .bind(session.sub)
          .first<UserRow>();
        if (!user) return jsonResponse({ error: 'User not found' }, 404);

        const mcpToken = await ensureUserMcpToken(user, env);
        return jsonResponse({ ok: true, user: formatUser(user, session.picture ?? null), mcpToken });
      }

      if (url.pathname === '/api/auth/mcp-token/rotate') {
        if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);
        if (!env.AUTH_JWT_SECRET) return jsonResponse({ error: 'Server auth not configured' }, 500);
        const userId = await resolveSessionUserId(req, env);
        if (!userId) return jsonResponse({ error: 'Unauthorized' }, 401);

        const fresh = `sl_mcp_${randomHex(24)}`;
        const enc = await encryptSecret(fresh, env.AUTH_JWT_SECRET);
        await env.DB.prepare('UPDATE users SET mcp_token_hash = ?, mcp_token_enc = ? WHERE id = ?')
          .bind(await sha256Hex(fresh), enc, userId)
          .run();
        return jsonResponse({ ok: true, mcpToken: fresh });
      }

      if (url.pathname === '/api/auth/account') {
        if (req.method !== 'DELETE') return jsonResponse({ error: 'Method not allowed' }, 405);
        const userId = await resolveSessionUserId(req, env);
        if (!userId) return jsonResponse({ error: 'Unauthorized' }, 401);

        await env.DB.batch([
          env.DB.prepare('DELETE FROM activities WHERE user_id = ?').bind(userId),
          env.DB.prepare('DELETE FROM user_profiles WHERE user_id = ?').bind(userId),
          env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId),
        ]);
        return jsonResponse({ ok: true });
      }

      if (url.pathname === '/api/auth/google/start') {
        if (!env.GOOGLE_CLIENT_ID || !env.AUTH_JWT_SECRET) {
          return jsonResponse({ error: 'Google Sign-In is not configured on the server' }, 500);
        }
        const platform = url.searchParams.get('platform') === 'android' ? 'android' : 'web';
        const redirectTarget = url.searchParams.get('redirect') || 'https://omkarph.github.io/stride-lens/';
        const state = await signJwt(
          { sub: 'google_state', email: platform, name: redirectTarget },
          env.AUTH_JWT_SECRET,
          600
        );

        const callbackUrl = `${url.origin}/api/auth/google/callback`;
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
        authUrl.searchParams.set('redirect_uri', callbackUrl);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', 'openid email profile');
        authUrl.searchParams.set('prompt', 'select_account');
        authUrl.searchParams.set('state', state);

        return Response.redirect(authUrl.toString(), 302);
      }

      if (url.pathname === '/api/auth/google/callback') {
        if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.AUTH_JWT_SECRET) {
          return jsonResponse({ error: 'Google Sign-In is not configured' }, 500);
        }
        const code = url.searchParams.get('code');
        const stateRaw = url.searchParams.get('state');
        if (!code || !stateRaw) {
          return jsonResponse({ error: 'Missing code or state' }, 400);
        }
        const statePayload = await verifyJwt(stateRaw, env.AUTH_JWT_SECRET);
        if (!statePayload || statePayload.sub !== 'google_state') {
          return jsonResponse({ error: 'Invalid or expired OAuth state' }, 400);
        }
        const platform = statePayload.email === 'android' ? 'android' : 'web';
        const redirectTarget = statePayload.name || 'https://omkarph.github.io/stride-lens/';
        const callbackUrl = `${url.origin}/api/auth/google/callback`;

        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code,
            client_id: env.GOOGLE_CLIENT_ID,
            client_secret: env.GOOGLE_CLIENT_SECRET,
            redirect_uri: callbackUrl,
            grant_type: 'authorization_code',
          }),
        });
        const tokenJson = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; error?: string };
        if (!tokenRes.ok || !tokenJson.access_token) {
          return jsonResponse({ error: tokenJson.error || 'Google token exchange failed' }, 400);
        }

        const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        });
        const profile = (await profileRes.json().catch(() => ({}))) as {
          sub?: string;
          email?: string;
          name?: string;
          picture?: string;
        };
        if (!profile.sub || !profile.email) {
          return jsonResponse({ error: 'Google profile missing sub or email' }, 400);
        }
        const email = profile.email.toLowerCase();
        const displayName = profile.name?.trim() || email.split('@')[0] || 'Runner';

        let user = await env.DB
          .prepare('SELECT id, email, password_hash, google_sub, display_name, auth_provider, mcp_token_enc FROM users WHERE google_sub = ? OR email = ? LIMIT 1')
          .bind(profile.sub, email)
          .first<UserRow>();

        if (user) {
          if (!user.google_sub) {
            await env.DB.prepare('UPDATE users SET google_sub = ?, display_name = COALESCE(display_name, ?) WHERE id = ?')
              .bind(profile.sub, displayName, user.id)
              .run();
          }
          await ensureUserMcpToken(user, env);
        } else {
          const userId = `usr_${randomHex(9)}`;
          const syncToken = `sl_sync_${randomHex(24)}`;
          const mcpToken = `sl_mcp_${randomHex(24)}`;
          const mcpEnc = await encryptSecret(mcpToken, env.AUTH_JWT_SECRET);
          await env.DB.prepare(
            `INSERT INTO users (
              id, sync_token_hash, mcp_token_hash, email, google_sub,
              display_name, auth_provider, mcp_token_enc, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'google', ?, ?)`
          )
            .bind(
              userId,
              await sha256Hex(syncToken),
              await sha256Hex(mcpToken),
              email,
              profile.sub,
              displayName,
              mcpEnc,
              Date.now()
            )
            .run();
          user = {
            id: userId,
            email,
            password_hash: null,
            google_sub: profile.sub,
            display_name: displayName,
            auth_provider: 'google',
            mcp_token_enc: mcpEnc,
          };
        }

        const avatarUrl =
          typeof profile.picture === 'string' && profile.picture.startsWith('https://')
            ? profile.picture
            : undefined;
        const sessionToken = await signJwt(
          { sub: user.id, email, name: displayName, ...(avatarUrl ? { picture: avatarUrl } : {}) },
          env.AUTH_JWT_SECRET
        );

        if (platform === 'android') {
          const deepLink = `stridelens://auth/callback?token=${encodeURIComponent(sessionToken)}`;
          const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Returning to Stride Lens…</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f1115; color: #f4f4f6; display: flex; min-height: 100vh; margin: 0; align-items: center; justify-content: center; padding: 24px; text-align: center; }
    .card { max-width: 340px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 14px; color: #9ca3af; margin: 0 0 20px; }
    a.btn { display: inline-block; background: #ff5a1f; color: #fff; text-decoration: none; font-weight: 600; font-size: 15px; padding: 12px 22px; border-radius: 10px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Signed in to Stride Lens</h1>
    <p>Returning to the app…</p>
    <a class="btn" href="${deepLink}">Return to Stride Lens</a>
  </div>
  <script>window.location.replace(${JSON.stringify(deepLink)});</script>
</body>
</html>`;
          return new Response(html, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
          });
        }
        const safeBase = redirectTarget.split('#')[0];
        return Response.redirect(`${safeBase}#auth_token=${encodeURIComponent(sessionToken)}`, 302);
      }

      if (url.pathname === '/api/register') {
        if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);
        const userId = `usr_${randomHex(9)}`;
        const syncToken = `sl_sync_${randomHex(24)}`;
        const mcpToken = `sl_mcp_${randomHex(24)}`;

        await env.DB.prepare(
          'INSERT INTO users (id, sync_token_hash, mcp_token_hash, created_at) VALUES (?, ?, ?, ?)'
        )
          .bind(userId, await sha256Hex(syncToken), await sha256Hex(mcpToken), Date.now())
          .run();

        return jsonResponse({ ok: true, userId, syncToken, mcpToken }, 201);
      }

      if (url.pathname === '/api/sync') {
        const userId = await resolveSyncUserId(req, env);
        if (!userId) return jsonResponse({ error: 'Unauthorized: invalid or missing sync token' }, 401);

        if (req.method === 'GET') {
          const sinceMs = Number(url.searchParams.get('since') || '0');
          const [actRes, profRow] = await Promise.all([
            Number.isFinite(sinceMs) && sinceMs > 0
              ? env.DB.prepare('SELECT * FROM activities WHERE user_id = ? AND updated_at > ? ORDER BY start_time DESC')
                  .bind(userId, sinceMs)
                  .all<ActivityRow>()
              : env.DB.prepare('SELECT * FROM activities WHERE user_id = ? ORDER BY start_time DESC')
                  .bind(userId)
                  .all<ActivityRow>(),
            env.DB.prepare('SELECT hr_zone_config_json, athlete_profile_json FROM user_profiles WHERE user_id = ?')
              .bind(userId)
              .first<{ hr_zone_config_json: string; athlete_profile_json: string | null }>(),
          ]);

          return jsonResponse({
            ok: true,
            activities: actRes.results.map(rowToStoredActivity),
            hrZoneConfig: parseJson<HrZoneConfig>(profRow?.hr_zone_config_json) ?? null,
            athleteProfile: parseJson<Record<string, unknown>>(profRow?.athlete_profile_json) ?? null,
            serverTime: Date.now(),
          });
        }

        if (req.method === 'POST') {
          const body = (await req.json().catch(() => ({}))) as {
            activities?: StoredActivity[];
            hrZoneConfig?: HrZoneConfig;
            athleteProfile?: Record<string, unknown>;
          };
          const items = Array.isArray(body.activities) ? body.activities : [];
          const now = Date.now();

          if (items.length > 0) {
            const upsertSql = `
              INSERT INTO activities (
                id, activity_id, user_id, source, external_id, dedup_hash, name, sport,
                start_time, duration_sec, distance_meters, elevation_gain_meters,
                avg_pace_sec_per_km, avg_heart_rate, start_lon, start_lat,
                thumbnail_points_json, has_full_streams, best_efforts_json,
                pace_buckets_json, pace_hist_json, splits_summary_json,
                hr_zones_json, cardiac_drift_json, trace_sample_json, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                sport = excluded.sport,
                start_time = excluded.start_time,
                duration_sec = excluded.duration_sec,
                distance_meters = excluded.distance_meters,
                elevation_gain_meters = excluded.elevation_gain_meters,
                avg_pace_sec_per_km = excluded.avg_pace_sec_per_km,
                avg_heart_rate = excluded.avg_heart_rate,
                thumbnail_points_json = excluded.thumbnail_points_json,
                has_full_streams = excluded.has_full_streams,
                best_efforts_json = excluded.best_efforts_json,
                pace_buckets_json = excluded.pace_buckets_json,
                pace_hist_json = excluded.pace_hist_json,
                splits_summary_json = COALESCE(excluded.splits_summary_json, activities.splits_summary_json),
                hr_zones_json = COALESCE(excluded.hr_zones_json, activities.hr_zones_json),
                cardiac_drift_json = COALESCE(excluded.cardiac_drift_json, activities.cardiac_drift_json),
                trace_sample_json = COALESCE(excluded.trace_sample_json, activities.trace_sample_json),
                updated_at = excluded.updated_at
            `;

            const stmts = items.map(a =>
              env.DB.prepare(upsertSql).bind(
                `${userId}:${a.id}`,
                a.id,
                userId,
                a.source,
                a.externalId ?? null,
                a.dedupHash,
                a.name,
                a.sport,
                Number.isFinite(a.startTime) ? a.startTime : 0,
                a.durationSec,
                a.distanceMeters,
                a.elevationGainMeters,
                a.avgPaceSecPerKm,
                a.avgHeartRate ?? null,
                a.startCoordinate?.[0] ?? 0,
                a.startCoordinate?.[1] ?? 0,
                JSON.stringify(Array.isArray(a.thumbnailPoints) ? a.thumbnailPoints.slice(0, 48) : []),
                a.hasFullStreams ? 1 : 0,
                a.bestEfforts ? JSON.stringify(a.bestEfforts) : null,
                a.paceBuckets ? JSON.stringify(a.paceBuckets) : null,
                a.paceHist ? JSON.stringify(a.paceHist) : null,
                a.splitsSummary ? JSON.stringify(a.splitsSummary) : null,
                a.hrZones ? JSON.stringify(a.hrZones) : null,
                a.cardiacDrift ? JSON.stringify(a.cardiacDrift) : null,
                a.traceSample ? JSON.stringify(a.traceSample) : null,
                now
              )
            );

            for (let i = 0; i < stmts.length; i += 40) {
              await env.DB.batch(stmts.slice(i, i + 40));
            }
          }

          if (body.hrZoneConfig || body.athleteProfile) {
            const existingProf = await env.DB
              .prepare('SELECT hr_zone_config_json, athlete_profile_json FROM user_profiles WHERE user_id = ?')
              .bind(userId)
              .first<{ hr_zone_config_json: string; athlete_profile_json: string | null }>();
            const nextHrJson = body.hrZoneConfig
              ? JSON.stringify(body.hrZoneConfig)
              : existingProf?.hr_zone_config_json || '{}';
            const nextAthleteJson = body.athleteProfile
              ? JSON.stringify(body.athleteProfile)
              : existingProf?.athlete_profile_json ?? null;

            await env.DB.prepare(
              `INSERT INTO user_profiles (user_id, hr_zone_config_json, athlete_profile_json, updated_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(user_id) DO UPDATE SET
                 hr_zone_config_json = excluded.hr_zone_config_json,
                 athlete_profile_json = excluded.athlete_profile_json,
                 updated_at = excluded.updated_at`
            )
              .bind(userId, nextHrJson, nextAthleteJson, now)
              .run();
          }

          const countRow = await env.DB
            .prepare('SELECT COUNT(*) as total FROM activities WHERE user_id = ?')
            .bind(userId)
            .first<{ total: number }>();

          return jsonResponse({
            ok: true,
            upserted: items.length,
            modified: 0,
            total: countRow?.total ?? items.length,
            serverTime: now,
          });
        }

        if (req.method === 'DELETE') {
          const allParam = url.searchParams.get('all') === 'true';
          const singleId = url.searchParams.get('id')?.trim();
          const body = req.headers.get('content-type')?.includes('application/json')
            ? ((await req.json().catch(() => ({}))) as { all?: boolean; ids?: string[] })
            : {};

          const deleteAll = allParam || body.all === true;
          const now = Date.now();

          if (deleteAll) {
            const res = await env.DB.prepare('DELETE FROM activities WHERE user_id = ?').bind(userId).run();
            return jsonResponse({
              ok: true,
              deleted: res.meta?.changes ?? 0,
              total: 0,
              serverTime: now,
            });
          }

          const rawIds = [
            ...(singleId ? [singleId] : []),
            ...(Array.isArray(body.ids) ? body.ids : []),
          ];
          const ids = Array.from(new Set(rawIds.map(id => (typeof id === 'string' ? id.trim() : '')).filter(Boolean)));

          if (ids.length === 0) {
            return jsonResponse({ error: 'Specify ?all=true, ?id=..., or { ids: [...] }' }, 400);
          }

          const stmts = ids.map(id =>
            env.DB.prepare('DELETE FROM activities WHERE user_id = ? AND activity_id = ?').bind(userId, id)
          );
          let deleted = 0;
          for (let i = 0; i < stmts.length; i += 40) {
            const results = await env.DB.batch(stmts.slice(i, i + 40));
            for (const r of results) deleted += r.meta?.changes ?? 0;
          }

          const countRow = await env.DB
            .prepare('SELECT COUNT(*) as total FROM activities WHERE user_id = ?')
            .bind(userId)
            .first<{ total: number }>();

          return jsonResponse({
            ok: true,
            deleted,
            total: countRow?.total ?? 0,
            serverTime: now,
          });
        }

        return jsonResponse({ error: 'Method not allowed' }, 405);
      }

      if (url.pathname === '/api/mcp') {
        const userId = await resolveMcpUserId(req, url, env.DB);
        if (!userId) {
          return jsonResponse(
            { jsonrpc: '2.0', error: { code: -32001, message: 'Unauthorized: invalid or missing Bearer token' }, id: null },
            401
          );
        }

        const server = createMcpServer(userId, env.DB);
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });

        try {
          await server.connect(transport);
          const res = await transport.handleRequest(req);
          return withCors(res);
        } finally {
          await transport.close().catch(() => {});
          await server.close().catch(() => {});
        }
      }

      return jsonResponse({ error: 'Not found' }, 404);
    } catch (err) {
      console.error('[stridelens-api] error:', err);
      return jsonResponse({ error: err instanceof Error ? err.message : 'Internal server error' }, 500);
    }
  },
};
