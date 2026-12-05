import type { StoredActivity } from '../activity/types';
import { computeDetailedSplits } from '../activity/splits';
import { formatDurationClock } from '../activity/stats';
import type { RawArrays } from '../track/pipeline';
import {
  distUnit,
  formatDistanceValue,
  formatElevationValue,
  formatPaceFromSecPerKm,
  eleUnit,
  paceUnit,
} from '../util/units';

export type RunCardTemplate =
  | 'sticker'
  | 'bottom-third'
  | 'glass-poster'
  | 'editorial'
  | 'route-elevation';

export type RunCardBackground = 'transparent' | 'dark' | 'sunset' | 'photo';
export type RunCardAspect = '9:16' | '1:1';
export type RunCardInk = 'white' | 'black';

export const RUN_CARD_TEMPLATES: Array<{ id: RunCardTemplate; name: string; desc: string }> = [
  { id: 'sticker', name: 'Classic Sticker', desc: 'Centered route + 3 bold stats for Stories' },
  { id: 'bottom-third', name: 'Bottom-Third', desc: 'Tucked at bottom so your photo stays clear' },
  { id: 'glass-poster', name: 'Glass Poster', desc: 'PR badge + 2×2 grid (Dist, Pace, GAP, Ele)' },
  { id: 'editorial', name: 'Editorial Cover', desc: 'Bold hero distance over route watermark' },
  { id: 'route-elevation', name: 'Route + Climb', desc: 'Route map paired with elevation sparkline' },
];

export interface RenderRunCardOptions {
  activity: StoredActivity;
  streams?: RawArrays | null;
  template: RunCardTemplate;
  background: RunCardBackground;
  aspect: RunCardAspect;
  ink: RunCardInk;
  units: 'metric' | 'imperial';
  prLabel?: string | null;
  photoImage?: HTMLImageElement | null;
}

/** Projects [lon, lat] points into normalized [0..1, 0..1] box preserving geographic aspect ratio. */
function normalizeRoutePoints(pts: Array<[number, number]>): Array<[number, number]> {
  if (pts.length < 2) return [];
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  let latSum = 0;
  for (const [lon, lat] of pts) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    latSum += lat;
  }
  if (!Number.isFinite(minLon)) return [];
  const cosLat = Math.cos(((latSum / pts.length) * Math.PI) / 180) || 1;
  const spanX = Math.max(1e-6, (maxLon - minLon) * cosLat);
  const spanY = Math.max(1e-6, maxLat - minLat);
  const scale = 1 / Math.max(spanX, spanY);
  const offX = (1 - spanX * scale) / 2;
  const offY = (1 - spanY * scale) / 2;

  return pts
    .filter(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat))
    .map(([lon, lat]) => [
      offX + (lon - minLon) * cosLat * scale,
      offY + (maxLat - lat) * scale,
    ]);
}

