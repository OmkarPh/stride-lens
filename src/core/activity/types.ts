import type { RawArrays } from '../track/pipeline';
import type { BestEffortsMap, PaceBucketsKm, PaceHistogramKm } from './bestEfforts';

export type ActivitySource = 'strava' | 'samsung' | 'garmin' | 'gpx_manual';
export type ActivitySport = 'run' | 'trail_run' | 'walk' | 'hike' | 'ride';

export interface SplitSummary {
  km: number;
  paceSec: number;
  gapSec?: number;
  avgHr?: number;
  elevDelta?: number;
}

export interface HrZoneSummaryRow {
  zone: number;
  label: string;
  sec: number;
  pct: number;
}

export interface CardiacDriftSummary {
  driftPct: number;
  firstHalfHr: number;
  secondHalfHr: number;
  label: string;
}

/** Compact trace tuple: [distM, elapsedSec, hr | null, eleM | null, lon5, lat5] */
export type TraceSamplePoint = [number, number, number | null, number | null, number, number];

export interface StoredActivity {
  id: string;
  source: ActivitySource;
  externalId?: string;
  name: string;
  sport: ActivitySport;
  startTime: number;            // Epoch ms (NaN if untimed)
  durationSec: number;
  distanceMeters: number;
  elevationGainMeters: number;
  avgPaceSecPerKm: number;
  avgHeartRate?: number;
  startCoordinate: [number, number]; // [lon, lat]
  /** Downsampled [lon, lat] points (<= 48) for instant SVG thumbnail rendering */
  thumbnailPoints: [number, number][];
  dedupHash: string;
  hasFullStreams: boolean;
  /** Pre-computed fastest continuous elapsed-time segments (sec) per distance */
  bestEfforts?: BestEffortsMap;
  bestEffortsCalibrated?: boolean;
  /** Pre-computed per-segment pace distribution (km) from GPS trackpoints */
  paceBuckets?: PaceBucketsKm;
  /** Pre-computed 15s/km pace histogram (km per bin) for runner-adaptive pace zones */
  paceHist?: PaceHistogramKm;
  /** Pre-computed per-km splits summary */
  splitsSummary?: SplitSummary[];
  /** Pre-computed HR zone time distribution */
  hrZones?: HrZoneSummaryRow[];
  /** Pre-computed aerobic cardiac drift summary */
  cardiacDrift?: CardiacDriftSummary;
  /** Downsampled (~120 pts) GPS + HR + elevation trace for AI/analytics */
  traceSample?: TraceSamplePoint[];
}

export interface ParsedActivityCandidate extends StoredActivity {
  rawArrays?: RawArrays;
  isDuplicate?: boolean;
  duplicateOf?: {
    id: string;
    name: string;
    source: ActivitySource;
  };
}

export interface ProviderConnection {
  connected: boolean;
  accountName?: string;
  lastSyncAt?: number;
  activityCount?: number;
}

export type ProviderId = 'strava' | 'samsung' | 'garmin';
