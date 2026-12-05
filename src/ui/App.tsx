import { useEffect, useState } from 'react';
import { restorePrefs, useStore } from '../state/store';
import { loadFonts } from '../core/overlays/render';
import { Stage } from './Stage';
import { Sidebar } from './Sidebar';
import { Transport } from './Transport';
import { ExportDialog } from './ExportDialog';
import { loadFile, openFilePicker } from './files';
import { SAMPLES, fetchSample } from './samples';
import { MobileShell } from './mobile/MobileShell';
import { useIsMobile } from './mobile/useIsMobile';

export function App() {
  const isMobile = useIsMobile(768);
  const track = useStore(s => s.track);
  const timeline = useStore(s => s.timeline);
  const status = useStore(s => s.status);
  const message = useStore(s => s.message);
  const loadGpx = useStore(s => s.loadGpx);
  const setTheme = useStore(s => s.setTheme);
  const [dragging, setDragging] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [, force] = useState(0);

  const [isDark, setIsDark] = useState(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.getAttribute('data-theme') !== 'light';
    }
    return true;
  });

  useEffect(() => {
    restorePrefs();
    loadFonts().then(() => force(x => x + 1));   // overlays redraw once bundled fonts are ready
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.getAttribute('data-theme') !== 'light');
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  const toggleTheme = () => {
    setTheme(isDark ? 'light' : 'dark');
  };

  if (isMobile) {
    return <MobileShell />;
  }

  return (
    <div
      className="shell"
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={e => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) loadFile(f); }}
    >
      <header className="topbar">
        <div className="brand">
          <svg
            viewBox="0 0 1024 1024"
            width="26"
            height="26"
            aria-hidden
            style={{
              borderRadius: 6,
              overflow: 'hidden',
              border: '1px solid var(--line)',
              boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
              flexShrink: 0,
            }}
          >
            <rect width="1024" height="1024" fill="#FFFFFF" />
            <circle cx="694" cy="512" r="130" fill="var(--accent, #FF5A1F)" />
            <g fill="none" stroke="var(--accent, #FF5A1F)" strokeWidth="60" strokeLinecap="round">
              <path d="M424 512H229" opacity="0.9" />
              <path d="M471 363H304" opacity="0.6" />
              <path d="M471 661H304" opacity="0.6" />
            </g>
          </svg>
          <span>Stride Lens</span>
        </div>
        <div className="topbar-mid">
          {track && <span className="file-pill" title={track.name}>{track.name}</span>}
          {status === 'loading' && <span className="muted">{message}</span>}
          {status === 'ready' && message && <span className="error small">{message}</span>}
        </div>
        <div className="topbar-actions">
          <select className="btn ghost" value="" aria-label="Load a sample"
            onChange={async e => { const s = SAMPLES.find(x => x.file === e.target.value); if (s) loadGpx(s.file, await fetchSample(s), s.skipDem); }}>
            <option value="" disabled>Samples</option>
            {(['Personal', 'Trail & coast'] as const).map(g => (
              <optgroup key={g} label={g}>
                {SAMPLES.filter(s => s.group === g).map(s => <option key={s.file} value={s.file}>{s.title}</option>)}
              </optgroup>
            ))}
          </select>
          <button className="btn ghost" onClick={openFilePicker}>Open GPX</button>
          <button
            className="icon-btn"
            onClick={toggleTheme}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label="Toggle color theme"
          >
            {isDark ? (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" />
                <line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" />
                <line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>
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
