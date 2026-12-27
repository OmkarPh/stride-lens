import { useRef, useState } from 'react';
import { DEFAULT_SETTINGS, useStore } from '../../state/store';
import { DEFAULT_LAYOUT } from '../../core/overlays/schema';
import { useActivitiesStore } from '../../state/activitiesStore';
import { Stage } from '../Stage';
import { Sidebar } from '../Sidebar';
import { Transport } from '../Transport';
import { SAMPLES, fetchSample, type Sample } from '../samples';
import { BottomSheet } from './BottomSheet';
import { BrandLogoIcon } from './BrandLogoIcon';
import { HeaderAccountButton } from './HeaderAccountButton';
import { TrimActivitySheet } from './TrimActivitySheet';
import type { MobileTab } from './TimelineTab';

interface Props {
  onNavigate: (tab: MobileTab) => void;
  onOpenExport: () => void;
}

function sampleBadge(sample: Sample): { icon: string; tag: string; bg: string; fg: string } {
  const d = `${sample.title} ${sample.detail}`.toLowerCase();
  if (d.includes('marine') || d.includes('coastal') || d.includes('sea')) {
    return { icon: '🏖️', tag: 'Beach & Coastal', bg: 'rgba(33,150,243,0.15)', fg: '#2196F3' };
  }
  if (d.includes('karjat') || d.includes('trail')) {
    return { icon: '⛰️', tag: 'Mountain Ridges', bg: 'rgba(46,212,122,0.15)', fg: '#2ed47a' };
  }
  if (d.includes('lonavla') || d.includes('walk')) {
    return { icon: '🌲', tag: 'Highland Cliffs', bg: 'rgba(255,193,7,0.15)', fg: '#ffc107' };
  }
  if (d.includes('diamond')) {
    return { icon: '🌋', tag: 'Volcanic Coast', bg: 'rgba(255,87,34,0.15)', fg: '#ff5722' };
  }
  return { icon: '🧗', tag: 'Alpine & Terrain', bg: 'rgba(156,39,176,0.15)', fg: '#ba68c8' };
}

