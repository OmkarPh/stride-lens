import type { FrameState, Timeline, Track } from '../types';
import { at, clamp, easeInOutCubic, fractionalIndex, localProjection } from '../util/geo';
import { movingAverage, runningMax, unwrap, zeroPhaseExp } from '../track/smooth';
import { displaySpeed } from '../track/pipeline';

/** Line-of-sight lift: clearance over the (exaggerated) ground in metres, which route points must stay
 *  visible (metres ahead of the dot), and how far from the point the full margin applies (fraction). */
const LOS_TUNING = { margin: 25, aheads: [0, 100], ramp: 0.25 };

export interface PlanSettings {
  durationS: number;          // total video length, 10–90
  fps: number;
  mode: 'distance' | 'time';
  cameraMode?: 'cinematic' | 'chase'; // 'cinematic' (default, wider scenic glide) or 'chase' (tight 3rd-person)
  pitch: number;              // MapLibre pitch in degrees (0 = top-down), 45–75
  distanceScale: number;      // user multiplier on camera distance
  aspect: number;             // output width / height
  exaggeration: number;       // terrain exaggeration used by the map
}

export const INTRO_S = 2;
export const OUTRO_S = 3;
const VFOV = 36.87 * Math.PI / 180;      // MapLibre default field of view
const CLEARANCE = 150;                   // metres above ground for the camera

type Ground = (lon: number, lat: number) => number;

const LOS_SAMPLES = 32;

/**
 * Lowest camera altitude at (cx, cy) from which the point (ox, oy, oAlt) is visible over the terrain.
 * For a sample at fraction u along the ground from the point to the camera, the sightline height is
 * oAlt + u·(camAlt − oAlt), so camAlt ≥ oAlt + (g + margin − oAlt) / u. The margin ramps in near the
 * point so the ground right under it doesn't demand an absurd height.
 */
export function sightlineAltitude(ox: number, oy: number, oAlt: number, cx: number, cy: number,
                                  groundXY: (x: number, y: number, fallback: number) => number): number {
  let need = -Infinity;
  for (let j = 1; j <= LOS_SAMPLES; j++) {
    const u = j / LOS_SAMPLES;
    if (u < 0.04) continue;
    const g = groundXY(ox + (cx - ox) * u, oy + (cy - oy) * u, oAlt);
    const margin = LOS_TUNING.margin * Math.min(1, u / LOS_TUNING.ramp);
    need = Math.max(need, oAlt + (g + margin - oAlt) / u);
  }
  return need;
}

/** Frame index → activity sample. Pure function of track + settings (D1). */
function sampleIndices(track: Track, s: PlanSettings, mainFrames: number): Float64Array {
  const out = new Float64Array(mainFrames);
  const n = track.dist.length;
  const total = track.dist[n - 1];
  const totalMoving = track.moving[n - 1];
  for (let k = 0; k < mainFrames; k++) {
    const u = mainFrames > 1 ? k / (mainFrames - 1) : 1;
    out[k] = s.mode === 'time' && track.hasTime && totalMoving > 0
      ? fractionalIndex(track.moving, u * totalMoving)     // stops compressed to ~0 s
      : fractionalIndex(track.dist, u * total);
  }
  return out;
}

/**
 * Precomputes every video frame: chase camera (D6), line-of-sight lift (D16), intro/outro overview (D12),
 * per-frame stats with smoothed 2 Hz pace (D14). Frames are a pure function of their index (D1).
 */
