import * as Comlink from 'comlink';
import type { TrackWorkerApi } from './track.worker';

let api: Comlink.Remote<TrackWorkerApi> | null = null;
export function trackWorker() {
  if (!api) {
    const w = new Worker(new URL('./track.worker.ts', import.meta.url), { type: 'module' });
    api = Comlink.wrap<TrackWorkerApi>(w);
  }
  return api;
}
