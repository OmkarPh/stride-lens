import JSZip from 'jszip';
import type { ParsedActivityCandidate } from '../types';
import { parseFitBuffer } from './fitParser';
import { parseGpxCandidate } from './gpxImport';
import { parseSamsungHealthZip } from './samsungZip';

export interface ImportParseResult {
  fileName: string;
  kind: 'single_gpx' | 'single_fit' | 'multi_archive';
  candidates: ParsedActivityCandidate[];
}

/**
 * Inspect and parse an uploaded file (.gpx, .fit, or .zip from Samsung Health / Garmin).
 * Runs 100% locally in the browser.
 */
export async function parseUploadedFile(file: File): Promise<ImportParseResult> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.gpx')) {
    const text = await file.text();
    return {
      fileName: file.name,
      kind: 'single_gpx',
      candidates: [parseGpxCandidate(file.name, text)],
    };
  }

  if (lower.endsWith('.fit')) {
    const buf = await file.arrayBuffer();
    return {
      fileName: file.name,
      kind: 'single_fit',
      candidates: [await parseFitBuffer(file.name, buf)],
    };
  }

  if (lower.endsWith('.zip')) {
    const buf = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buf);
    const entries = Object.values(zip.files).filter(f => !f.dir);

    // 1. Check for Samsung Health export
    const isSamsung = entries.some(f => /shealth\.exercise\.\d+\.csv$/i.test(f.name) || /health\.exercise\.\d+\.csv$/i.test(f.name));
    if (isSamsung) {
      const candidates = await parseSamsungHealthZip(zip);
      return {
        fileName: file.name,
        kind: 'multi_archive',
        candidates,
      };
    }

    // 2. Check for .fit files (Garmin Connect single-activity ZIP or bulk ZIP)
    const fitEntries = entries.filter(f => f.name.toLowerCase().endsWith('.fit'));
    if (fitEntries.length > 0) {
      const candidates: ParsedActivityCandidate[] = [];
      for (const entry of fitEntries) {
        const entryBuf = await entry.async('arraybuffer');
        try {
          candidates.push(await parseFitBuffer(entry.name.split('/').pop() || file.name, entryBuf));
        } catch {
          // Skip non-GPS FIT files (e.g., settings or indoor workouts)
        }
      }
      if (candidates.length === 0) {
        throw new Error('No GPS workout tracks found inside the FIT archive.');
      }
      return {
        fileName: file.name,
        kind: candidates.length === 1 ? 'single_fit' : 'multi_archive',
        candidates,
      };
    }

    // 3. Check for .gpx files inside a generic ZIP
    const gpxEntries = entries.filter(f => f.name.toLowerCase().endsWith('.gpx'));
    if (gpxEntries.length > 0) {
      const candidates: ParsedActivityCandidate[] = [];
      for (const entry of gpxEntries) {
        const text = await entry.async('string');
        try {
          candidates.push(parseGpxCandidate(entry.name.split('/').pop() || file.name, text));
        } catch { /* skip invalid */ }
      }
      return {
        fileName: file.name,
        kind: candidates.length === 1 ? 'single_gpx' : 'multi_archive',
        candidates,
      };
    }

    throw new Error('Unrecognized ZIP archive. Supported: Samsung Health Export, Garmin FIT ZIP, or GPX archive.');
  }

  throw new Error('Unsupported file format. Please select a .gpx, .fit, or .zip file.');
}
