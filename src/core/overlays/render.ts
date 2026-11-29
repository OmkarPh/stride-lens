import type { FrameState, Track } from '../types';
import { aspectRatio, type Layout, type StatType } from './schema';
import { STAT_LABELS, formatStat } from './format';
import { MAPTERHORN } from '../dem/sources';

export interface Box { x: number; y: number; w: number; h: number }
export interface Placed { kind: 'title' | 'stat' | 'profile' | 'attribution'; box: Box; stat?: StatType }

export const ATTRIBUTION_BASE = '© OpenStreetMap · © OpenMapTiles';
export const ATTRIBUTION_SAT = '© Esri, Maxar';

/** Auto-arranges the layout into boxes, in fractions (0–1) of the frame. Same code draws preview and export (D10). */
export function placeWidgets(layout: Layout, stats: StatType[], extraTitleH = 0): Placed[] {
  const ar = aspectRatio(layout.aspect);
  const portrait = ar < 0.9;
  const out: Placed[] = [];
  const m = portrait ? 0.05 : 0.03;                 // side margin
  const gap = 0.012 / (portrait ? ar : 1);         // vertical gap in frame-height units
  const hGap = 0.02;

  // fractional heights expressed via a target pixel aspect so cards look the same at any ratio
  const cardH = portrait ? 0.085 * (9 / 16) / ar * (ar < 0.6 ? 0.82 : 1) : 0.12;
  const profH = portrait ? cardH * 1.05 : 0.12;
  const attrH = portrait ? 0.022 * (9 / 16) / ar * (ar < 0.6 ? 1 : 0.9) : 0.032;
  const cols = portrait ? 3 : 4;

  const th = portrait ? 0.05 * (9 / 16) / ar * (ar < 0.6 ? 0.9 : 1) : 0.075;
  const titleY = m * (portrait ? ar : 1) + 0.01;

  if (portrait || ar <= 1.05) {
    // Portrait (9:16, 4:5) and square (1:1)
    if (stats.length <= 3) {
      // Top 3 (or fewer) cards: title at top, cards directly below title in a single horizontal row (Strava style)
      if (layout.title.show) {
        out.push({ kind: 'title', box: { x: m, y: titleY, w: 1 - 2 * m, h: th } });
      }
      const topCardsY = layout.title.show ? titleY + th + extraTitleH + gap * 1.1 : titleY;
      if (stats.length > 0) {
        const k = stats.length;
        const w = (1 - 2 * m - hGap * (k - 1)) / k;
        stats.forEach((s, i) => out.push({ kind: 'stat', stat: s, box: { x: m + i * (w + hGap), y: topCardsY, w, h: cardH } }));
      }

      // Elevation profile and attribution at the bottom
      let yBottom = 1 - m * (portrait ? ar : 1) * 0.6 - attrH;
      out.push({ kind: 'attribution', box: { x: m, y: yBottom, w: 1 - 2 * m, h: attrH } });
      yBottom -= gap * 0.6;
      if (layout.profile) {
        yBottom -= profH;
        out.push({ kind: 'profile', box: { x: m, y: yBottom, w: 1 - 2 * m, h: profH } });
      }
    } else {
      // More than 3 cards: multiple rows at the bottom (above elevation graph if active, or taking its place)
      let y = 1 - m * (portrait ? ar : 1) * 0.6 - attrH;
      out.push({ kind: 'attribution', box: { x: m, y, w: 1 - 2 * m, h: attrH } });
      y -= gap * 0.6;
      if (layout.profile) {
        y -= profH;
        out.push({ kind: 'profile', box: { x: m, y, w: 1 - 2 * m, h: profH } });
        y -= gap;
      }
      const rows: StatType[][] = [];
      for (let i = 0; i < stats.length; i += cols) rows.push(stats.slice(i, i + cols));
      for (let r = rows.length - 1; r >= 0; r--) {
        y -= cardH;
        const row = rows[r];
        const w = (1 - 2 * m - hGap * (cols - 1)) / cols;
        row.forEach((s, i) => out.push({ kind: 'stat', stat: s, box: { x: m + i * (w + hGap), y, w, h: cardH } }));
        y -= gap;
      }
      if (layout.title.show) {
        out.push({ kind: 'title', box: { x: m, y: titleY, w: 1 - 2 * m, h: th } });
      }
    }
  } else {
    // Landscape (16:9)
    const wide = ar > 1.2;
    if (stats.length <= 3) {
      if (layout.title.show) {
        out.push({ kind: 'title', box: { x: m, y: titleY, w: 1 - 2 * m, h: th } });
      }
      const rowW = wide && layout.profile ? 0.6 : 1 - 2 * m;
      const topCardsY = layout.title.show ? titleY + th + extraTitleH + gap * 1.1 : titleY;
      const k = stats.length;
      const w = (rowW - hGap * (k - 1)) / k;
      stats.forEach((s, i) => out.push({ kind: 'stat', stat: s, box: { x: m + i * (w + hGap), y: topCardsY, w, h: cardH } }));

      let yBottom = 1 - m * 0.6 - attrH;
      out.push({ kind: 'attribution', box: { x: m, y: yBottom, w: 1 - 2 * m, h: attrH } });
      yBottom -= gap * 0.6;
      if (layout.profile) {
        if (wide) {
          const profW = 1 - 2 * m - rowW - hGap;
          out.push({ kind: 'profile', box: { x: m + rowW + hGap, y: yBottom - profH * 1.1, w: profW, h: profH * 1.1 } });
        } else {
          yBottom -= profH;
          out.push({ kind: 'profile', box: { x: m, y: yBottom, w: 1 - 2 * m, h: profH } });
        }
      }
    } else {
      let y = 1 - m * 0.6 - attrH;
      out.push({ kind: 'attribution', box: { x: m, y, w: 1 - 2 * m, h: attrH } });
      y -= gap * 0.6;
      const rowW = wide && layout.profile ? 0.6 : 1 - 2 * m;
      const rows: StatType[][] = [];
      for (let i = 0; i < stats.length; i += cols) rows.push(stats.slice(i, i + cols));
      const top = y;
      for (let r = rows.length - 1; r >= 0; r--) {
        y -= cardH;
        const w = (rowW - hGap * (cols - 1)) / cols;
        rows[r].forEach((s, i) => out.push({ kind: 'stat', stat: s, box: { x: m + i * (w + hGap), y, w, h: cardH } }));
        y -= gap;
      }
      if (layout.profile) {
        if (wide) {
          const h = Math.max(cardH, top - y - gap);
          out.push({ kind: 'profile', box: { x: m + rowW + hGap, y: top - h, w: 1 - 2 * m - rowW - hGap, h } });
        } else {
          y -= profH;
          out.push({ kind: 'profile', box: { x: m, y, w: 1 - 2 * m, h: profH } });
        }
      }
      if (layout.title.show) {
        out.push({ kind: 'title', box: { x: m, y: titleY, w: 1 - 2 * m, h: th } });
      }
    }
  }
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, b: Box, r: number) {
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.w, b.h, r);
}

