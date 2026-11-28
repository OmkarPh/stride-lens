import { useEffect } from 'react';
import { FPS, useStore } from '../state/store';

const t = (f: number) => { const s = Math.floor(f / FPS); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function Transport() {
  const timeline = useStore(s => s.timeline);
  const frame = useStore(s => s.frame);
  const playing = useStore(s => s.playing);
  const setPlaying = useStore(s => s.setPlaying);
  const setFrame = useStore(s => s.setFrame);
  const total = timeline?.frames.length ?? 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
      const st = useStore.getState();
      if (!st.timeline || st.exporting) return;
      if (e.code === 'Space') { e.preventDefault(); st.setPlaying(!st.playing); }
      if (e.code === 'ArrowRight') st.setFrame(Math.min(st.timeline.frames.length - 1, st.frame + FPS));
      if (e.code === 'ArrowLeft') st.setFrame(Math.max(0, st.frame - FPS));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pct = total > 1 ? (frame / (total - 1)) * 100 : 0;
  const introPct = timeline && total > 1 ? (timeline.introFrames / (total - 1)) * 100 : 0;
  const outroPct = timeline && total > 1 ? (timeline.outroFrames / (total - 1)) * 100 : 0;

  return (
    <div className="transport" aria-disabled={!timeline}>
      <button className="play" disabled={!timeline} onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause' : 'Play'}>
        {playing
          ? <svg viewBox="0 0 24 24" width="20" height="20"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>
          : <svg viewBox="0 0 24 24" width="20" height="20"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor"/></svg>}
      </button>
      <span className="time">{t(frame)}</span>
      <div className="scrub-wrap">
        <div className="scrub-zones" aria-hidden>
          <span style={{ width: `${introPct}%` }} />
          <span style={{ flex: 1 }} />
          <span style={{ width: `${outroPct}%` }} />
        </div>
        <input className="scrub" type="range" min={0} max={Math.max(0, total - 1)} step={1} value={frame}
          disabled={!timeline} style={{ '--pct': `${pct}%` } as React.CSSProperties}
          onChange={e => { setPlaying(false); setFrame(Number(e.target.value)); }} />
      </div>
      <span className="time muted">{t(Math.max(0, total - 1))}</span>
    </div>
  );
}