export function buildTimeline(track: Track, s: PlanSettings, groundRaw: Ground | null): Timeline {
  const fps = s.fps;
  const totalFrames = Math.round(s.durationS * fps);
  const introFrames = Math.round(INTRO_S * fps);
  const outroFrames = Math.round(OUTRO_S * fps);
  const mainFrames = Math.max(2, totalFrames - introFrames - outroFrames);
  const n = track.dist.length;
  const L = track.dist[n - 1];
  const ex = s.exaggeration;

  const lon0 = (track.bbox[0] + track.bbox[2]) / 2, lat0 = (track.bbox[1] + track.bbox[3]) / 2;
  const proj = localProjection(lon0, lat0);

  // Ground height as MapLibre renders it (exaggerated). Fall back to the track's own elevation.
  const trackEleAtDist = (d: number) => at(track.ele, fractionalIndex(track.dist, d));
  const ground = (lon: number, lat: number, fallback: number) => {
    const g = groundRaw?.(lon, lat);
    return (Number.isFinite(g) ? (g as number) : fallback) * ex;
  };

  // --- calm camera path: resample every 25 m, heavy zero-phase moving average
  const STEP = 25;
  const m = Math.max(2, Math.ceil(L / STEP) + 1);
  const px = new Float64Array(m), py = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const fi = fractionalIndex(track.dist, Math.min(i * STEP, L));
    [px[i], py[i]] = proj.toXY(at(track.lon, fi), at(track.lat, fi));
  }
  const win = clamp(L * 0.03, 200, 1500) / STEP;
  const sx = movingAverage(movingAverage(px, win), win);
  const sy = movingAverage(movingAverage(py, win), win);
  const pathAt = (d: number): [number, number] => {
    const fi = clamp(d, 0, L) / STEP;
    return [at(sx, Math.min(fi, m - 1)), at(sy, Math.min(fi, m - 1))];
  };

  // --- route size → camera distance & mode selection (D25)
  const isCinematic = s.cameraMode !== 'chase';
  const [bx0, by0] = proj.toXY(track.bbox[0], track.bbox[1]);
  const [bx1, by1] = proj.toXY(track.bbox[2], track.bbox[3]);
  const diag = Math.hypot(bx1 - bx0, by1 - by0);
  const cx0 = (bx0 + bx1) / 2, cy0 = (by0 + by1) / 2;

  // Distance & pitch:
  // - Cinematic: sits at ~0.38*diag with a 45°–55° pitch. Close enough to see ground/trees/trail texture,
  //   wide enough to appreciate mountain relief and valleys, with active forward camera flight.
  // - Chase: sits at ~0.24*diag for close 3rd-person trail follow.
  const D = isCinematic
    ? clamp(diag * 0.38, 1500, 5000) * s.distanceScale
    : clamp(diag * 0.24, 1200, 3800) * s.distanceScale;
  const pitch = s.pitch * Math.PI / 180;

  // --- main section
  const idx = sampleIndices(track, s, mainFrames);
  const dotXY: [number, number][] = [];
  const dAt = new Float64Array(mainFrames);
  for (let k = 0; k < mainFrames; k++) {
    dAt[k] = at(track.dist, idx[k]);
    dotXY.push(proj.toXY(at(track.lon, idx[k]), at(track.lat, idx[k])));
  }

  let hS: Float64Array;
  const rawTgtX = new Float64Array(mainFrames);
  const rawTgtY = new Float64Array(mainFrames);

  if (isCinematic) {
    // --- Cinematic Mode (D25):
    // Active forward flight tracking the runner's journey across the landscape.
    // Generous lookahead and damping to eliminate switchback spins.
    const lookAheadM = clamp(L * 0.10, 600, 2000);
    const heading = new Float64Array(mainFrames);
    for (let k = 0; k < mainFrames; k++) {
      const d = dAt[k];
      let a = pathAt(d), b = pathAt(d + lookAheadM);
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 50) { b = a; a = pathAt(d - lookAheadM); }
      heading[k] = Math.atan2(b[0] - a[0], b[1] - a[1]);
    }
    const alphaCinematic = 1 - Math.exp(-1 / (fps * 2.5));
    hS = zeroPhaseExp(zeroPhaseExp(unwrap(heading), alphaCinematic), alphaCinematic);

    const back = D * Math.sin(pitch);
    const lead = Math.min(back * 0.12, 80);
    for (let k = 0; k < mainFrames; k++) {
      rawTgtX[k] = dotXY[k][0] + Math.sin(hS[k]) * lead;
      rawTgtY[k] = dotXY[k][1] + Math.cos(hS[k]) * lead;
    }
  } else {
    // --- Chase Mode with Jitter Prevention (D6, D25):
    const lookAheadM = clamp(L * 0.06, 400, 1000);
    const heading = new Float64Array(mainFrames);
    for (let k = 0; k < mainFrames; k++) {
      const d = dAt[k];
      let a = pathAt(d), b = pathAt(d + lookAheadM);
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 50) { b = a; a = pathAt(d - lookAheadM); }
      heading[k] = Math.atan2(b[0] - a[0], b[1] - a[1]);
    }
    const alphaChase = 1 - Math.exp(-1 / (fps * 1.6));
    hS = zeroPhaseExp(zeroPhaseExp(unwrap(heading), alphaChase), alphaChase);

    const back = D * Math.sin(pitch);
    const lead = Math.min(back * 0.10, 60);
    for (let k = 0; k < mainFrames; k++) {
      rawTgtX[k] = dotXY[k][0] + Math.sin(hS[k]) * lead;
      rawTgtY[k] = dotXY[k][1] + Math.cos(hS[k]) * lead;
    }
  }

  // Centered smoothing on target coordinates removes GPS micro-jitter while staying anchored to the runner
  const wTgt = Math.max(2, Math.round(fps * 0.8));
  const smTx = movingAverage(movingAverage(rawTgtX, wTgt), wTgt);
  const smTy = movingAverage(movingAverage(rawTgtY, wTgt), wTgt);

  const tgt: { x: number; y: number; alt: number }[] = [];
  const cam: { x: number; y: number }[] = [];

  const back = D * Math.sin(pitch);
  for (let k = 0; k < mainFrames; k++) {
    let tx = smTx[k], ty = smTy[k];
    let cx = tx - Math.sin(hS[k]) * back;
    let cy = ty - Math.cos(hS[k]) * back;

    // Viewport safety clamp: ensure the runner dotXY[k] ALWAYS stays comfortably within the view
    const px = dotXY[k][0], py = dotXY[k][1];
    const dx = tx - cx, dy = ty - cy;
    const len = Math.hypot(dx, dy) || 1;
    const fx = dx / len, fy = dy / len;
    const rx = fy, ry = -fx;

    const vpx = px - cx, vpy = py - cy;
    let fwd = vpx * fx + vpy * fy;

    // 1. Forward distance clamp: runner must remain comfortably in lower-middle view
    // (fracY bounded between ~0.38 and ~0.82)
    const minFwd = len * 0.78;
    const maxFwd = len * 1.22;
    if (fwd < minFwd) {
      const shift = minFwd - fwd;
      cx -= fx * shift; cy -= fy * shift;
      tx -= fx * shift; ty -= fy * shift;
    } else if (fwd > maxFwd) {
      const shift = fwd - maxFwd;
      cx += fx * shift; cy += fy * shift;
      tx += fx * shift; ty += fy * shift;
    }

    // 2. Lateral clamp: runner must stay within safe horizontal screen margins
    // MapLibre horizontal FOV: tan(HFOV/2) = (s.aspect / 3)
    const updatedFwd = (px - cx) * fx + (py - cy) * fy;
    const maxLat = Math.max(30, updatedFwd * (s.aspect / 3) * 0.58);
    const updatedLat = (px - cx) * rx + (py - cy) * ry;
    if (Math.abs(updatedLat) > maxLat) {
      const latShift = updatedLat > maxLat ? (updatedLat - maxLat) : (updatedLat + maxLat);
      cx += rx * latShift; cy += ry * latShift;
      tx += rx * latShift; ty += ry * latShift;
    }

    const [tl, tt] = proj.toLonLat(tx, ty);
    const tAlt = ground(tl, tt, trackEleAtDist(dAt[k]));
    tgt.push({ x: tx, y: ty, alt: tAlt });
    cam.push({ x: cx, y: cy });
  }

  // Smooth camera coordinates directly in Chase mode to eliminate high-frequency lateral chatter
  if (!isCinematic) {
    const wCam = Math.max(2, Math.round(fps * 0.5));
    const rawCx = new Float64Array(cam.map(c => c.x));
    const rawCy = new Float64Array(cam.map(c => c.y));
    const smCx = movingAverage(rawCx, wCam);
    const smCy = movingAverage(rawCy, wCam);
    for (let k = 0; k < mainFrames; k++) {
      cam[k].x = smCx[k];
      cam[k].y = smCy[k];
    }
  }

  const altNeed = new Float64Array(mainFrames);
  for (let k = 0; k < mainFrames; k++) {
    const cx = cam[k].x, cy = cam[k].y;
    const tAlt = tgt[k].alt;
    const [cl, ct] = proj.toLonLat(cx, cy);
    const camGround = ground(cl, ct, tAlt / ex);
    // Line of sight: the dot and the route just ahead must not be hidden behind terrain (D16)
    let los = 0;
    for (const dAhead of LOS_TUNING.aheads) {
      const fi = fractionalIndex(track.dist, Math.min(L, dAt[k] + dAhead));
      const [ox, oy] = dAhead === 0 ? dotXY[k] : proj.toXY(at(track.lon, fi), at(track.lat, fi));
      const [ol, ot] = proj.toLonLat(ox, oy);
      los = Math.max(los, sightlineAltitude(ox, oy, ground(ol, ot, at(track.ele, fi)), cx, cy,
        (x2, y2, fb) => { const [l2, t2] = proj.toLonLat(x2, y2); return ground(l2, t2, fb / ex); }));
    }
    altNeed[k] = Math.min(tAlt + 4 * D, Math.max(tAlt + D * Math.cos(pitch), camGround + CLEARANCE, los));
  }
  // Baseline follows the smoothed target height; only the extra lift needed for terrain clearance
  // gets a look-ahead max + smoothing, so the camera rises gently before ridges instead of popping. (D6, B6)
  const w = Math.round(fps * (isCinematic ? 2.0 : 2.2));
  const tAltS = movingAverage(tgt.map(t => t.alt), w);
  const base = new Float64Array(mainFrames);
  const extra = new Float64Array(mainFrames);
  for (let k = 0; k < mainFrames; k++) {
    base[k] = tAltS[k] + D * Math.cos(pitch);
    extra[k] = Math.max(0, altNeed[k] - base[k]);
  }
  const extraS = movingAverage(movingAverage(runningMax(extra, w), w), w);
  const alt = new Float64Array(mainFrames);
  for (let k = 0; k < mainFrames; k++) alt[k] = base[k] + extraS[k];

  // --- overview cameras (D12)
  const [cLon, cLat] = proj.toLonLat(cx0, cy0);
  let gSum = 0; for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 200))) gSum += track.ele[i];
  const overviewTargetAlt = ground(cLon, cLat, gSum / Math.ceil(n / Math.max(1, Math.floor(n / 200))));
  const ext = Math.max(bx1 - bx0, by1 - by0);
  const D0 = Math.max(D * 1.6, 1.05 * ext / (2 * Math.tan(VFOV / 2) * Math.min(1, s.aspect)));
  const overPitch = 45 * Math.PI / 180;
  const overviewOutro = (h: number) => ({
    x: cx0 - Math.sin(h) * D0 * Math.sin(overPitch),
    y: cy0 - Math.cos(h) * D0 * Math.sin(overPitch),
    alt: overviewTargetAlt + D0 * Math.cos(overPitch),
    tx: cx0, ty: cy0, tAlt: overviewTargetAlt,
  });

  const h0 = hS[0], hEnd = hS[mainFrames - 1];

  // Strava-style sky top-down view: starts vertically straight from the sky (pitch ~0°)
  // zoomed out showing the entire area required for the run.
  const skyAlt = Math.max(D * 3.5, (1.25 * ext) / (2 * Math.tan(VFOV / 2) * Math.min(1, s.aspect))) + overviewTargetAlt;
  const skyTopDown: Cam = {
    x: cx0 - Math.sin(h0) * 0.1,
    y: cy0 - Math.cos(h0) * 0.1,
    alt: skyAlt,
    tx: cx0, ty: cy0, tAlt: overviewTargetAlt,
  };

  type Cam = { x: number; y: number; alt: number; tx: number; ty: number; tAlt: number };
  const chase = (k: number): Cam => ({ x: cam[k].x, y: cam[k].y, alt: alt[k], tx: tgt[k].x, ty: tgt[k].y, tAlt: tAltS[k] });
  const lerpCam = (a: Cam, b: Cam, t: number): Cam => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    alt: a.alt > 0 && b.alt > 0
      ? Math.exp(Math.log(a.alt) * (1 - t) + Math.log(b.alt) * t)
      : a.alt + (b.alt - a.alt) * t,
    tx: a.tx + (b.tx - a.tx) * t,
    ty: a.ty + (b.ty - a.ty) * t,
    tAlt: a.tAlt + (b.tAlt - a.tAlt) * t,
  });

  const frames: FrameState[] = [];
  const pushFrame = (si: number, c: Cam, hideDot?: boolean, startOpacity = 1) => {
    const [lonC, latC] = proj.toLonLat(c.x, c.y);
    const [tLon, tLat] = proj.toLonLat(c.tx, c.ty);
    frames.push({
      sampleIndex: si,
      lon: at(track.lon, si), lat: at(track.lat, si),
      progress: L > 0 ? at(track.dist, si) / L : 0,
      camera: { lon: lonC, lat: latC, alt: c.alt, tLon, tLat, tAlt: c.tAlt },
      stats: statsAt(track, si),
      hideDot,
      startOpacity,
    });
  };

  for (let k = 0; k < introFrames; k++) {
    const raw = introFrames > 1 ? k / (introFrames - 1) : 1;
    const t = easeInOutCubic(raw);
    // Keep the green start point hidden on the initial top-down view; smoothly reveal it once zoomed in.
    const startOpacity = raw <= 0.65 ? 0 : easeInOutCubic((raw - 0.65) / 0.35);
    pushFrame(0, lerpCam(skyTopDown, chase(0), t), true, startOpacity);
  }
  // Pace/speed cards update twice a second (like a watch) instead of every frame: the held value is
  // sampled from the smoothed series, so it stays a pure function of the frame index.
  // The averaging window grows with how much route one second of video covers, so a 25 s video of a
  // 10 km run shows the trend rather than every surge.
  const hold = Math.max(1, Math.round(fps / 2));
  const paceSpeed = paceForVideo(track, mainFrames / fps);

  // Overall pace for the end of the run (total distance / total moving or elapsed time)
  const totalDist = track.dist[n - 1];
  const totalMoving = track.moving[n - 1];
  const totalElapsed = track.t[n - 1];
  const finalTime = track.hasTime && totalMoving > 0 ? totalMoving : totalElapsed;
  const overallSpeed = finalTime > 0 ? totalDist / finalTime : at(paceSpeed, n - 1);
  const finishTransitionFrames = Math.min(Math.round(fps * 0.3), Math.floor(mainFrames / 2));

  for (let k = 0; k < mainFrames; k++) {
    pushFrame(idx[k], chase(k));
    const isAtEnd = k >= mainFrames - finishTransitionFrames;
    if (isAtEnd) {
      frames[frames.length - 1].stats.isFinal = true;
      frames[frames.length - 1].stats.speed = overallSpeed;
    } else {
      frames[frames.length - 1].stats.speed = at(paceSpeed, idx[k - (k % hold)]);
    }
  }
  for (let k = 0; k < outroFrames; k++) {
    const u = outroFrames > 1 ? k / (outroFrames - 1) : 1;
    const orbit = hEnd + (30 * Math.PI / 180) * u;
    pushFrame(n - 1, lerpCam(chase(mainFrames - 1), overviewOutro(orbit), easeInOutCubic(Math.min(1, u * 1.6))));
    frames[frames.length - 1].stats.isFinal = true;
    frames[frames.length - 1].stats.speed = overallSpeed;
  }

  return { fps, frames, introFrames, outroFrames, exaggeration: ex };
}

