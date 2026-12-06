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

function randomHex(byteLen: number): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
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

async function resolveSyncUserId(req: Request, db: D1Database): Promise<string | null> {
  const keyHeader = req.headers.get('x-stridelens-key')?.trim();
  const auth = req.headers.get('authorization');
  const bearer = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const token = keyHeader || bearer;
  if (!token) return null;

  const hash = await sha256Hex(token);
  const row = await db.prepare('SELECT id FROM users WHERE sync_token_hash = ?').bind(hash).first<{ id: string }>();
  return row?.id ?? null;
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
          .prepare('SELECT hr_zone_config_json FROM user_profiles WHERE user_id = ?')
          .bind(userId)
          .first<{ hr_zone_config_json: string }>(),
      ]);

      const hrConfig = parseJson<HrZoneConfig>(profileRow?.hr_zone_config_json);
      const health = computeRunHealth(results.map(rowToStoredActivity), asOfMs, hrConfig);
      if (!health) {
        return mcpText({
          status: 'insufficient_data',
          message: 'Need at least 2 runs in the last 28 days to compute ACWR training load.',
        });
      }

      return mcpText({ asOf: new Date(asOfMs).toISOString(), ...health });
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
        const userId = await resolveSyncUserId(req, env.DB);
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
            env.DB.prepare('SELECT hr_zone_config_json FROM user_profiles WHERE user_id = ?')
              .bind(userId)
              .first<{ hr_zone_config_json: string }>(),
          ]);

          return jsonResponse({
            ok: true,
            activities: actRes.results.map(rowToStoredActivity),
            hrZoneConfig: parseJson<HrZoneConfig>(profRow?.hr_zone_config_json) ?? null,
            serverTime: Date.now(),
          });
        }

        if (req.method === 'POST') {
          const body = (await req.json().catch(() => ({}))) as {
            activities?: StoredActivity[];
            hrZoneConfig?: HrZoneConfig;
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

          if (body.hrZoneConfig) {
            await env.DB.prepare(
              `INSERT INTO user_profiles (user_id, hr_zone_config_json, updated_at)
               VALUES (?, ?, ?)
               ON CONFLICT(user_id) DO UPDATE SET
                 hr_zone_config_json = excluded.hr_zone_config_json,
                 updated_at = excluded.updated_at`
            )
              .bind(userId, JSON.stringify(body.hrZoneConfig), now)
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
