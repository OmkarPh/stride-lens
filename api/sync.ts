import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { StoredActivity } from '../src/core/activity/types.js';
import type { HrZoneConfig } from '../src/core/activity/zones.js';
import { getCollections } from './_lib/mongo.js';
import { toStoredActivity, type ActivityDoc } from './_lib/types.js';

const DEFAULT_USER_ID = 'default';

function setCors(res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-stridelens-key');
}

function isAuthorized(req: VercelRequest): boolean {
  const expected = process.env.SYNC_API_KEY?.trim();
  if (!expected) return false;
  const header = req.headers['x-stridelens-key'];
  const provided = Array.isArray(header) ? header[0] : header;
  return Boolean(provided && provided.trim() === expected);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res);
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (!isAuthorized(req)) {
    return res.status(401).json({ error: 'Unauthorized: invalid or missing x-stridelens-key' });
  }

  try {
    const { activities, profiles } = await getCollections();
    const userId = DEFAULT_USER_ID;

    if (req.method === 'GET') {
      const sinceRaw = Array.isArray(req.query.since) ? req.query.since[0] : req.query.since;
      const sinceMs = sinceRaw ? Number(sinceRaw) : 0;
      const filter: Record<string, unknown> = { userId };
      if (Number.isFinite(sinceMs) && sinceMs > 0) {
        filter.updatedAt = { $gt: sinceMs };
      }

      const [docs, profile] = await Promise.all([
        activities.find(filter).sort({ startTime: -1 }).toArray(),
        profiles.findOne({ _id: userId }),
      ]);

      return res.status(200).json({
        ok: true,
        activities: docs.map(toStoredActivity),
        hrZoneConfig: profile?.hrZoneConfig ?? null,
        serverTime: Date.now(),
      });
    }

    if (req.method === 'POST') {
      const body = (req.body ?? {}) as {
        activities?: StoredActivity[];
        hrZoneConfig?: HrZoneConfig;
      };
      const items = Array.isArray(body.activities) ? body.activities : [];
      const now = Date.now();

      let upserted = 0;
      let modified = 0;

      if (items.length > 0) {
        const ops = items.map((a) => {
          const doc: ActivityDoc = {
            _id: a.id,
            userId,
            source: a.source,
            externalId: a.externalId,
            dedupHash: a.dedupHash,
            name: a.name,
            sport: a.sport,
            startTime: a.startTime,
            durationSec: a.durationSec,
            distanceMeters: a.distanceMeters,
            elevationGainMeters: a.elevationGainMeters,
            avgPaceSecPerKm: a.avgPaceSecPerKm,
            avgHeartRate: a.avgHeartRate,
            startCoordinate: a.startCoordinate,
            thumbnailPoints: Array.isArray(a.thumbnailPoints) ? a.thumbnailPoints.slice(0, 48) : [],
            hasFullStreams: Boolean(a.hasFullStreams),
            bestEfforts: a.bestEfforts,
            paceBuckets: a.paceBuckets,
            paceHist: a.paceHist,
            updatedAt: now,
          };
          return {
            replaceOne: {
              filter: { _id: doc._id, userId },
              replacement: doc,
              upsert: true,
            },
          };
        });

        const result = await activities.bulkWrite(ops, { ordered: false });
        upserted = result.upsertedCount;
        modified = result.modifiedCount;
      }

      if (body.hrZoneConfig) {
        await profiles.updateOne(
          { _id: userId },
          { $set: { hrZoneConfig: body.hrZoneConfig, updatedAt: now } },
          { upsert: true }
        );
      }

      const total = await activities.countDocuments({ userId });
      return res.status(200).json({
        ok: true,
        upserted,
        modified,
        total,
        serverTime: now,
      });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[api/sync] error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  }
}
