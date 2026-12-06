import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { computeRacePredictions } from '../../src/core/activity/predictor.js';
import {
  computeRunningStats,
  formatDurationClock,
  formatPaceMinSec,
  type StatsTimeframe,
} from '../../src/core/activity/stats.js';
import { computeRunHealth } from '../../src/core/activity/trainingLoad.js';
import { getCollections } from './mongo.js';
import { toStoredActivity, type ActivityDoc } from './types.js';

const DEFAULT_USER_ID = 'default';

function formatActivitySummary(doc: ActivityDoc) {
  return {
    id: doc.activityId ?? doc._id,
    name: doc.name,
    sport: doc.sport,
    source: doc.source,
    date: Number.isFinite(doc.startTime) ? new Date(doc.startTime).toISOString() : null,
    distanceKm: Math.round((doc.distanceMeters / 1000) * 100) / 100,
    duration: formatDurationClock(doc.durationSec),
    durationSec: Math.round(doc.durationSec),
    avgPace: doc.avgPaceSecPerKm > 0 ? `${formatPaceMinSec(doc.avgPaceSecPerKm)} /km` : null,
    avgPaceSecPerKm: doc.avgPaceSecPerKm > 0 ? Math.round(doc.avgPaceSecPerKm) : null,
    elevationGainMeters: Math.round(doc.elevationGainMeters),
    avgHeartRate: doc.avgHeartRate ? Math.round(doc.avgHeartRate) : null,
  };
}

