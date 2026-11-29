import { useActivitiesStore } from '../../state/activitiesStore';
import { useStore } from '../../state/store';

export interface LogEntry {
  ts: string;
  level: 'error' | 'warn' | 'info';
  message: string;
}

const STORAGE_KEY = 'stridelens:diagLogs';
const MAX_LOGS = 180;
const MAX_BYTES = 128 * 1024; // 128 KB hard cap in memory & localStorage
const REPORT_EMAIL = 'omkarphansopkar@gmail.com';

let initialized = false;
let entries: LogEntry[] = [];

function loadPersistedLogs(): LogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-MAX_LOGS) : [];
  } catch {
    return [];
  }
}

function persistLogs() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-MAX_LOGS)));
  } catch {
    // ignore storage quota errors
  }
}

function formatArg(arg: unknown): string {
  if (arg instanceof Error) return arg.stack || arg.message;
  if (typeof arg === 'string') return arg;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

let totalBytes = 0;

function estimateEntryBytes(e: LogEntry): number {
  return e.ts.length + e.level.length + e.message.length + 36;
}

function enforceBudget() {
  if (entries.length > MAX_LOGS) entries = entries.slice(-MAX_LOGS);
  totalBytes = entries.reduce((sum, e) => sum + estimateEntryBytes(e), 0);
  while (totalBytes > MAX_BYTES && entries.length > 1) {
    const removed = entries.shift()!;
    totalBytes -= estimateEntryBytes(removed);
  }
}

export function recordLog(level: LogEntry['level'], ...args: unknown[]) {
  const msg = args.map(formatArg).join(' ').slice(0, 1200);
  // Skip noisy MapLibre openfreemap null-property expression warnings
  if (msg.includes('Expected value to be of type')) return;
  entries.push({ ts: new Date().toISOString(), level, message: msg });
  enforceBudget();
  persistLogs();
}

export function getDiagnosticEntries(): LogEntry[] {
  return [...entries];
}

export function clearDiagnosticLogs() {
  entries = [];
  totalBytes = 0;
  persistLogs();
}

export function recordAction(action: string, detail?: Record<string, unknown>) {
  if (detail) recordLog('info', `[action] ${action}`, detail);
  else recordLog('info', `[action] ${action}`);
}

export function initDiagnostics() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  entries = loadPersistedLogs();
  recordAction('app:init', { viewport: `${window.innerWidth}x${window.innerHeight}` });

  const origError = console.error.bind(console);
  const origWarn = console.warn.bind(console);

  console.error = (...args: unknown[]) => {
    recordLog('error', ...args);
    origError(...args);
  };
  console.warn = (...args: unknown[]) => {
    recordLog('warn', ...args);
    origWarn(...args);
  };

  window.addEventListener('error', (e) => {
    recordLog('error', 'window.error:', e.message, e.filename ? `${e.filename}:${e.lineno}` : '');
  });
  window.addEventListener('unhandledrejection', (e) => {
    recordLog('error', 'unhandledrejection:', e.reason);
  });
}

export function getDiagnosticStats() {
  return {
    totalLogs: entries.length,
    errorCount: entries.filter(e => e.level === 'error').length,
    warnCount: entries.filter(e => e.level === 'warn').length,
    bytes: totalBytes,
    maxBytes: MAX_BYTES,
  };
}

export function buildDiagnosticReport(userNote = '') {
  const st = useStore.getState();
  const act = useActivitiesStore.getState();
  const nativeBridge = (window as unknown as {
    StrideLensNative?: { sendBugReport?: (to: string, subject: string, body: string, filename: string, content: string) => void };
  }).StrideLensNative;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `stridelens-report-${stamp}.json`;

  const payload = {
    app: 'StrideLens',
    version: '0.1.0',
    generatedAt: new Date().toISOString(),
    userNote: userNote.trim() || null,
    device: {
      isAndroidNative: Boolean(nativeBridge?.sendBugReport),
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      dpr: window.devicePixelRatio,
    },
    state: {
      status: st.status,
      theme: st.theme,
      thumbnailZoom: act.thumbnailZoom,
      activitiesCount: act.activities.length,
      settings: st.settings,
      layout: st.layout,
      activeTrackSummary: st.track
        ? {
            hasTime: st.track.hasTime,
            hasHeartRate: st.track.hasHeartRate,
            elevationSource: st.track.elevationSource,
            points: st.track.dist.length,
          }
        : null,
    },
    logs: entries,
  };

  const json = JSON.stringify(payload, null, 2);
  const subject = `[StrideLens Bug Report] v0.1.0 (${payload.device.isAndroidNative ? 'Android' : 'Web'})`;
  const bodyLines = [
    'Hi Omkar,',
    '',
    userNote.trim() ? `Issue description:\n${userNote.trim()}` : 'Issue description: (please describe what happened)',
    '',
    `App: StrideLens v0.1.0 (${payload.device.isAndroidNative ? 'Android App' : 'Web'})`,
    `Viewport: ${payload.device.viewport}`,
    `Captured logs: ${entries.length} (${entries.filter(e => e.level === 'error').length} errors)`,
    '',
    payload.device.isAndroidNative
      ? `Diagnostic log file (${filename}) is attached.`
      : `Diagnostic log file (${filename}) was downloaded to your device — please attach it to this email.`,
  ];

  return {
    to: REPORT_EMAIL,
    subject,
    body: bodyLines.join('\n'),
    filename,
    json,
    isAndroidNative: Boolean(nativeBridge?.sendBugReport),
  };
}

export function shareDiagnosticReport(userNote = ''): { mode: 'native' | 'web'; filename: string } {
  const report = buildDiagnosticReport(userNote);
  const nativeBridge = (window as unknown as {
    StrideLensNative?: { sendBugReport?: (to: string, subject: string, body: string, filename: string, content: string) => void };
  }).StrideLensNative;

  if (nativeBridge?.sendBugReport) {
    nativeBridge.sendBugReport(report.to, report.subject, report.body, report.filename, report.json);
    return { mode: 'native', filename: report.filename };
  }

  // Web fallback: download the .json report file and open mailto:
  const blob = new Blob([report.json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = report.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);

  const mailto = `mailto:${encodeURIComponent(report.to)}?subject=${encodeURIComponent(report.subject)}&body=${encodeURIComponent(report.body)}`;
  window.location.href = mailto;
  return { mode: 'web', filename: report.filename };
}
