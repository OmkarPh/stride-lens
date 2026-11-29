import type { Map } from 'maplibre-gl';
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo } from 'mediabunny';
import type { Timeline, Track } from '../types';
import type { Layout } from '../overlays/schema';
import { applyFrame } from '../map/applyFrame';
import { projectRunnerDot } from '../map/route';
import { drawOverlays, type DrawOptions, type ProfileCache } from '../overlays/render';

/** Resolves once all tiles are loaded and drawn, or after a timeout so export never hangs (D9). */
export function waitForIdle(map: Map, timeoutMs = 10_000): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, timeoutMs);        // never hang forever on a missing tile
    map.once('idle', () => { clearTimeout(timer); resolve(); });
    map.triggerRepaint();
  });
}

export interface ExportProgress { phase: 'warmup' | 'encoding' | 'finalizing'; progress: number; frame: number; total: number }

/** Frame-exact export of a precomputed timeline using the (reused) preview map. See D1, D9, B12. */
export async function exportVideo(args: {
  map: Map; timeline: Timeline; layout: Layout; track: Track; W: number; H: number;
  bitrate: number; draw: DrawOptions; signal: AbortSignal; onProgress: (p: ExportProgress) => void;
}): Promise<ArrayBuffer> {
  const { map, timeline, layout, track, W, H, signal, onProgress } = args;
  if (!(await canEncodeVideo('avc', { width: W, height: H, bitrate: args.bitrate }))) {
    throw new Error('This browser cannot encode H.264 video at this size.');
  }
  const { fps, frames } = timeline;
  const total = frames.length;

  // Warm-up: visit every 15th frame so tiles are cached before the real pass (first 20% of the bar). D9
  const warm = frames.filter((_, i) => i % 15 === 0);
  const tWarm = performance.now();
  for (let i = 0; i < warm.length; i++) {
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    applyFrame(map, warm[i]);
    await waitForIdle(map);
    onProgress({ phase: 'warmup', progress: 0.2 * (i + 1) / warm.length, frame: i, total: warm.length });
  }

  if (import.meta.env.DEV) console.info('[export] warm-up', Math.round(performance.now() - tWarm), 'ms for', warm.length, 'frames');
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const ctx = out.getContext('2d')!;
  const overlay = document.createElement('canvas');
  overlay.width = W; overlay.height = H;
  const octx = overlay.getContext('2d')!;
  const cache: { current?: ProfileCache } = {};

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const video = new CanvasSource(out, { codec: 'avc', bitrate: args.bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: fps });
  await output.start();

  const timing = { idle: 0, draw: 0, encode: 0 };
  try {
    for (let f = 0; f < total; f++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      let t = performance.now();
      applyFrame(map, frames[f]);
      await waitForIdle(map);                                  // all tiles loaded and drawn
      timing.idle += performance.now() - t; t = performance.now();
      ctx.drawImage(map.getCanvas(), 0, 0, W, H);
      drawOverlays(octx, layout, frames[f], track, W, H, cache, {
        ...args.draw,
        runnerDot: projectRunnerDot(map, frames[f]),
      });
      ctx.drawImage(overlay, 0, 0);
      timing.draw += performance.now() - t; t = performance.now();
      await video.add(f / fps, 1 / fps);
      timing.encode += performance.now() - t;
      if (f % 5 === 0 || f === total - 1) onProgress({ phase: 'encoding', progress: 0.2 + 0.78 * (f + 1) / total, frame: f + 1, total });
    }
    if (import.meta.env.DEV) console.info('[export] ms/frame', Object.fromEntries(Object.entries(timing).map(([k, v]) => [k, +(v / total).toFixed(1)])));
    onProgress({ phase: 'finalizing', progress: 0.99, frame: total, total });
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  }
  return output.target.buffer!;
}
