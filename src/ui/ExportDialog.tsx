import { useEffect, useRef, useState } from 'react';
import { getPreviewMap } from '../core/map/previewMap';
import { exportVideo, type ExportProgress } from '../core/export/encode';
import { MAP_CSS_SCALE, OUTPUT_SIZES } from '../core/overlays/schema';
import { providerById } from '../core/dem/sources';
import { loadFonts } from '../core/overlays/render';
import { useStore } from '../state/store';

type Quality = 'full' | 'quick';
type Phase = { kind: 'setup' } | { kind: 'running'; p: ExportProgress; started: number }
  | { kind: 'done'; url: string; bytes: number; ms: number } | { kind: 'error'; message: string };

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
  const abortRef = useRef<AbortController | null>(null);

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
      const url = URL.createObjectURL(new Blob([buf], { type: 'video/mp4' }));
      setPhase({ kind: 'done', url, bytes: buf.byteLength, ms: performance.now() - started });
    } catch (e) {
      if ((e as Error).name === 'AbortError') setPhase({ kind: 'setup' });
      else setPhase({ kind: 'error', message: (e as Error).message });
    } finally {
      map?.setPixelRatio(prevRatio);
      setExporting(false);
    }
  };

  const fileName = `${(layout.title.text || track.name).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'flyover'}-${layout.aspect.replace(':', 'x')}.mp4`;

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
            <p className="hint">Keep this tab in front while exporting. Tiles are pre-loaded first, then every frame is rendered exactly.</p>
            <button className="btn primary lg block" onClick={start}>Start export</button>
          </>
        )}

        {phase.kind === 'running' && (
          <>
            <div className="progress"><i style={{ width: `${Math.round(phase.p.progress * 100)}%` }} /></div>
            <div className="progress-meta">
              <span>{phase.p.phase === 'warmup' ? 'Loading map tiles…' : phase.p.phase === 'encoding' ? `Rendering frame ${phase.p.frame} / ${phase.p.total}` : 'Finalizing…'}</span>
              <span>{Math.round(phase.p.progress * 100)}%{eta && ` · ${eta}`}</span>
            </div>
            <button className="btn ghost block" onClick={() => abortRef.current?.abort()}>Cancel</button>
          </>
        )}

        {phase.kind === 'done' && (
          <>
            <video className="result" src={phase.url} controls autoPlay loop muted playsInline
              style={{ aspectRatio: `${W} / ${H}` }} />
            <ul className="facts">
              <li><span>File</span><b>{(phase.bytes / 1e6).toFixed(1)} MB · {W}×{H}</b></li>
              <li><span>Export time</span><b>{(phase.ms / 1000).toFixed(1)} s</b></li>
            </ul>
            <div className="row">
              <a className="btn primary lg block" href={phase.url} download={fileName}>Download MP4</a>
              <button className="btn ghost lg" onClick={() => setPhase({ kind: 'setup' })}>Again</button>
            </div>
          </>
        )}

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
