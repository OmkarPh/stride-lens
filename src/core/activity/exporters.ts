import { Capacitor } from '@capacitor/core';
import { FitBaseType, FitEncoder } from 'fit-file-parser';
import type { RawArrays } from '../track/pipeline';
import { haversine } from '../util/geo';
import type { ActivitySport, StoredActivity } from './types';

export type RunExportFormat = 'fit' | 'gpx' | 'tcx';

export interface RunExportSpec {
  format: RunExportFormat;
  label: string;
  ext: string;
  mimeType: string;
  description: string;
}

export const RUN_EXPORT_SPECS: RunExportSpec[] = [
  {
    format: 'fit',
    label: 'FIT (.fit)',
    ext: 'fit',
    mimeType: 'application/octet-stream',
    description: 'Compact Garmin binary — best for Garmin Connect, Strava & TrainingPeaks',
  },
  {
    format: 'gpx',
    label: 'GPX (.gpx)',
    ext: 'gpx',
    mimeType: 'application/gpx+xml',
    description: 'Universal GPS format with elevation & heart rate — works everywhere',
  },
  {
    format: 'tcx',
    label: 'TCX (.tcx)',
    ext: 'tcx',
    mimeType: 'application/vnd.garmin.tcx+xml',
    description: 'Garmin Training Center XML with lap summary, distance & heart rate',
  },
];

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeExportFilename(name: string, startTimeMs: number, ext: string): string {
  const datePart = Number.isFinite(startTimeMs) && startTimeMs > 0
    ? new Date(startTimeMs).toISOString().slice(0, 10)
    : 'run';
  const slug = (name || 'run')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'run';
  return `${slug}-${datePart}.${ext}`;
}

function resolvePointTimestamps(raw: RawArrays, fallbackStartMs: number): Float64Array {
  const n = raw.lat.length;
  const out = new Float64Array(n);
  const baseMs = Number.isFinite(fallbackStartMs) && fallbackStartMs > 0
    ? fallbackStartMs
    : Date.now();
  const hasRealTime = raw.time.length === n && Number.isFinite(raw.time[0]) && raw.time[0] > 1_000_000_000_000;
  if (hasRealTime) {
    for (let i = 0; i < n; i++) {
      out[i] = Number.isFinite(raw.time[i]) ? raw.time[i] : (i > 0 ? out[i - 1] + 1000 : baseMs);
    }
    return out;
  }
  let t = baseMs;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const ds = haversine(raw.lon[i - 1], raw.lat[i - 1], raw.lon[i], raw.lat[i]);
      t += Math.max(1000, Math.round((ds / 3.0) * 1000));
    }
    out[i] = t;
  }
  return out;
}

function computeCumDist(raw: RawArrays): Float64Array {
  const n = raw.lat.length;
  const out = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const ds = haversine(raw.lon[i - 1], raw.lat[i - 1], raw.lon[i], raw.lat[i]);
    out[i] = out[i - 1] + (Number.isFinite(ds) ? ds : 0);
  }
  return out;
}

function gpxSportType(sport: ActivitySport): string {
  if (sport === 'ride') return 'cycling';
  if (sport === 'walk') return 'walking';
  if (sport === 'hike') return 'hiking';
  return 'running';
}

function tcxSportType(sport: ActivitySport): string {
  if (sport === 'ride') return 'Biking';
  if (sport === 'run' || sport === 'trail_run') return 'Running';
  return 'Other';
}

function fitSportIds(sport: ActivitySport): { sport: number; subSport: number } {
  if (sport === 'ride') return { sport: 2, subSport: 0 };
  if (sport === 'walk') return { sport: 11, subSport: 0 };
  if (sport === 'hike') return { sport: 17, subSport: 0 };
  if (sport === 'trail_run') return { sport: 1, subSport: 3 };
  return { sport: 1, subSport: 0 };
}

