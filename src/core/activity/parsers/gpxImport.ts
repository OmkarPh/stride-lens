import { parseGpx, toRawArrays } from '../../gpx/parse';
import { summarizeRawArrays } from '../dedup';
import type { ParsedActivityCandidate } from '../types';

/** Parse a single GPX text into a ParsedActivityCandidate ready for Timeline or Flyover. */
export function parseGpxCandidate(fileName: string, gpxText: string): ParsedActivityCandidate {
  const raw = parseGpx(fileName, gpxText);
  const arrays = toRawArrays(raw);
  return summarizeRawArrays(arrays, {
    id: `gpx_${crypto.randomUUID ? crypto.randomUUID() : Date.now() + '_' + Math.random().toString(36).slice(2, 8)}`,
    source: 'gpx_manual',
  });
}