function sampleElevation(streams?: RawArrays | null): number[] {
  if (!streams || streams.ele.length < 2) return [];
  const finite: number[] = [];
  for (let i = 0; i < streams.ele.length; i++) {
    if (Number.isFinite(streams.ele[i])) finite.push(streams.ele[i]);
  }
  if (finite.length < 4) return [];
  const maxPts = 48;
  const step = Math.max(1, Math.floor(finite.length / maxPts));
  const out: number[] = [];
  for (let i = 0; i < finite.length; i += step) out.push(finite[i]);
  if (out[out.length - 1] !== finite[finite.length - 1]) out.push(finite[finite.length - 1]);
  return out;
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bg: RunCardBackground,
  photoImage?: HTMLImageElement | null
) {
  ctx.clearRect(0, 0, w, h);
  if (bg === 'transparent') return;
  if (bg === 'dark') {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#0c1018');
    g.addColorStop(1, '#192233');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (bg === 'sunset') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#1e1b4b');
    g.addColorStop(0.55, '#7c2d12');
    g.addColorStop(1, '#0f172a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (bg === 'photo') {
    if (photoImage && photoImage.width > 0 && photoImage.height > 0) {
      const scale = Math.max(w / photoImage.width, h / photoImage.height);
      const iw = photoImage.width * scale;
      const ih = photoImage.height * scale;
      ctx.drawImage(photoImage, (w - iw) / 2, (h - ih) / 2, iw, ih);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#0f172a');
      g.addColorStop(0.45, '#1e3a5f');
      g.addColorStop(0.75, '#c2410c');
      g.addColorStop(1, '#111827');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    const scrim = ctx.createLinearGradient(0, h * 0.42, 0, h);
    scrim.addColorStop(0, 'rgba(0,0,0,0)');
    scrim.addColorStop(1, 'rgba(0,0,0,0.74)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, w, h);
  }
}

function drawRoute(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  x: number,
  y: number,
  rw: number,
  rh: number,
  strokeColor: string,
  lineW: number,
  glow = true
) {
  if (pts.length < 2) return;
  ctx.save();
  if (glow) {
    ctx.shadowColor = strokeColor === '#ff5a1f' ? 'rgba(255,90,31,0.55)' : 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 18;
  }
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    const cx = x + px * rw;
    const cy = y + py * rh;
    if (i === 0) ctx.moveTo(cx, cy);
    else ctx.lineTo(cx, cy);
  });
  ctx.stroke();
  ctx.shadowBlur = 0;
  const [sx, sy] = pts[0];
  const [ex, ey] = pts[pts.length - 1];
  ctx.fillStyle = '#2ed47a';
  ctx.beginPath();
  ctx.arc(x + sx * rw, y + sy * rh, lineW * 0.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ff5a1f';
  ctx.beginPath();
  ctx.arc(x + ex * rw, y + ey * rh, lineW * 0.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function renderRunCardToCanvas(canvas: HTMLCanvasElement, opts: RenderRunCardOptions) {
  const { activity, streams, template, background, aspect, ink, units, prLabel, photoImage } = opts;
  const isSq = aspect === '1:1';
  const w = 1080;
  const h = isSq ? 1080 : 1920;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  drawBackground(ctx, w, h, background, photoImage);

  const rawPts: Array<[number, number]> =
    streams && streams.lon.length >= 2
      ? (() => {
          const out: Array<[number, number]> = [];
          const step = Math.max(1, Math.floor(streams.lon.length / 240));
          for (let i = 0; i < streams.lon.length; i += step) {
            out.push([streams.lon[i], streams.lat[i]]);
          }
          const last = streams.lon.length - 1;
          if (out[out.length - 1]?.[0] !== streams.lon[last]) {
            out.push([streams.lon[last], streams.lat[last]]);
          }
          return out;
        })()
      : activity.thumbnailPoints;

  const pts = normalizeRoutePoints(rawPts);
  const elePts = sampleElevation(streams);

  let gapSecPerKm = activity.avgPaceSecPerKm;
  if (streams) {
    const splits = computeDetailedSplits(streams, units);
    const totalDur = splits.reduce((s, sp) => s + sp.durationSec, 0);
    const totalEqKm = splits.reduce((s, sp) => s + (sp.gapSecPerKm > 0 ? sp.durationSec / sp.gapSecPerKm : 0), 0);
    if (totalDur > 0 && totalEqKm > 0) {
      gapSecPerKm = totalDur / totalEqKm;
    }
  }

  const dVal = formatDistanceValue(activity.distanceMeters, units);
  const dU = distUnit(units).toUpperCase();
  const pVal = formatPaceFromSecPerKm(activity.avgPaceSecPerKm, units);
  const gapVal = formatPaceFromSecPerKm(gapSecPerKm, units);
  const pU = paceUnit(units).toUpperCase();
  const tVal = formatDurationClock(activity.durationSec);
  const eVal = `+${formatElevationValue(activity.elevationGainMeters, units)} ${eleUnit(units)}`;
  const hrVal = activity.avgHeartRate ? `${Math.round(activity.avgHeartRate)} bpm` : '—';
  const dateStr = Number.isFinite(activity.startTime)
    ? new Date(activity.startTime).toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      })
    : '';
  const titleStr = (activity.name || 'Run').slice(0, 34);

  const setInk = (alpha = 1) => {
    const dark = ink === 'black';
    ctx.fillStyle = dark ? `rgba(15,23,42,${alpha})` : `rgba(255,255,255,${alpha})`;
    if (!dark && background === 'transparent') {
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 14;
    } else {
      ctx.shadowBlur = 0;
    }
  };

  const routeColor = ink === 'black' ? '#111827' : '#ff5a1f';

  if (template === 'sticker') {
    const cy = isSq ? 110 : 380;
    drawRoute(ctx, pts, w * 0.17, cy, w * 0.66, 460, routeColor, 14);
    const sy = isSq ? 660 : 980;
    ctx.textAlign = 'center';
    const cols = [
      ['DISTANCE', `${dVal} ${dU}`],
      ['PACE', `${pVal} ${pU}`],
      ['TIME', tVal],
    ];
    cols.forEach(([lbl, val], i) => {
      const cx = w * (0.2 + i * 0.3);
      setInk(0.72);
      ctx.font = '700 26px Inter, sans-serif';
      ctx.fillText(lbl, cx, sy);
      setInk(1);
      ctx.font = '800 58px Inter, sans-serif';
      ctx.fillText(val, cx, sy + 70);
    });
    ctx.textAlign = 'right';
    setInk(0.72);
    ctx.font = '700 24px Inter, sans-serif';
    ctx.fillText('STRIDE LENS', w - 64, h - 56);
  } else if (template === 'bottom-third') {
    const baseY = h - 420;
    drawRoute(ctx, pts, 72, baseY + 20, 310, 310, routeColor, 12);
    ctx.textAlign = 'right';
    setInk(0.75);
    ctx.font = '600 28px Inter, sans-serif';
    ctx.fillText(titleStr, w - 72, baseY + 46);
    setInk(1);
    ctx.font = '900 100px Inter, sans-serif';
    ctx.fillText(`${dVal} ${dU}`, w - 72, baseY + 156);
    ctx.font = '700 42px Inter, sans-serif';
    ctx.fillText(`${pVal} ${pU}  ·  ${tVal}`, w - 72, baseY + 226);
    setInk(0.72);
    ctx.font = '700 26px Inter, sans-serif';
    ctx.fillText(`ELE ${eVal}  ·  STRIDE LENS`, w - 72, baseY + 292);
  } else if (template === 'glass-poster') {
    const cardY = isSq ? 90 : 340;
    const cardH = isSq ? 900 : 1240;
    ctx.save();
    ctx.fillStyle = ink === 'black' ? 'rgba(255,255,255,0.82)' : 'rgba(15,20,30,0.78)';
    ctx.strokeStyle = ink === 'black' ? 'rgba(15,23,42,0.18)' : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(72, cardY, w - 144, cardH, 44);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    if (prLabel) {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 90, 31, 0.22)';
      ctx.beginPath();
      ctx.roundRect(120, cardY + 54, 380, 56, 28);
      ctx.fill();
      ctx.fillStyle = '#ff7a48';
      ctx.font = '800 26px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(prLabel, 148, cardY + 91);
      ctx.restore();
    }

    drawRoute(ctx, pts, w * 0.22, cardY + 140, w * 0.56, isSq ? 350 : 520, '#ff5a1f', 13);

    const gy = cardY + (isSq ? 550 : 750);
    const grid = [
      ['DISTANCE', `${dVal} ${dU}`],
      ['AVG PACE', `${pVal} ${pU}`],
      ['GAP', `${gapVal} ${pU}`],
      ['ELEVATION', eVal],
    ];
    ctx.textAlign = 'left';
    grid.forEach(([lbl, val], i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const gx = 130 + col * 430;
      const rowY = gy + row * 170;
      setInk(0.65);
      ctx.font = '700 24px Inter, sans-serif';
      ctx.fillText(lbl, gx, rowY);
      setInk(1);
      ctx.font = '800 56px Inter, sans-serif';
      ctx.fillText(val, gx, rowY + 66);
    });
    ctx.textAlign = 'center';
    setInk(0.55);
    ctx.font = '700 24px Inter, sans-serif';
    ctx.fillText(`STRIDE LENS  ·  ${dateStr || titleStr}`, w / 2, cardY + cardH - 48);
  } else if (template === 'editorial') {
    drawRoute(ctx, pts, w * 0.1, isSq ? 160 : 420, w * 0.8, isSq ? 740 : 1020, 'rgba(255,90,31,0.34)', 22, false);
    ctx.textAlign = 'left';
    setInk(0.75);
    ctx.font = '700 30px Inter, sans-serif';
    ctx.fillText((dateStr || titleStr).toUpperCase(), 88, isSq ? 150 : 320);
    setInk(1);
    ctx.font = '900 184px Inter, sans-serif';
    ctx.fillText(dVal, 84, isSq ? 360 : 560);
    ctx.fillStyle = '#ff5a1f';
    ctx.font = '900 68px Inter, sans-serif';
    ctx.fillText(dU, 88, isSq ? 440 : 645);

    const fy = h - 220;
    setInk(1);
    ctx.font = '800 42px Inter, sans-serif';
    ctx.fillText(`${pVal} ${pU}   ·   ${tVal}   ·   ${hrVal}`, 88, fy);
    setInk(0.65);
    ctx.font = '700 26px Inter, sans-serif';
    ctx.fillText(`STRIDE LENS  ·  ${titleStr}`, 88, fy + 58);
  } else if (template === 'route-elevation') {
    const ry = isSq ? 90 : 340;
    drawRoute(ctx, pts, w * 0.18, ry, w * 0.64, isSq ? 420 : 620, routeColor, 14);

    const ex = 96;
    const ey = ry + (isSq ? 500 : 720);
    const ew = w - 192;
    const eh = 130;
    if (elePts.length >= 2) {
      let minE = Infinity;
      let maxE = -Infinity;
      for (const e of elePts) {
        minE = Math.min(minE, e);
        maxE = Math.max(maxE, e);
      }
      const spanE = Math.max(5, maxE - minE);
      ctx.save();
      ctx.beginPath();
      elePts.forEach((v, i) => {
        const px = ex + (i / (elePts.length - 1)) * ew;
        const py = ey + eh - ((v - minE) / spanE) * eh;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = '#2ed47a';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.lineTo(ex + ew, ey + eh);
      ctx.lineTo(ex, ey + eh);
      ctx.closePath();
      ctx.fillStyle = 'rgba(46, 212, 122, 0.18)';
      ctx.fill();
      ctx.restore();
    }

    const sy = ey + eh + 100;
    ctx.textAlign = 'center';
    [
      ['DISTANCE', `${dVal} ${dU}`],
      ['GAP', `${gapVal} ${pU}`],
      ['CLIMB', eVal],
    ].forEach(([lbl, val], i) => {
      const cx = w * (0.2 + i * 0.3);
      setInk(0.68);
      ctx.font = '700 24px Inter, sans-serif';
      ctx.fillText(lbl, cx, sy);
      setInk(1);
      ctx.font = '800 54px Inter, sans-serif';
      ctx.fillText(val, cx, sy + 68);
    });
    ctx.textAlign = 'right';
    setInk(0.72);
    ctx.font = '700 24px Inter, sans-serif';
    ctx.fillText('STRIDE LENS', w - 64, h - 56);
  }

  ctx.shadowBlur = 0;
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Could not export PNG image'));
    }, 'image/png');
  });
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