/** Encode a run into GPX 1.1 XML with Garmin TrackPointExtension heart rate. */
export function encodeRunGpx(activity: StoredActivity, raw: RawArrays): string {
  const n = Math.min(raw.lat.length, raw.lon.length);
  const times = resolvePointTimestamps(raw, activity.startTime);
  const startIso = new Date(times[0] || activity.startTime || Date.now()).toISOString();
  const title = escapeXml(activity.name || raw.name || 'StrideLens Run');

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="StrideLens" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">',
    `  <metadata><name>${title}</name><time>${startIso}</time></metadata>`,
    '  <trk>',
    `    <name>${title}</name>`,
    `    <type>${gpxSportType(activity.sport)}</type>`,
    '    <trkseg>',
  ];

  for (let i = 0; i < n; i++) {
    const lat = raw.lat[i];
    const lon = raw.lon[i];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const ele = raw.ele[i];
    const hr = raw.hr[i];
    const iso = new Date(times[i]).toISOString();
    const parts: string[] = [`<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}">`];
    if (Number.isFinite(ele)) parts.push(`<ele>${ele.toFixed(1)}</ele>`);
    parts.push(`<time>${iso}</time>`);
    if (Number.isFinite(hr) && hr > 0 && hr < 250) {
      parts.push(`<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${Math.round(hr)}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>`);
    }
    parts.push('</trkpt>');
    lines.push(`      ${parts.join('')}`);
  }

  lines.push('    </trkseg>', '  </trk>', '</gpx>');
  return lines.join('\n');
}

/** Encode a run into Garmin Training Center XML (.tcx). */
export function encodeRunTcx(activity: StoredActivity, raw: RawArrays): string {
  const n = Math.min(raw.lat.length, raw.lon.length);
  const times = resolvePointTimestamps(raw, activity.startTime);
  const cumDist = computeCumDist(raw);
  const startIso = new Date(times[0] || activity.startTime || Date.now()).toISOString();
  const totalSec = Math.max(1, (times[n - 1] - times[0]) / 1000 || activity.durationSec);
  const totalDist = cumDist[n - 1] > 0 ? cumDist[n - 1] : activity.distanceMeters;

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">',
    '  <Activities>',
    `    <Activity Sport="${tcxSportType(activity.sport)}">`,
    `      <Id>${startIso}</Id>`,
    `      <Lap StartTime="${startIso}">`,
    `        <TotalTimeSeconds>${totalSec.toFixed(1)}</TotalTimeSeconds>`,
    `        <DistanceMeters>${totalDist.toFixed(1)}</DistanceMeters>`,
    '        <Intensity>Active</Intensity>',
    '        <TriggerMethod>Manual</TriggerMethod>',
    '        <Track>',
  ];

  for (let i = 0; i < n; i++) {
    const lat = raw.lat[i];
    const lon = raw.lon[i];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const ele = raw.ele[i];
    const hr = raw.hr[i];
    const iso = new Date(times[i]).toISOString();
    const tp: string[] = [
      '          <Trackpoint>',
      `            <Time>${iso}</Time>`,
      `            <Position><LatitudeDegrees>${lat.toFixed(7)}</LatitudeDegrees><LongitudeDegrees>${lon.toFixed(7)}</LongitudeDegrees></Position>`,
    ];
    if (Number.isFinite(ele)) {
      tp.push(`            <AltitudeMeters>${ele.toFixed(1)}</AltitudeMeters>`);
    }
    tp.push(`            <DistanceMeters>${cumDist[i].toFixed(1)}</DistanceMeters>`);
    if (Number.isFinite(hr) && hr > 0 && hr < 250) {
      tp.push(`            <HeartRateBpm><Value>${Math.round(hr)}</Value></HeartRateBpm>`);
    }
    tp.push('          </Trackpoint>');
    lines.push(...tp);
  }

  lines.push(
    '        </Track>',
    '      </Lap>',
    '    </Activity>',
    '  </Activities>',
    '</TrainingCenterDatabase>',
  );
  return lines.join('\n');
}

