import { useEffect, useState } from 'react';
import { restorePrefs, useStore } from '../state/store';
import { loadFonts } from '../core/overlays/render';
import { Stage } from './Stage';
import { Sidebar } from './Sidebar';
import { Transport } from './Transport';
import { ExportDialog } from './ExportDialog';
import { loadFile, openFilePicker } from './files';
import { SAMPLES, fetchSample } from './samples';

export function App() {
  const track = useStore(s => s.track);
  const timeline = useStore(s => s.timeline);
  const status = useStore(s => s.status);
  const message = useStore(s => s.message);
  const loadGpx = useStore(s => s.loadGpx);
  const [dragging, setDragging] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [, force] = useState(0);

  useEffect(() => {
    restorePrefs();
    loadFonts().then(() => force(x => x + 1));   // overlays redraw once bundled fonts are ready
  }, []);

  return (
    <div
      className="shell"
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={e => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) loadFile(f); }}
    >
      <header className="topbar">
        <div className="brand">
          <svg viewBox="0 0 1024 1024" width="26" height="26" aria-hidden style={{ borderRadius: 6, overflow: 'hidden' }}>
            <rect width="1024" height="1024" fill="#FFFFFF" />
            <circle cx="694" cy="512" r="130" fill="var(--accent, #FF5A1F)" />
            <g fill="none" stroke="var(--accent, #FF5A1F)" strokeWidth="60" strokeLinecap="round">
              <path d="M424 512H229" opacity="0.9" />
              <path d="M471 363H304" opacity="0.6" />
              <path d="M471 661H304" opacity="0.6" />
            </g>
          </svg>
          <span>GPX Flyover</span>
        </div>
        <div className="topbar-mid">
          {track && <span className="file-pill" title={track.name}>{track.name}</span>}
          {status === 'loading' && <span className="muted">{message}</span>}
          {status === 'ready' && message && <span className="error small">{message}</span>}
        </div>
        <div className="topbar-actions">
          <select className="btn ghost" value="" aria-label="Load a sample"
            onChange={async e => { const s = SAMPLES.find(x => x.file === e.target.value); if (s) loadGpx(s.file, await fetchSample(s)); }}>
            <option value="" disabled>Samples</option>
            {(['Personal', 'Trail & coast'] as const).map(g => (
              <optgroup key={g} label={g}>
                {SAMPLES.filter(s => s.group === g).map(s => <option key={s.file} value={s.file}>{s.title}</option>)}
              </optgroup>
            ))}
          </select>
          <button className="btn ghost" onClick={openFilePicker}>Open GPX</button>
          <button className="btn primary" disabled={!timeline} onClick={() => setExportOpen(true)}>Export</button>
        </div>
      </header>

      <main className="workspace">
        <div className="viewer">
          <Stage />
          <Transport />
        </div>
        <Sidebar />
      </main>

      {exportOpen && timeline && <ExportDialog onClose={() => setExportOpen(false)} />}
      {dragging && <div className="drop">Drop GPX to load</div>}
    </div>
  );
}