interface NativeMediaBridge {
  shareImage?: (fileName: string, title: string, base64Data: string) => string;
  saveImageToDownloads?: (fileName: string, base64Data: string) => string;
}

function getNativeBridge(): NativeMediaBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { StrideLensNative?: NativeMediaBridge }).StrideLensNative;
}

export async function shareRunCardBlob(blob: Blob, fileName: string, title: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const native = getNativeBridge();
  if (native?.shareImage) {
    const b64 = await blobToBase64(blob);
    const res = JSON.parse(native.shareImage(fileName, title, b64)) as { ok: boolean; error?: string };
    if (!res.ok) throw new Error(res.error || 'Could not share image');
    return 'shared';
  }

  const file = new File([blob], fileName, { type: 'image/png' });
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ title, files: [file] });
      return 'shared';
    } catch (err) {
      if ((err as Error).name === 'AbortError') return 'cancelled';
    }
  }

  downloadPngBlob(blob, fileName);
  return 'downloaded';
}

export async function saveRunCardBlob(blob: Blob, fileName: string): Promise<string> {
  const native = getNativeBridge();
  if (native?.saveImageToDownloads) {
    const b64 = await blobToBase64(blob);
    const res = JSON.parse(native.saveImageToDownloads(fileName, b64)) as { ok: boolean; path?: string; error?: string };
    if (!res.ok) throw new Error(res.error || 'Could not save image');
    return res.path ?? `Downloads/StrideLens/${fileName}`;
  }
  downloadPngBlob(blob, fileName);
  return fileName;
}

function downloadPngBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