/** Draws text with fixed-width digits so numbers do not jitter as they change. Returns width. (D10) */
function drawTabular(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, measureOnly = false): number {
  const dw = Math.max(...'0123456789'.split('').map(d => ctx.measureText(d).width));
  let cx = x;
  for (const ch of text) {
    const isDigit = ch >= '0' && ch <= '9';
    const w = isDigit ? dw : ctx.measureText(ch).width;
    if (!measureOnly) {
      if (isDigit) ctx.fillText(ch, cx + (dw - ctx.measureText(ch).width) / 2, y);
      else ctx.fillText(ch, cx, y);
    }
    cx += w;
  }
  return cx - x;
}

function fitFont(ctx: CanvasRenderingContext2D, weight: number, size: number, family: string, text: string, maxW: number, tabular = false) {
  let s = size;
  for (let i = 0; i < 12; i++) {
    ctx.font = `${weight} ${s}px "${family}"`;
    const w = tabular ? drawTabular(ctx, text, 0, 0, true) : ctx.measureText(text).width;
    if (w <= maxW) break;
    s *= 0.9;
  }
  return s;
}

function fitAndWrapTitle(
  ctx: CanvasRenderingContext2D, family: string, maxS: number, wrapS: number,
  text: string, maxW: number, maxLines = 3,
): { size: number; lines: string[] } {
  ctx.font = `700 ${maxS}px "${family}"`;
  if (ctx.measureText(text).width <= maxW) return { size: maxS, lines: [text] };

  const slightS = maxS * 0.9;
  ctx.font = `700 ${slightS}px "${family}"`;
  if (ctx.measureText(text).width <= maxW) return { size: slightS, lines: [text] };

  const s = wrapS;
  ctx.font = `700 ${s}px "${family}"`;
  if (ctx.measureText(text).width <= maxW) return { size: s, lines: [text] };

  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  let truncated = false;

  const pushWord = (word: string): boolean => {
    const candidate = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxW) {
      cur = candidate;
      return true;
    }
    if (cur) {
      if (lines.length + 1 >= maxLines) { truncated = true; return false; }
      lines.push(cur);
      cur = '';
    }
    if (ctx.measureText(word).width <= maxW) {
      cur = word;
      return true;
    }
    // Single word wider than maxW: break by character
    for (const ch of word) {
      const next = cur + ch;
      if (ctx.measureText(next).width <= maxW) {
        cur = next;
      } else {
        if (lines.length + 1 >= maxLines) { truncated = true; return false; }
        lines.push(cur);
        cur = ch;
      }
    }
    return true;
  };

  for (let i = 0; i < words.length; i++) {
    if (!pushWord(words[i])) break;
  }
  if (cur && lines.length < maxLines) lines.push(cur);

  if (truncated && lines.length > 0) {
    const ellipsis = '...';
    let last = lines[lines.length - 1].trimEnd();
    while (last.length > 0 && ctx.measureText(last + ellipsis).width > maxW) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lines.length - 1] = last + ellipsis;
  }

  return { size: s, lines };
}