function jsonText(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

export function createStrideLensMcpServer(userId = DEFAULT_USER_ID): McpServer {
  const server = new McpServer({
    name: 'stridelens',
    version: '0.1.0',
  });

  server.tool(
    'list_activities',
    'List recent StrideLens activities with optional sport, date range, and name search filters.',
    {
      limit: z.number().int().min(1).max(100).default(20).describe('Max activities to return (1-100)'),
      sport: z.enum(['run', 'trail_run', 'walk', 'hike', 'ride']).optional().describe('Filter by sport'),
      fromDate: z.string().optional().describe('ISO date/datetime lower bound (inclusive), e.g. 2026-01-01'),
      toDate: z.string().optional().describe('ISO date/datetime upper bound (inclusive)'),
      search: z.string().optional().describe('Case-insensitive substring match on activity name'),
    },
    async ({ limit, sport, fromDate, toDate, search }) => {
      const { activities } = await getCollections();
      const filter: Record<string, unknown> = { userId };

      if (sport) filter.sport = sport;

      const startTimeFilter: Record<string, number> = {};
      if (fromDate) {
        const ms = Date.parse(fromDate);
        if (Number.isFinite(ms)) startTimeFilter.$gte = ms;
      }
      if (toDate) {
        const ms = Date.parse(toDate);
        if (Number.isFinite(ms)) {
          startTimeFilter.$lte = toDate.length <= 10 ? ms + 86_399_999 : ms;
        }
      }
      if (Object.keys(startTimeFilter).length > 0) {
        filter.startTime = startTimeFilter;
      }
      if (search?.trim()) {
        filter.name = { $regex: search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
      }

      const docs = await activities
        .find(filter, { projection: { thumbnailPoints: 0, paceBuckets: 0, paceHist: 0 } })
        .sort({ startTime: -1 })
        .limit(limit)
        .toArray();

      return jsonText({
        count: docs.length,
        activities: docs.map(formatActivitySummary),
      });
    }
  );

  server.tool(
    'get_activity_details',
    'Get full metrics, best efforts, and per-km splits for a single StrideLens activity.',
    {
      activityId: z.string().min(1).describe('Activity ID from list_activities'),
    },
    async ({ activityId }) => {
      const { activities } = await getCollections();
      const doc = await activities.findOne(
        {
          userId,
          $or: [
            { activityId },
            { _id: `${userId}:${activityId}` },
            { _id: activityId },
          ],
        },
        { projection: { thumbnailPoints: 0 } }
      );
      if (!doc) {
        return jsonText({ error: `Activity not found: ${activityId}` });
      }

      const formattedBestEfforts = doc.bestEfforts
        ? Object.fromEntries(
            Object.entries(doc.bestEfforts).map(([k, sec]) => [
              k,
              typeof sec === 'number' ? { sec: Math.round(sec), formatted: formatDurationClock(sec) } : sec,
            ])
          )
        : null;

      return jsonText({
        ...formatActivitySummary(doc),
        externalId: doc.externalId ?? null,
        bestEfforts: formattedBestEfforts,
        splitsSummary: doc.splitsSummary ?? null,
      });
    }
  );

  server.tool(
    'get_training_load',
    'Compute Acute-to-Chronic Workload Ratio (ACWR: 7-day vs 28-day weekly avg), injury/overtraining risk zone, and weekly volume.',
    {
      asOfDate: z.string().optional().describe('Optional ISO date to evaluate as of (defaults to now)'),
    },
    async ({ asOfDate }) => {
      const { activities, profiles } = await getCollections();
      const asOfMs = asOfDate && Number.isFinite(Date.parse(asOfDate)) ? Date.parse(asOfDate) : Date.now();
      const cutoff = asOfMs - 35 * 86_400_000;

      const [docs, profile] = await Promise.all([
        activities
          .find({ userId, startTime: { $gte: cutoff, $lte: asOfMs } }, { projection: { thumbnailPoints: 0 } })
          .toArray(),
        profiles.findOne({ _id: userId }),
      ]);

      const stored = docs.map(toStoredActivity);
      const health = computeRunHealth(stored, asOfMs, profile?.hrZoneConfig);

      if (!health) {
        return jsonText({
          status: 'insufficient_data',
          message: 'Need at least 2 runs in the last 28 days to compute ACWR training load.',
        });
      }

      return jsonText({
        asOf: new Date(asOfMs).toISOString(),
        ...health,
      });
    }
  );

  server.tool(
    'get_fitness_summary',
    'Get aggregated running stats, pace/HR trends, and PRs for a timeframe (7d, 4w, ytd, or all).',
    {
      timeframe: z.enum(['7d', '4w', 'ytd', 'all']).default('4w').describe('Timeframe window'),
    },
    async ({ timeframe }) => {
      const { activities } = await getCollections();
      const docs = await activities
        .find({ userId }, { projection: { thumbnailPoints: 0 } })
        .sort({ startTime: -1 })
        .toArray();

      const stored = docs.map(toStoredActivity);
      const summary = computeRunningStats(stored, timeframe as StatsTimeframe, Date.now(), 'metric');

      return jsonText({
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
        prs: summary.summaryPrCategories.map((cat) => {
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
      const { activities } = await getCollections();
      const docs = await activities
        .find({ userId }, { projection: { thumbnailPoints: 0 } })
        .sort({ startTime: -1 })
        .toArray();

      const predictions = computeRacePredictions(docs.map(toStoredActivity), Date.now());
      if (!predictions) {
        return jsonText({
          status: 'insufficient_data',
          message: 'Need at least one timed run >= 1 km to compute race predictions.',
        });
      }

      return jsonText({
        ...predictions,
        predictions: predictions.predictions.map((p) => ({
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
      activityIds: z.array(z.string().min(1)).min(2).max(5).describe('2 to 5 activity IDs to compare'),
    },
    async ({ activityIds }) => {
      const { activities } = await getCollections();
      const docs = await activities
        .find(
          {
            userId,
            $or: [
              { activityId: { $in: activityIds } },
              { _id: { $in: activityIds } },
            ],
          },
          { projection: { thumbnailPoints: 0 } }
        )
        .toArray();

      const byId = new Map(docs.map((d) => [d.activityId ?? d._id, d]));
      const ordered = activityIds
        .map((id) => byId.get(id))
        .filter((d): d is ActivityDoc => Boolean(d));

      return jsonText({
        found: ordered.length,
        runs: ordered.map((doc) => ({
          ...formatActivitySummary(doc),
          bestEfforts: doc.bestEfforts ?? null,
          splitsSummary: doc.splitsSummary ?? null,
        })),
      });
    }
  );

  return server;
}
