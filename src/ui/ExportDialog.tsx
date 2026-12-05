import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { getPreviewMap } from '../core/map/previewMap';
import { exportVideo, type ExportProgress } from '../core/export/encode';
import { downloadVideoBlob, shareVideoBlob } from '../core/export/videoActions';
import { MAP_CSS_SCALE, OUTPUT_SIZES } from '../core/overlays/schema';
import { providerById } from '../core/dem/sources';
import { loadFonts } from '../core/overlays/render';
import { useActivitiesStore } from '../state/activitiesStore';
import { useVideoLibraryStore } from '../state/videoLibraryStore';
import { useStore } from '../state/store';
import { ExportProgressAnimation } from './ExportAnimations';

type Quality = 'full' | 'quick';
type Phase = { kind: 'setup' } | { kind: 'running'; p: ExportProgress; started: number }
  | { kind: 'done'; url: string; blob: Blob; bytes: number; ms: number; savedId: string | null }
  | { kind: 'error'; message: string };

const PRESETS: Record<Quality, { label: string; scale: number; mbps: number }> = {
  full: { label: 'Full HD', scale: 1, mbps: 10 },
  quick: { label: 'Quick 720p', scale: 2 / 3, mbps: 5 },
};

const even = (n: number) => Math.round(n / 2) * 2;

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const layout = useStore(s => s.layout);
  const track = useStore(s => s.track)!;
  const timeline = useStore(s => s.timeline)!;
  const settings = useStore(s => s.settings);
  const setExporting = useStore(s => s.setExporting);
  const [quality, setQuality] = useState<Quality>('full');
  const [phase, setPhase] = useState<Phase>({ kind: 'setup' });
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const videos = useVideoLibraryStore(s => s.videos);
  const toggleBookmark = useVideoLibraryStore(s => s.toggleBookmark);
  const saveGeneratedVideo = useVideoLibraryStore(s => s.saveGeneratedVideo);

  const base = OUTPUT_SIZES[layout.aspect];
  const preset = PRESETS[quality];
  const W = even(base.w * preset.scale), H = even(base.h * preset.scale);
  const seconds = timeline.frames.length / timeline.fps;
  const estMB = (preset.mbps * seconds) / 8;

  useEffect(() => () => {
    abortRef.current?.abort();
    setExporting(false);
  }, [setExporting]);

  useEffect(() => () => { if (phase.kind === 'done') URL.revokeObjectURL(phase.url); }, [phase]);

  const start = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    setExporting(true);
    const started = performance.now();
    setPhase({ kind: 'running', p: { phase: 'warmup', progress: 0, frame: 0, total: 1 }, started });
    const map = getPreviewMap();
    const prevRatio = map?.getPixelRatio() ?? 1;
    try {
      if (!map) throw new Error('Map is not ready yet.');
      await loadFonts();
      // The preview map is already output-sized in CSS pixels (scaled down on screen) and has a warm
      // tile cache, so export just raises its pixel ratio to the output resolution. See D7, D9.
      map.setPixelRatio(preset.scale / MAP_CSS_SCALE);
      const buf = await exportVideo({
        map, timeline, layout, track, W, H, bitrate: preset.mbps * 1e6, signal: ac.signal,
        draw: { satellite: settings.style === 'satellite', plannedTime: !track.hasTime,
                terrain: providerById(useStore.getState().loadInfo?.dem.provider ?? 'mapterhorn').attribution },
        onProgress: p => setPhase({ kind: 'running', p, started }),
      });
      const blob = new Blob([buf], { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);
      const activeActivityId = useActivitiesStore.getState().activeActivityId;
      const savedMeta = await saveGeneratedVideo({
        activityId: activeActivityId,
        activityName: layout.title.text || track.name,
        fileName,
        width: W,
        height: H,
        durationSec: seconds,
        blob,
      }).catch(() => null);
      setPhase({ kind: 'done', url, blob, bytes: buf.byteLength, ms: performance.now() - started, savedId: savedMeta?.id ?? null });
    } catch (e) {
      if ((e as Error).name === 'AbortError') setPhase({ kind: 'setup' });
      else setPhase({ kind: 'error', message: (e as Error).message });
    } finally {
      map?.setPixelRatio(prevRatio);
      setExporting(false);
    }
  };

  const fileName = `${(layout.title.text || track.name).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'flyover'}-${layout.aspect.replace(':', 'x')}.mp4`;

  const isNative = Capacitor.isNativePlatform();
  const isAndroidNative = isNative && Capacitor.getPlatform() === 'android';
  const stayOnScreenNote = !isNative
    ? 'Do not switch tabs or apps while exporting — backgrounding on iOS or web may pause or stop the export.'
    : isAndroidNative
      ? 'Please stay on this screen while exporting — running in the background may slow down the export.'
      : 'Please stay on this screen while exporting.';

  let eta = '';
  if (phase.kind === 'running' && phase.p.progress > 0.05) {
    const el = (performance.now() - phase.started) / 1000;
    const rem = el / phase.p.progress * (1 - phase.p.progress);
    eta = rem > 60 ? `about ${Math.ceil(rem / 60)} min left` : `about ${Math.ceil(rem)} s left`;
  }

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header>
          <h2 id="export-title">Export video</h2>
          {phase.kind !== 'running' && <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>}
        </header>

        {phase.kind === 'setup' && (
          <>
            <div className="presets">
              {(Object.keys(PRESETS) as Quality[]).map(q => {
                const b = OUTPUT_SIZES[layout.aspect], s = PRESETS[q].scale;
                return (
                  <button key={q} className={`preset ${quality === q ? 'on' : ''}`} onClick={() => setQuality(q)}>
                    <b>{PRESETS[q].label}</b>
                    <span>{even(b.w * s)} × {even(b.h * s)} · 30 fps</span>
                  </button>
                );
              })}
            </div>
            <ul className="facts">
              <li><span>Length</span><b>{seconds.toFixed(0)} s · {layout.aspect}</b></li>
              <li><span>Estimated size</span><b>~{estMB.toFixed(0)} MB MP4 (H.264)</b></li>
            </ul>
            <p className="hint">{stayOnScreenNote} Tiles are pre-loaded first, then every frame is rendered exactly.</p>
            <button className="btn primary lg block" onClick={start}>Start export</button>
          </>
        )}

        {phase.kind === 'running' && (
          <>
            <ExportProgressAnimation />
            <div className="progress"><i style={{ width: `${Math.round(phase.p.progress * 100)}%` }} /></div>
            <div className="progress-meta">
              <span>
                {phase.p.paused
                  ? 'Paused in background — resuming…'
                  : phase.p.phase === 'warmup'
                    ? 'Loading map tiles…'
                    : phase.p.phase === 'encoding'
                      ? `Rendering frame ${phase.p.frame} / ${phase.p.total}`
                      : 'Finalizing…'}
              </span>
              <span>{Math.round(phase.p.progress * 100)}%{eta && ` · ${eta}`}</span>
            </div>
            <p className="export-stay-note" role="status">{stayOnScreenNote}</p>
            <button className="btn ghost block" onClick={() => abortRef.current?.abort()}>Cancel</button>
          </>
        )}

        {phase.kind === 'done' && (() => {
          const isBookmarked = Boolean(phase.savedId && videos.find(v => v.id === phase.savedId)?.bookmarked);
          return (
            <>
              <video className="result" src={phase.url} controls autoPlay loop muted playsInline
                style={{ aspectRatio: `${W} / ${H}` }} />
              <ul className="facts">
                <li><span>File</span><b>{(phase.bytes / 1e6).toFixed(1)} MB · {W}×{H}</b></li>
                <li><span>Export time</span><b>{(phase.ms / 1000).toFixed(1)} s</b></li>
              </ul>
              {phase.savedId && (
                <button
                  type="button"
                  className="btn ghost block"
                  data-testid="export-bookmark-btn"
                  style={{
                    marginBottom: 8,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    borderColor: isBookmarked ? 'rgba(255, 90, 31, 0.55)' : undefined,
                    color: isBookmarked ? '#ff5a1f' : undefined,
                  }}
                  onClick={async () => {
                    if (!phase.savedId) return;
                    const next = await toggleBookmark(phase.savedId);
                    setActionStatus(next ? 'Bookmarked permanently in Saved Videos' : 'Removed bookmark (kept in recent cache)');
                  }}
                >
                  <svg viewBox="0 0 24 24" width="15" height="15" fill={isBookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                  </svg>
                  <span>{isBookmarked ? 'Bookmarked' : 'Bookmark Video'}</span>
                </button>
              )}
              {actionStatus && (
                <p style={{ fontSize: 11, color: '#2ed47a', margin: '0 0 8px', textAlign: 'center', fontWeight: 600 }}>
                  {actionStatus}
                </p>
              )}
              <div className="row" style={{ gap: 10 }}>
                <button
                  type="button"
                  className="btn ghost lg"
                  data-testid="export-download-btn"
                  style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                  onClick={async () => {
                    try {
                      const res = await downloadVideoBlob(phase.blob, fileName);
                      setActionStatus(res.message);
                    } catch (e) {
                      setActionStatus((e as Error).message || 'Download failed');
                    }
                  }}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  className="btn primary lg block"
                  data-testid="export-share-btn"
                  style={{
                    flex: 1.3,
                    background: '#FF5A1F',
                    borderColor: '#FF5A1F',
                    color: '#FFFFFF',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 7,
                  }}
                  onClick={async () => {
                    try {
                      const res = await shareVideoBlob(phase.blob, fileName, layout.title.text || track.name);
                      setActionStatus(res.message);
                    } catch (e) {
                      if ((e as Error).name !== 'AbortError') {
                        setActionStatus((e as Error).message || 'Could not share video');
                      }
                    }
                  }}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <circle cx="18" cy="5" r="3" />
                    <circle cx="6" cy="12" r="3" />
                    <circle cx="18" cy="19" r="3" />
                    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                  </svg>
                  <span>Share</span>
                </button>
              </div>
            </>
          );
        })()}

        {phase.kind === 'error' && (
          <>
            <p className="error">{phase.message}</p>
            <button className="btn ghost block" onClick={() => setPhase({ kind: 'setup' })}>Back</button>
          </>
        )}
      </div>
    </div>
  );
}