export interface ProfileCache { key: string; path: Path2D; fill: Path2D; minE: number; maxE: number }

function profilePaths(track: Track, b: Box, cache: { current?: ProfileCache }): ProfileCache {
  const key = `${track.name}|${track.dist.length}|${b.x}|${b.y}|${b.w}|${b.h}`;
  if (cache.current?.key === key) return cache.current;
  const n = track.ele.length, L = Math.max(1, track.dist[n - 1] || 1);
  let minE = Infinity, maxE = -Infinity;
  for (let i = 0; i < n; i++) {
    const e = track.ele[i];
    if (Number.isFinite(e)) { minE = Math.min(minE, e); maxE = Math.max(maxE, e); }
  }
  if (!Number.isFinite(minE)) { minE = 0; maxE = 30; }
  const range = Math.max(30, maxE - minE);
  const padT = b.h * 0.18, padB = b.h * 0.14;
  const step = Math.max(1, Math.floor(n / (b.w / 1.5)));
  const path = new Path2D(), fill = new Path2D();
  const X = (d: number) => b.x + (d / L) * b.w;
  const Y = (e: number) => b.y + b.h - padB - ((e - minE) / range) * (b.h - padT - padB);
  fill.moveTo(b.x, b.y + b.h);
  for (let i = 0; i < n; i += step) {
    const x = X(track.dist[i]), y = Y(track.ele[i]);
    if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);
    fill.lineTo(x, y);
  }
  path.lineTo(X(L), Y(track.ele[n - 1])); fill.lineTo(X(L), Y(track.ele[n - 1]));
  fill.lineTo(b.x + b.w, b.y + b.h); fill.closePath();
  cache.current = { key, path, fill, minE, maxE };
  return cache.current;
}

export interface DrawOptions {
  satellite: boolean;
  plannedTime: boolean;
  terrain?: string; /* DEM attribution, D23 */
  runnerDot?: { nx: number; ny: number };
}

