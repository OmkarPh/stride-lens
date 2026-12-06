import type { ActivitySource, ActivitySport, StoredActivity } from '../../src/core/activity/types.js';
import type { BestEffortsMap, PaceBucketsKm, PaceHistogramKm } from '../../src/core/activity/bestEfforts.js';
import type { HrZoneConfig } from '../../src/core/activity/zones.js';

export interface SplitSummary {
  km: number;
  paceSec: number;
  avgHr?: number;
  elevDelta?: number;
}

export interface ActivityDoc {
  _id: string;
  activityId?: string;
  userId: string;
  source: ActivitySource;
  externalId?: string;
  dedupHash: string;
  name: string;
  sport: ActivitySport;
  startTime: number;
  durationSec: number;
  distanceMeters: number;
  elevationGainMeters: number;
  avgPaceSecPerKm: number;
  avgHeartRate?: number;
  startCoordinate: [number, number];
  thumbnailPoints: [number, number][];
  hasFullStreams?: boolean;
  bestEfforts?: BestEffortsMap;
  paceBuckets?: PaceBucketsKm;
  paceHist?: PaceHistogramKm;
  splitsSummary?: SplitSummary[];
  updatedAt: number;
}

export interface UserProfileDoc {
  _id: string;
  hrZoneConfig: HrZoneConfig;
  updatedAt: number;
}

export interface UserAccountDoc {
  _id: string;
  syncTokenHash: string;
  mcpTokenHash: string;
  createdAt: number;
}

export function toStoredActivity(doc: ActivityDoc): StoredActivity {
  return {
    id: doc.activityId ?? doc._id,
    source: doc.source,
    externalId: doc.externalId,
    name: doc.name,
    sport: doc.sport,
    startTime: doc.startTime,
    durationSec: doc.durationSec,
    distanceMeters: doc.distanceMeters,
    elevationGainMeters: doc.elevationGainMeters,
    avgPaceSecPerKm: doc.avgPaceSecPerKm,
    avgHeartRate: doc.avgHeartRate,
    startCoordinate: doc.startCoordinate,
    thumbnailPoints: doc.thumbnailPoints ?? [],
    dedupHash: doc.dedupHash,
    hasFullStreams: Boolean(doc.hasFullStreams),
    bestEfforts: doc.bestEfforts,
    paceBuckets: doc.paceBuckets,
    paceHist: doc.paceHist,
  };
}
