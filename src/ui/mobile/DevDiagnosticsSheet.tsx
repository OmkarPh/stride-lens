import { useEffect, useState } from 'react';
import { get as idbGet, keys as idbKeys } from 'idb-keyval';
import {
  clearDiagnosticLogs,
  getDiagnosticEntries,
  getDiagnosticStats,
  type LogEntry,
} from '../../core/diagnostics/logger';
import { getPrefetchedTileCount } from '../../core/map/prefetchTiles';
import { BottomSheet } from './BottomSheet';

interface StorageSummary {
  quotaMB: string;
  usageMB: string;
  pct: string;
  idbKeysCount: number;
  activitiesBytes: number;
  streamsCount: number;
  streamsBytes: number;
  prefsBytes: number;
}

function fmtBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export function DevDiagnosticsSheet({
  open,
  onClose,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!open) return;
    setLogs(getDiagnosticEntries().slice(-60).reverse());

    let cancelled = false;
    (async () => {
      let quotaMB = '—', usageMB = '—', pct = '—';
      try {
        if (navigator.storage?.estimate) {
          const est = await navigator.storage.estimate();
          if (est.quota && est.usage != null) {
            quotaMB = `${(est.quota / (1024 * 1024)).toFixed(0)} MB`;
            usageMB = `${(est.usage / (1024 * 1024)).toFixed(2)} MB`;
            pct = `${((est.usage / est.quota) * 100).toFixed(2)}%`;
          }
        }
      } catch { /* ignore */ }

      let activitiesBytes = 0, streamsCount = 0, streamsBytes = 0, prefsBytes = 0, idbKeysCount = 0;
      try {
        const allKeys = await idbKeys();
        idbKeysCount = allKeys.length;
        for (const k of allKeys) {
          const ks = String(k);
          const val = await idbGet(k);
          const sz = val != null ? JSON.stringify(val).length : 0;
          if (ks === 'stridelens:activities') activitiesBytes += sz;
          else if (ks.startsWith('stridelens:streams:')) { streamsCount++; streamsBytes += sz; }
          else prefsBytes += sz;
        }
      } catch { /* ignore */ }

      if (!cancelled) {
        setStorage({ quotaMB, usageMB, pct, idbKeysCount, activitiesBytes, streamsCount, streamsBytes, prefsBytes });
      }
    })();

    return () => { cancelled = true; };
  }, [open, refreshTick]);

  const stats = getDiagnosticStats();
  const prefetchedTiles = getPrefetchedTileCount();

  return (
    <BottomSheet open={open} onClose={onClose} testId="dev-diagnostics-sheet">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <b style={{ fontSize: 16 }}>🛠️ Developer Diagnostics</b>
          <p style={{ fontSize: 11, color: 'var(--muted)', margin: '2px 0 0' }}>
            Storage breakdown, tile cache &amp; ring-buffered logs
          </p>
        </div>
        <button className="m-pill-btn" onClick={() => setRefreshTick(t => t + 1)}>
          ↻ Refresh
        </button>
      </div>

      <div style={{
        background: 'var(--panel)',
        border: '1px solid var(--line)',
        borderRadius: 12,
        padding: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        fontSize: 12,
      }}>
        <b style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted)' }}>
          Storage &amp; Cache
        </b>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--muted)' }}>Origin Usage / Quota</span>
          <b>{storage ? `${storage.usageMB} / ${storage.quotaMB} (${storage.pct})` : 'Calculating…'}</b>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--muted)' }}>Activities Metadata</span>
          <b>{storage ? fmtBytes(storage.activitiesBytes) : '—'}</b>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--muted)' }}>Cached GPS Streams ({storage?.streamsCount ?? 0})</span>
          <b>{storage ? fmtBytes(storage.streamsBytes) : '—'}</b>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--muted)' }}>Prefs &amp; Other IDB ({storage?.idbKeysCount ?? 0} keys)</span>
          <b>{storage ? fmtBytes(storage.prefsBytes) : '—'}</b>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--muted)' }}>Log Ring Buffer</span>
          <b>{stats.totalLogs} / 180 ({fmtBytes(stats.bytes)} / {fmtBytes(stats.maxBytes)})</b>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--muted)' }}>Session Prefetched Tiles</span>
          <b>{prefetchedTiles} URLs</b>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <b style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted)' }}>
          Recent Events ({logs.length})
        </b>
        <button
          className="m-pill-btn"
          style={{ height: 26, fontSize: 11, borderColor: 'rgba(255,122,122,0.45)', color: '#ff7a7a' }}
          onClick={() => {
            clearDiagnosticLogs();
            setLogs([]);
            setRefreshTick(t => t + 1);
            onToast('Diagnostic logs cleared');
          }}
        >
          Clear Logs
        </button>
      </div>

      <div style={{
        maxHeight: 220,
        overflowY: 'auto',
        background: 'var(--bg)',
        border: '1px solid var(--line)',
        borderRadius: 10,
        padding: 10,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 10.5,
        lineHeight: 1.45,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}>
        {logs.length === 0 ? (
          <span style={{ color: 'var(--muted)' }}>No events recorded yet.</span>
        ) : logs.map((e, idx) => (
          <div key={`${e.ts}_${idx}`} style={{
            color: e.level === 'error' ? '#ff7a7a' : e.level === 'warn' ? '#ffc107' : 'var(--fg)',
            wordBreak: 'break-word',
          }}>
            <span style={{ color: 'var(--muted)' }}>{e.ts.slice(11, 19)} </span>
            <b>[{e.level}]</b> {e.message}
          </div>
        ))}
      </div>
    </BottomSheet>
  );
}
