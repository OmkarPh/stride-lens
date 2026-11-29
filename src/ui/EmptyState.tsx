import { useState } from 'react';
import { useStore } from '../state/store';
import { SAMPLES, fetchSample, type Sample } from './samples';
import { openFilePicker } from './files';

export function EmptyState() {
  const loadGpx = useStore(s => s.loadGpx);
  const message = useStore(s => s.message);
  const status = useStore(s => s.status);
  const [busy, setBusy] = useState<string | null>(null);

  const pick = async (s: Sample) => {
    setBusy(s.file);
    try { await loadGpx(s.file, await fetchSample(s), s.skipDem); } finally { setBusy(null); }
  };

  return (
    <div className="empty">
      <div className="empty-card">
        <div className="empty-icon" aria-hidden>
          <svg viewBox="0 0 48 48" width="44" height="44"><path d="M6 38 L18 18 L26 30 L32 22 L42 38 Z" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"/><circle cx="32" cy="12" r="4" fill="currentColor"/></svg>
        </div>
        <h2>Turn a GPX into a 3D flyover</h2>
        <p>Drop a <b>.gpx</b> file anywhere, or open one from your device.</p>
        <button className="btn primary lg" onClick={openFilePicker}>Open GPX file</button>
        {status === 'error' && message && <p className="error">{message}</p>}
        <div className="divider"><span>or try a sample</span></div>
        {(['Personal', 'Trail & coast'] as const).map(g => (
        <div className="samples" key={g}>
          <div className="samples-group">{g}</div>
          {SAMPLES.filter(s => s.group === g).map(s => (
            <button key={s.file} className="sample" onClick={() => pick(s)} disabled={!!busy}>
              <span className="sample-title">{s.title}</span>
              <span className="sample-place">{s.place}</span>
              <span className="sample-detail">{busy === s.file ? 'Loading…' : s.detail}</span>
            </button>
          ))}
        </div>
        ))}
      </div>
    </div>
  );
}
