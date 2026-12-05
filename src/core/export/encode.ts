import type { Map } from 'maplibre-gl';
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo } from 'mediabunny';
import type { Timeline, Track } from '../types';
import type { Layout } from '../overlays/schema';
import { applyFrame } from '../map/applyFrame';
import { projectRunnerDot } from '../map/route';
import { drawOverlays, type DrawOptions, type ProfileCache } from '../overlays/render';

/** Resolves once all tiles are loaded and drawn, or after a timeout so export never hangs (D9). */
export function waitForIdle(map: Map, timeoutMs = 10_000, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new DOMException('Export cancelled', 'AbortError'));
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      map.off('idle', onIdle);
      signal?.removeEventListener('abort', onAbort);
    };
    const onIdle = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Export cancelled', 'AbortError'));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    }, timeoutMs);        // never hang forever on a missing tile
    map.on('idle', onIdle);
    signal?.addEventListener('abort', onAbort, { once: true });
    map.triggerRepaint();
  });
}

function waitUntilVisible(signal: AbortSignal, onPaused?: () => void): Promise<boolean> {
  if (signal.aborted) return Promise.reject(new DOMException('Export cancelled', 'AbortError'));
  if (typeof document === 'undefined' || !document.hidden) return Promise.resolve(false);
  onPaused?.();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      document.removeEventListener('visibilitychange', onVis);
      signal.removeEventListener('abort', onAbort);
    };
    const onVis = () => {
      if (!document.hidden) {
        cleanup();
        setTimeout(() => resolve(true), 150);
      }
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Export cancelled', 'AbortError'));
    };
    document.addEventListener('visibilitychange', onVis);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function raceAbortAndVisibleTimeout<T>(
  promise: Promise<T>,
  visibleTimeoutMs: number,
  signal: AbortSignal,
  timeoutMessage: string,
): Promise<T> {
  if (signal.aborted) return Promise.reject(new DOMException('Export cancelled', 'AbortError'));
  return new Promise((resolve, reject) => {
    let settled = false;
    let visibleElapsedMs = 0;
    let lastTick = performance.now();

    const cleanup = () => {
      clearInterval(watchdog);
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Export cancelled', 'AbortError'));
    };

    const watchdog = setInterval(() => {
      const now = performance.now();
      const isHidden = typeof document !== 'undefined' && document.hidden;
      if (!isHidden) {
        visibleElapsedMs += now - lastTick;
        if (visibleElapsedMs >= visibleTimeoutMs && !settled) {
          settled = true;
          cleanup();
          reject(new Error(timeoutMessage));
        }
      }
      lastTick = now;
    }, 500);

    signal.addEventListener('abort', onAbort, { once: true });

    promise.then(
      val => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(val);
      },
      err => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      },
    );
  });
}

export interface ExportProgress {
  phase: 'warmup' | 'encoding' | 'finalizing';
  progress: number;
  frame: number;
  total: number;
  paused?: boolean;
}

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

  const canvas = map.getCanvas();
  let webglContextLost = false;
  const onContextLost = () => { webglContextLost = true; };
  const onContextRestored = () => { webglContextLost = false; map.triggerRepaint(); };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const ensureGraphicsReady = async () => {
    if (!webglContextLost) return;
    // Wait briefly in case the browser restores WebGL right after returning to foreground.
    const deadline = performance.now() + 3_000;
    while (webglContextLost && performance.now() < deadline) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      await new Promise(r => setTimeout(r, 150));
    }
    if (webglContextLost) {
      throw new Error('Graphics context was lost while the app was in the background. Please try exporting again without switching apps.');
    }
  };

  try {
    // Warm-up: visit every 15th frame so tiles are cached before the real pass (first 20% of the bar). D9
    const warm = frames.filter((_, i) => i % 15 === 0);
    const tWarm = performance.now();
    for (let i = 0; i < warm.length; i++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      const resumed = await waitUntilVisible(signal, () =>
        onProgress({ phase: 'warmup', progress: 0.2 * i / Math.max(1, warm.length), frame: i, total: warm.length, paused: true }),
      );
      if (resumed) map.triggerRepaint();
      await ensureGraphicsReady();
      applyFrame(map, warm[i]);
      await waitForIdle(map, 10_000, signal);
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
    await raceAbortAndVisibleTimeout(
      output.start(),
      12_000,
      signal,
      'Video encoder failed to start. Please try exporting again.',
    );

    const timing = { idle: 0, draw: 0, encode: 0 };
    const encoderStallMsg = 'Video encoding stalled after switching apps or backgrounding. Please try exporting again and keep this screen open.';
    try {
      for (let f = 0; f < total; f++) {
        if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
        const resumed = await waitUntilVisible(signal, () =>
          onProgress({ phase: 'encoding', progress: 0.2 + 0.78 * f / total, frame: f, total, paused: true }),
        );
        if (resumed) map.triggerRepaint();
        await ensureGraphicsReady();
        let t = performance.now();
        applyFrame(map, frames[f]);
        await waitForIdle(map, 10_000, signal);                                  // all tiles loaded and drawn
        await ensureGraphicsReady();
        timing.idle += performance.now() - t; t = performance.now();
        ctx.drawImage(canvas, 0, 0, W, H);
        drawOverlays(octx, layout, frames[f], track, W, H, cache, {
          ...args.draw,
          runnerDot: projectRunnerDot(map, frames[f]),
        });
        ctx.drawImage(overlay, 0, 0);
        timing.draw += performance.now() - t; t = performance.now();
        await raceAbortAndVisibleTimeout(video.add(f / fps, 1 / fps), 15_000, signal, encoderStallMsg);
        timing.encode += performance.now() - t;
        if (f % 5 === 0 || f === total - 1) onProgress({ phase: 'encoding', progress: 0.2 + 0.78 * (f + 1) / total, frame: f + 1, total });
      }
      if (import.meta.env.DEV) console.info('[export] ms/frame', Object.fromEntries(Object.entries(timing).map(([k, v]) => [k, +(v / total).toFixed(1)])));
      onProgress({ phase: 'finalizing', progress: 0.99, frame: total, total });
      await raceAbortAndVisibleTimeout(output.finalize(), 30_000, signal, encoderStallMsg);
    } catch (e) {
      await Promise.race([output.cancel().catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
      throw e;
    }
    return output.target.buffer!;
  } finally {
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
  }
}