/** Encode a run into a valid binary Garmin FIT activity file (.fit). */
export function encodeRunFit(activity: StoredActivity, raw: RawArrays): Uint8Array {
  const n = Math.min(raw.lat.length, raw.lon.length);
  const times = resolvePointTimestamps(raw, activity.startTime);
  const cumDist = computeCumDist(raw);
  const startFitTs = FitEncoder.toFitTimestamp(new Date(times[0] || activity.startTime || Date.now()));
  const endFitTs = FitEncoder.toFitTimestamp(new Date(times[n - 1] || (times[0] + activity.durationSec * 1000)));
  const totalSec = Math.max(1, (times[n - 1] - times[0]) / 1000 || activity.durationSec);
  const totalDistCm = Math.max(0, Math.round((cumDist[n - 1] > 0 ? cumDist[n - 1] : activity.distanceMeters) * 100));
  const totalElapsedMs = Math.max(1000, Math.round(totalSec * 1000));
  const { sport, subSport } = fitSportIds(activity.sport);

  const enc = new FitEncoder();

  // file_id (0)
  enc.writeMessage(0, [
    { number: 0, size: 1, baseType: FitBaseType.Enum, value: 4 }, // type = activity
    { number: 1, size: 2, baseType: FitBaseType.Uint16, value: 1 }, // manufacturer = garmin
    { number: 2, size: 2, baseType: FitBaseType.Uint16, value: 1 }, // product
    { number: 4, size: 4, baseType: FitBaseType.Uint32, value: startFitTs }, // time_created
  ], 0);

  const SEMI_PER_DEG = 2147483648 / 180;
  for (let i = 0; i < n; i++) {
    const lat = raw.lat[i];
    const lon = raw.lon[i];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const ts = FitEncoder.toFitTimestamp(new Date(times[i]));
    const latSemi = Math.max(-2147483648, Math.min(2147483647, Math.round(lat * SEMI_PER_DEG)));
    const lonSemi = Math.max(-2147483648, Math.min(2147483647, Math.round(lon * SEMI_PER_DEG)));
    const ele = Number.isFinite(raw.ele[i]) ? raw.ele[i] : 0;
    const altEncoded = Math.max(0, Math.min(65534, Math.round((ele + 500) * 5)));
    const distCm = Math.max(0, Math.round(cumDist[i] * 100));
    const hr = Number.isFinite(raw.hr[i]) && raw.hr[i] > 0 && raw.hr[i] < 250
      ? Math.round(raw.hr[i])
      : 255; // FIT Uint8 invalid sentinel

    enc.writeMessage(20, [
      { number: 253, size: 4, baseType: FitBaseType.Uint32, value: ts },
      { number: 0, size: 4, baseType: FitBaseType.Sint32, value: latSemi },
      { number: 1, size: 4, baseType: FitBaseType.Sint32, value: lonSemi },
      { number: 2, size: 2, baseType: FitBaseType.Uint16, value: altEncoded },
      { number: 3, size: 1, baseType: FitBaseType.Uint8, value: hr },
      { number: 5, size: 4, baseType: FitBaseType.Uint32, value: distCm },
    ], 1);
  }

  // lap (19)
  enc.writeMessage(19, [
    { number: 253, size: 4, baseType: FitBaseType.Uint32, value: endFitTs },
    { number: 2, size: 4, baseType: FitBaseType.Uint32, value: startFitTs },
    { number: 7, size: 4, baseType: FitBaseType.Uint32, value: totalElapsedMs },
    { number: 8, size: 4, baseType: FitBaseType.Uint32, value: totalElapsedMs },
    { number: 9, size: 4, baseType: FitBaseType.Uint32, value: totalDistCm },
    { number: 25, size: 1, baseType: FitBaseType.Enum, value: sport },
  ], 2);

  // session (18)
  enc.writeMessage(18, [
    { number: 253, size: 4, baseType: FitBaseType.Uint32, value: endFitTs },
    { number: 2, size: 4, baseType: FitBaseType.Uint32, value: startFitTs },
    { number: 5, size: 1, baseType: FitBaseType.Enum, value: sport },
    { number: 6, size: 1, baseType: FitBaseType.Enum, value: subSport },
    { number: 7, size: 4, baseType: FitBaseType.Uint32, value: totalElapsedMs },
    { number: 8, size: 4, baseType: FitBaseType.Uint32, value: totalElapsedMs },
    { number: 9, size: 4, baseType: FitBaseType.Uint32, value: totalDistCm },
  ], 3);

  // activity (34)
  enc.writeMessage(34, [
    { number: 253, size: 4, baseType: FitBaseType.Uint32, value: endFitTs },
    { number: 0, size: 4, baseType: FitBaseType.Uint32, value: totalElapsedMs },
    { number: 1, size: 2, baseType: FitBaseType.Uint16, value: 1 }, // num_sessions
    { number: 2, size: 1, baseType: FitBaseType.Enum, value: 0 }, // manual/activity
    { number: 3, size: 1, baseType: FitBaseType.Enum, value: 26 }, // event = activity
    { number: 4, size: 1, baseType: FitBaseType.Enum, value: 1 }, // event_type = stop
  ], 4);

  return enc.close();
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Export a run to FIT/GPX/TCX and save to Downloads/StrideLens (Android) or trigger browser download (Web). */
export async function exportAndSaveRun(
  activity: StoredActivity,
  raw: RawArrays,
  format: RunExportFormat,
): Promise<{ fileName: string; path?: string }> {
  const spec = RUN_EXPORT_SPECS.find(s => s.format === format)!;
  const fileName = sanitizeExportFilename(activity.name || raw.name, activity.startTime, spec.ext);

  let bytes: Uint8Array;
  if (format === 'fit') {
    bytes = encodeRunFit(activity, raw);
  } else if (format === 'gpx') {
    bytes = new TextEncoder().encode(encodeRunGpx(activity, raw));
  } else {
    bytes = new TextEncoder().encode(encodeRunTcx(activity, raw));
  }

  const nativeBridge = (window as unknown as {
    StrideLensNative?: { saveFileToDownloads?: (name: string, mime: string, b64: string) => string };
  }).StrideLensNative;

  if (Capacitor.isNativePlatform() && nativeBridge?.saveFileToDownloads) {
    const rawRes = nativeBridge.saveFileToDownloads(fileName, spec.mimeType, uint8ToBase64(bytes));
    const parsed = JSON.parse(rawRes || '{}') as { ok?: boolean; path?: string; error?: string };
    if (!parsed.ok) {
      throw new Error(parsed.error || `Failed to save ${fileName}`);
    }
    return { fileName, path: parsed.path || `Downloads/StrideLens/${fileName}` };
  }

  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: spec.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { fileName };
}

/**
 * Share a run's GPX file via Android's native share sheet (Strava, etc.) or Web Share / download.
 */
export async function shareRunToStrava(
  activity: StoredActivity,
  raw: RawArrays,
): Promise<{ fileName: string; shared: boolean }> {
  const fileName = sanitizeExportFilename(activity.name || raw.name, activity.startTime, 'gpx');
  const gpxText = encodeRunGpx(activity, raw);
  const bytes = new TextEncoder().encode(gpxText);
  const mimeType = 'application/gpx+xml';

  const nativeBridge = (window as unknown as {
    StrideLensNative?: { shareFile?: (name: string, mime: string, title: string, b64: string) => string };
  }).StrideLensNative;

  if (Capacitor.isNativePlatform() && nativeBridge?.shareFile) {
    const rawRes = nativeBridge.shareFile(fileName, mimeType, activity.name || 'Stride Lens Run', uint8ToBase64(bytes));
    const parsed = JSON.parse(rawRes || '{}') as { ok?: boolean; error?: string };
    if (!parsed.ok) {
      throw new Error(parsed.error || `Failed to share ${fileName}`);
    }
    return { fileName, shared: true };
  }

  const file = new File([bytes.buffer as ArrayBuffer], fileName, { type: mimeType });
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ title: activity.name || 'Stride Lens Run', files: [file] });
    return { fileName, shared: true };
  }

  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { fileName, shared: false };
}