export function drawOverlays(
  ctx: CanvasRenderingContext2D, layout: Layout, frame: FrameState, track: Track,
  W: number, H: number, cache: { current?: ProfileCache }, opts: DrawOptions,
) {
  ctx.clearRect(0, 0, W, H);
  if (opts.runnerDot) {
    const dx = opts.runnerDot.nx * W;
    const dy = opts.runnerDot.ny * H;
    const k = Math.min(W, H) / 1080;
    ctx.save();
    ctx.fillStyle = layout.accent;
    ctx.globalAlpha = 0.32;
    ctx.beginPath();
    ctx.arc(dx, dy, 28 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(dx, dy, 19 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = layout.accent;
    ctx.beginPath();
    ctx.arc(dx, dy, 13.5 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const stats = layout.stats.filter(s => s !== 'heartRate' || track.hasHeartRate)
    .filter(s => s !== 'clock' || track.hasTime)
    .filter(s => (s !== 'elevation' && s !== 'gain' && s !== 'grade') || track.elevationSource !== 'none');
  const effectiveLayout = track.elevationSource === 'none' && layout.profile
    ? { ...layout, profile: false }
    : layout;
  const F = effectiveLayout.font;
  let titleWrap: { size: number; lines: string[]; thPx: number } | null = null;
  let extraTitleH = 0;
  if (effectiveLayout.title.show) {
    const ar = aspectRatio(effectiveLayout.aspect);
    const portrait = ar < 0.9;
    const m = portrait ? 0.05 : 0.03;
    const th = portrait ? 0.05 * (9 / 16) / ar * (ar < 0.6 ? 0.9 : 1) : 0.075;
    const thPx = th * H;
    const wPx = (1 - 2 * m) * W;
    const text = (effectiveLayout.title.text || track.name).trim();
    const { size, lines } = fitAndWrapTitle(ctx, F, thPx * 0.78, thPx * 0.6, text, wPx, 3);
    titleWrap = { size, lines, thPx };
    if (lines.length > 1) {
      extraTitleH = ((lines.length - 1) * size * 1.12) / H;
    }
  }
  const placed = placeWidgets(effectiveLayout, stats, extraTitleH);
  const bg = `rgba(10,12,16,${layout.cardOpacity})`;
  ctx.textBaseline = 'alphabetic';

  for (const p of placed) {
    const b = { x: p.box.x * W, y: p.box.y * H, w: p.box.w * W, h: p.box.h * H };
    if (p.kind === 'stat' && p.stat) {
      ctx.fillStyle = bg; roundRect(ctx, b, b.h * 0.18); ctx.fill();
      const pad = b.h * 0.14;
      const planned = opts.plannedTime && (p.stat === 'pace' || p.stat === 'speed' || p.stat === 'elapsed');
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      const isFinalPace = frame.stats.isFinal && p.stat === 'pace';
      const isFinalSpeed = frame.stats.isFinal && p.stat === 'speed';
      const baseLabel = isFinalPace ? 'Final pace' : isFinalSpeed ? 'Final speed' : STAT_LABELS[p.stat];
      const label = baseLabel.toUpperCase() + (planned ? ' · PLAN' : '');
      const labelSize = fitFont(ctx, 600, b.h * 0.19, 'Inter', label, b.w - pad * 2);
      ctx.font = `600 ${labelSize}px "Inter"`;
      ctx.textAlign = 'left';
      ctx.fillText(label, b.x + pad, b.y + pad + b.h * 0.16);
      const [val, unit] = formatStat(p.stat, frame.stats, layout.units);
      ctx.font = `600 ${b.h * 0.2}px "Inter"`;
      const unitW = unit ? ctx.measureText(unit).width + b.h * 0.06 : 0;
      const vs = fitFont(ctx, 700, b.h * 0.46, F, val, b.w - pad * 2 - unitW, true);
      ctx.fillStyle = '#FFFFFF';
      const baseY = b.y + b.h - pad * 1.05;
      const vw = drawTabular(ctx, val, b.x + pad, baseY);
      if (unit) {
        ctx.font = `600 ${Math.min(b.h * 0.2, vs * 0.5)}px "Inter"`;
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fillText(unit, b.x + pad + vw + b.h * 0.06, baseY);
      }
    } else if (p.kind === 'profile') {
      ctx.fillStyle = bg; roundRect(ctx, b, Math.min(b.h, b.w) * 0.16); ctx.fill();
      const inner = { x: b.x + b.h * 0.12, y: b.y, w: b.w - b.h * 0.24, h: b.h };
      const pc = profilePaths(track, inner, cache);
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fill(pc.fill);
      const L = track.dist[track.dist.length - 1];
      const cx = inner.x + (frame.stats.dist / L) * inner.w;
      ctx.save();
      ctx.beginPath(); ctx.rect(inner.x, b.y, cx - inner.x, b.h); ctx.clip();
      ctx.fillStyle = layout.accent; ctx.globalAlpha = 0.55; ctx.fill(pc.fill); ctx.globalAlpha = 1;
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(1.5, b.h * 0.025); ctx.lineJoin = 'round';
      ctx.stroke(pc.path);
      // marker
      if (!frame.hideDot) {
        const range = Math.max(30, pc.maxE - pc.minE);
        const padT = inner.h * 0.18, padB = inner.h * 0.14;
        const my = inner.y + inner.h - padB - ((frame.stats.ele - pc.minE) / range) * (inner.h - padT - padB);
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = Math.max(1, b.h * 0.012);
        ctx.beginPath(); ctx.moveTo(cx, b.y + b.h * 0.1); ctx.lineTo(cx, b.y + b.h * 0.92); ctx.stroke();
        ctx.fillStyle = layout.accent; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.5, b.h * 0.03);
        ctx.beginPath(); ctx.arc(cx, my, Math.max(3, b.h * 0.07), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    } else if (p.kind === 'title') {
      const text = (layout.title.text || track.name).trim();
      ctx.textAlign = 'left';
      const { size: s, lines } = titleWrap ?? fitAndWrapTitle(ctx, F, b.h * 0.78, b.h * 0.6, text, b.w, 3);
      ctx.font = `700 ${s}px "${F}"`;
      if (opts.satellite) {
        ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = s * 0.25; ctx.shadowOffsetY = s * 0.04;
        ctx.fillStyle = '#FFFFFF';
      } else {
        ctx.shadowColor = 'rgba(255,255,255,0.9)'; ctx.shadowBlur = s * 0.22; ctx.shadowOffsetY = 0;
        ctx.fillStyle = '#0F172A';
      }
      const lineStep = s * 1.12;
      if (lines.length <= 1) {
        ctx.fillText(lines[0] ?? text, b.x, b.y + b.h * 0.8);
      } else {
        lines.forEach((line, idx) => {
          ctx.fillText(line, b.x, b.y + s * 0.95 + idx * lineStep);
        });
      }
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.fillStyle = layout.accent;
      const barY = lines.length <= 1
        ? b.y + b.h * 0.98
        : b.y + s * 0.95 + (lines.length - 1) * lineStep + s * 0.26;
      ctx.fillRect(b.x, barY, Math.min(b.w * 0.18, s * 2.2), Math.max(2, b.h * 0.07));
    } else if (p.kind === 'attribution') {
      const terrain = opts.terrain ?? MAPTERHORN.attribution;
      const text = opts.satellite
        ? `© OpenStreetMap · ${terrain} · ${ATTRIBUTION_SAT}`
        : `${ATTRIBUTION_BASE} · ${terrain}`;
      const s = fitFont(ctx, 500, b.h * 0.48, 'Inter', text, b.w);
      ctx.font = `500 ${s}px "Inter"`;
      ctx.textAlign = 'right';
      ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = s * 0.45;
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.fillText(text, b.x + b.w, b.y + b.h * 0.75);
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
    }
  }
}

export const FONT_SPECS = [
  '700 64px "Archivo"', '700 64px "Inter"', '700 64px "Oswald"', '600 32px "Inter"', '500 32px "Inter"',
];
export async function loadFonts() {
  await Promise.all(FONT_SPECS.map(f => document.fonts.load(f)));
}
