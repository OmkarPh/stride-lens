// Holds the Track and DEM sampler; parsing stays on the main thread (DOMParser). See D18.
import * as Comlink from 'comlink';
import { buildTrack, type RawArrays } from '../core/track/pipeline';
import { createDemSampler, type DemSampler } from '../core/dem/sampler';
import { AWS_TERRAIN, chooseDem, providerById, type DemChoice } from '../core/dem/sources';
import { buildTimeline, type PlanSettings } from '../core/timeline/build';
import type { Track } from '../core/types';
import { haversine } from '../core/util/geo';

let dem: DemSampler | null = null;
let track: Track | null = null;

const api = {
  async load(raw: RawArrays, plannedPaceSecPerKm: number, skipDem?: boolean) {
    const t0 = performance.now();
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (let i = 0; i < raw.lon.length; i++) {
      if (!Number.isFinite(raw.lon[i])) continue;
      w = Math.min(w, raw.lon[i]); e = Math.max(e, raw.lon[i]);
      s = Math.min(s, raw.lat[i]); n = Math.max(n, raw.lat[i]);
    }
    // DEM covers the route plus room for the camera behind it
    const diag = haversine(w, s, e, n);
    // Mapterhorn if reachable (with the best zoom available for this area), else AWS (D23)
    let demChoice: DemChoice = await chooseDem([w, s, e, n]);
    const pad = Math.min(6000, 1500 + diag * 0.4);
    dem = await createDemSampler(providerById(demChoice.provider), [w, s, e, n], pad);
    if (dem.tiles === 0 && demChoice.provider !== 'aws') {
      demChoice = { provider: 'aws', maxzoom: AWS_TERRAIN.baseMaxZoom };
      dem = await createDemSampler(AWS_TERRAIN, [w, s, e, n], pad);
    }
    const sample = (lon: number, lat: number) => dem!.sample(lon, lat);
    track = buildTrack(raw, { plannedPaceSecPerKm, sampleDem: skipDem ? undefined : sample });
    return { track, ms: performance.now() - t0, demZoom: dem.zoom, demTiles: dem.tiles, dem: demChoice };
  },
  plan(settings: PlanSettings) {
    if (!track) throw new Error('No track loaded');
    const d = dem;
    return buildTimeline(track, settings, d ? (lon, lat) => d.sample(lon, lat) : null);
  },
};
export type TrackWorkerApi = typeof api;
Comlink.expose(api);