export function statsAt(track: Track, si: number): FrameState['stats'] {
  const t = at(track.t, si);
  return {
    speed: at(track.paceSpeed, si),
    dist: at(track.dist, si),
    ele: at(track.ele, si),
    gain: at(track.gain, si),
    grade: at(track.grade, si),
    elapsed: t,
    moving: at(track.moving, si),
    clock: Number.isFinite(track.startTime) ? track.startTime + t * 1000 : NaN,
    hr: track.hr ? at(track.hr, si) : undefined,
  };
}

/** Pick a sensible terrain exaggeration: flat routes get more so the terrain reads (D13). */
export function autoExaggeration(track: Track): number {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < track.ele.length; i++) { lo = Math.min(lo, track.ele[i]); hi = Math.max(hi, track.ele[i]); }
  const range = hi - lo;
  return range < 80 ? 2 : range < 300 ? 1.6 : 1.3;
}

/** Display pace re-smoothed for the video: ±(route metres per video second), at least the track's ±200 m (D14). */
export function paceForVideo(track: Track, mainSeconds: number): Float32Array {
  const n = track.dist.length;
  const L = track.dist[n - 1];
  const halfM = Math.max(200, L / Math.max(1, mainSeconds));
  if (!track.hasTime || halfM <= 200) return track.paceSpeed;
  const isStop = new Uint8Array(n);
  for (let i = 1; i < n; i++) isStop[i] = track.moving[i] === track.moving[i - 1] ? 1 : 0;
  return displaySpeed(track.dist, track.moving, isStop, true, halfM);
}