export function FlyoverTab({ onNavigate, onOpenExport }: Props) {
  const track = useStore(s => s.track);
  const timeline = useStore(s => s.timeline);
  const status = useStore(s => s.status);
  const message = useStore(s => s.message);
  const settings = useStore(s => s.settings);
  const layout = useStore(s => s.layout);
  const setSettings = useStore(s => s.setSettings);
  const setLayout = useStore(s => s.setLayout);
  const loadGpx = useStore(s => s.loadGpx);
  const unloadTrack = useStore(s => s.unloadTrack);
  const flyoverSourceArrays = useStore(s => s.flyoverSourceArrays);
  const flyoverTrimRange = useStore(s => s.flyoverTrimRange);
  const trimFlyoverRange = useStore(s => s.trimFlyoverRange);
  const resetFlyoverTrim = useStore(s => s.resetFlyoverTrim);
  const setActiveActivityId = useActivitiesStore(s => s.setActiveActivityId);

  const [sampleOpen, setSampleOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [trimOpen, setTrimOpen] = useState(false);
  const [trimBusy, setTrimBusy] = useState(false);
  const studioScrollRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);

  const scrollToSettings = () => {
    studioScrollRef.current?.scrollBy({ top: 320, behavior: 'smooth' });
  };

  const handlePickSample = async (s: Sample) => {
    setSampleOpen(false);
    setActiveActivityId(null);
    const gpxText = await fetchSample(s);
    await loadGpx(s.file, gpxText, s.skipDem);
  };

  const handleUnload = () => {
    unloadTrack();
    setActiveActivityId(null);
  };

  if (!track && status !== 'loading') {
    return (
      <>
        <header className="m-header">
          <div className="m-brand-group">
            <BrandLogoIcon />
            <span>3D Flyover Studio</span>
          </div>
          <HeaderAccountButton />
        </header>

        <div className="m-scroll" style={{ justifyContent: 'center' }}>
          <div className="m-empty-card" data-testid="flyover-empty-card" style={{ marginTop: 0 }}>
            <div className="m-empty-icon">🎬</div>
            <h3>No Active Run Loaded</h3>
            <p>
              Select a run from your Timeline to generate a cinematic 3D flyover, or upload any GPX/FIT file directly.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', marginTop: 6 }}>
              <button className="m-btn-primary" onClick={() => onNavigate('timeline')}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', flexShrink: 0 }} aria-hidden>
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                <span>View Timeline Runs</span>
              </button>
              <button className="m-btn-outline" onClick={() => onNavigate('upload')}>
                <span>📁</span>
                <span>Upload GPX or FIT File</span>
              </button>
              <button
                className="m-btn-outline"
                style={{ borderStyle: 'dashed' }}
                onClick={() => setSampleOpen(true)}
              >
                <span>✨</span>
                <span>Load Sample Run by Terrain...</span>
              </button>
            </div>
            {status === 'error' && message && (
              <p style={{ color: 'var(--danger, #ff7a7a)', fontSize: 12 }}>{message}</p>
            )}
          </div>
        </div>

        <BottomSheet
          open={sampleOpen}
          onClose={() => setSampleOpen(false)}
          testId="sample-chooser-sheet"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <b style={{ fontSize: 16 }}>Choose a Sample Terrain</b>
              <p style={{ fontSize: 11, color: 'var(--muted)', margin: '2px 0 0' }}>
                Explore real GPS tracks across varied geography
              </p>
            </div>
            <button className="m-pill-btn" onClick={() => setSampleOpen(false)}>✕</button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {SAMPLES.map(s => {
              const b = sampleBadge(s);
              return (
                <button key={s.file} className="m-sample-pill" onClick={() => handlePickSample(s)}>
                  <div className="m-sample-icon" style={{ background: b.bg, color: b.fg }}>
                    {b.icon}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ fontSize: 13, display: 'block' }}>
                      {s.title}
                      <span className="m-sample-tag">{b.tag}</span>
                    </b>
                    <p style={{ fontSize: 11, color: 'var(--muted)', margin: '2px 0 0' }}>
                      {s.place} • {s.detail}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </BottomSheet>
      </>
    );
  }

  return (
    <div className="m-studio" data-testid="flyover-active-studio">
      <div className="m-studio-scroll" ref={studioScrollRef}>
        <div className="m-studio-stage-wrap">
          <button
            className="m-stage-overlay-btn left"
            data-testid="flyover-cam-overlay-btn"
            onClick={() => setSettings({ cameraMode: settings.cameraMode === 'cinematic' ? 'chase' : 'cinematic' })}
            title={`Switch camera (current: ${settings.cameraMode})`}
            aria-label={`Camera mode: ${settings.cameraMode}`}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M23 7l-7 5 7 5V7z" />
              <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
            </svg>
            <span>{settings.cameraMode === 'cinematic' ? 'Cinematic' : 'Chase'}</span>
          </button>

          <button
            className="m-stage-overlay-btn right"
            data-testid="flyover-unload-btn"
            onClick={handleUnload}
            title="Unload run"
          >
            ✕ Unload
          </button>
          <div className="viewer" style={{ position: 'relative', flex: 1 }}>
            <Stage />
            <div className="m-title-bar">
              <div className="m-title-input-wrap">
                <svg className="m-title-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                </svg>
                <input
                  type="text"
                  className="m-title-input"
                  data-testid="flyover-title-input"
                  placeholder={track?.name ?? 'Video title'}
                  value={layout.title.text}
                  maxLength={80}
                  aria-label="Video title"
                  onChange={e => {
                    const text = e.target.value;
                    setLayout({
                      title: {
                        ...layout.title,
                        text,
                        show: text.trim().length > 0 ? true : layout.title.show,
                      },
                    });
                  }}
                />
                {layout.title.text.length > 0 && (
                  <button
                    type="button"
                    className="m-title-clear"
                    aria-label="Clear video title"
                    onClick={() => setLayout({ title: { ...layout.title, text: '' } })}
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
            <Transport />
          </div>
        </div>

        <div className="m-studio-bar" style={{ display: 'flex', gap: 8 }}>
          {flyoverSourceArrays && flyoverSourceArrays.lon.length >= 2 && (
            <button
              type="button"
              className={`m-btn-outline${flyoverTrimRange ? ' m-trim-active-btn' : ''}`}
              data-testid="flyover-trim-btn"
              style={{ width: 'auto', flexShrink: 0, height: 40, padding: '0 12px', fontSize: 13 }}
              disabled={!timeline}
              onClick={() => setTrimOpen(true)}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="6" cy="6" r="3" />
                <circle cx="6" cy="18" r="3" />
                <line x1="20" y1="4" x2="8.12" y2="15.88" />
                <line x1="14.47" y1="14.48" x2="20" y2="20" />
                <line x1="8.12" y1="8.12" x2="12" y2="12" />
              </svg>
              <span>{flyoverTrimRange ? 'Trimmed' : 'Trim'}</span>
            </button>
          )}
          <button
            className="m-btn-primary"
            style={{ flex: 1, width: 'auto', height: 40, fontSize: 13 }}
            disabled={!timeline}
            onClick={onOpenExport}
          >
            Export MP4 🚀
          </button>
        </div>

        <TrimActivitySheet
          open={trimOpen}
          onClose={() => !trimBusy && setTrimOpen(false)}
          arrays={flyoverSourceArrays}
          initialRange={flyoverTrimRange}
          title="Trim Flyover (Temporary)"
          subtitle="Crop the 3D flyover without modifying your saved run."
          confirmLabel="Apply to Flyover"
          busy={trimBusy}
          onConfirm={async (startIdx, endIdx) => {
            setTrimBusy(true);
            try {
              await trimFlyoverRange(startIdx, endIdx);
              setTrimOpen(false);
            } finally {
              setTrimBusy(false);
            }
          }}
          onReset={flyoverTrimRange ? async () => {
            setTrimBusy(true);
            try {
              await resetFlyoverTrim();
              setTrimOpen(false);
            } finally {
              setTrimBusy(false);
            }
          } : undefined}
        />

        <button
          className="m-studio-expand-tab"
          data-testid="flyover-more-settings-btn"
          onClick={scrollToSettings}
          aria-label="Scroll to Studio Settings"
        >
          <span className="m-expand-pill" />
          <span className="m-expand-hint">
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" />
              <line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" />
              <line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" />
              <line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" />
            </svg>
            <span>Map, overlays &amp; style</span>
          </span>
        </button>

        <div
          ref={settingsRef}
          className="m-flyover-inline-settings"
          data-testid="flyover-settings-panel"
        >
          <Sidebar />
          <div style={{ padding: '16px 18px 8px', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
            <button
              className="m-btn-outline"
              data-testid="flyover-reset-prefs-btn"
              style={{ borderColor: 'rgba(255,122,122,0.45)', color: '#ff7a7a' }}
              onClick={() => setConfirmResetOpen(true)}
            >
              ↺ Reset to Defaults
            </button>
            <span style={{ fontSize: 11, color: 'var(--muted)', textAlign: 'center' }}>
              Your preferences are saved automatically
            </span>
          </div>
        </div>
      </div>

      <BottomSheet
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        testId="confirm-flyover-reset-sheet"
      >
        <b style={{ fontSize: 16, color: '#ff7a7a' }}>↺ Reset Studio Settings?</b>
        <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
          Restore all 3D Flyover Studio camera, map, and overlay preferences to their defaults?
        </p>
        <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
          <button className="m-btn-outline" style={{ flex: 1 }} onClick={() => setConfirmResetOpen(false)}>
            Cancel
          </button>
          <button
            className="m-btn-primary"
            data-testid="confirm-flyover-reset-btn"
            style={{
              flex: 1,
              background: 'linear-gradient(135deg, #e53935, #ff5252)',
              boxShadow: '0 4px 14px rgba(229, 57, 53, 0.32)',
            }}
            onClick={() => {
              setSettings(DEFAULT_SETTINGS);
              setLayout({ ...DEFAULT_LAYOUT, profileUserOverride: undefined });
              setConfirmResetOpen(false);
            }}
          >
            Reset
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
