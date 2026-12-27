import { useEffect, useMemo, useRef, useState } from 'react';
import type { RawArrays } from '../../core/track/pipeline';
import { computeCumulativeDistances } from '../../core/activity/trim';
import { distUnit, formatDistanceValue, formatPaceFromSecPerKm, paceUnit } from '../../core/util/units';
import { useStore } from '../../state/store';
import { BottomSheet } from './BottomSheet';

interface Props {
  open: boolean;
  onClose: () => void;
  arrays: RawArrays | null;
  initialRange?: [number, number] | null;
  title: string;
  subtitle: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: (startIdx: number, endIdx: number) => void | Promise<void>;
  onReset?: () => void | Promise<void>;
}

function fmtDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function TrimActivitySheet({
  open,
  onClose,
  arrays,
  initialRange,
  title,
  subtitle,
  confirmLabel,
  busy = false,
  onConfirm,
  onReset,
}: Props) {
  const units = useStore(s => s.layout.units);
  const n = arrays?.lon.length ?? 0;

  const [startIdx, setStartIdx] = useState(0);
  const [endIdx, setEndIdx] = useState(Math.max(1, n - 1));
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || n < 2) return;
    if (initialRange) {
      const s = Math.max(0, Math.min(initialRange[0], n - 2));
      const e = Math.max(s + 1, Math.min(initialRange[1], n - 1));
      setStartIdx(s);
      setEndIdx(e);
    } else {
      setStartIdx(0);
      setEndIdx(n - 1);
    }
  }, [open, n, initialRange]);

  const cumDists = useMemo(() => (arrays ? computeCumulativeDistances(arrays) : new Float64Array(0)), [arrays]);

  const previewSvg = useMemo(() => {
    if (!arrays || n < 2) return null;
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = arrays.lon[i], y = arrays.lat[i];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < minLon) minLon = x;
      if (x > maxLon) maxLon = x;
      if (y < minLat) minLat = y;
      if (y > maxLat) maxLat = y;
    }
    if (!Number.isFinite(minLon)) return null;
    const w = 320, h = 132, pad = 14;
    const spanX = Math.max(1e-6, maxLon - minLon);
    const spanY = Math.max(1e-6, maxLat - minLat);
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
    const offX = (w - spanX * scale) / 2;
    const offY = (h - spanY * scale) / 2;

    const project = (i: number): [number, number] => [
      offX + (arrays.lon[i] - minLon) * scale,
      h - (offY + (arrays.lat[i] - minLat) * scale),
    ];

    const step = Math.max(1, Math.floor(n / 180));
    const fullPts: string[] = [];
    for (let i = 0; i < n; i += step) {
      const [px, py] = project(i);
      fullPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
    }
    if ((n - 1) % step !== 0) {
      const [px, py] = project(n - 1);
      fullPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
    }

    const keptPts: string[] = [];
    const keptLen = Math.max(2, endIdx - startIdx + 1);
    const keptStep = Math.max(1, Math.floor(keptLen / 180));
    for (let i = startIdx; i <= endIdx; i += keptStep) {
      const [px, py] = project(i);
      keptPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
    }
    if ((endIdx - startIdx) % keptStep !== 0) {
      const [px, py] = project(endIdx);
      keptPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
    }

    const [sx, sy] = project(startIdx);
    const [ex, ey] = project(endIdx);
    return {
      fullLine: fullPts.join(' '),
      keptLine: keptPts.join(' '),
      startPt: [sx, sy] as [number, number],
      endPt: [ex, ey] as [number, number],
    };
  }, [arrays, n, startIdx, endIdx]);

  if (!arrays || n < 2) return null;

  const totalDistM = cumDists[n - 1] ?? 0;
  const startDistM = cumDists[startIdx] ?? 0;
  const endDistM = cumDists[endIdx] ?? totalDistM;
  const keptDistM = Math.max(0, endDistM - startDistM);

  const t0 = arrays.time[startIdx];
  const t1 = arrays.time[endIdx];
  const keptSec = Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0 ? (t1 - t0) / 1000 : 0;
  const avgPaceSec = keptDistM > 50 && keptSec > 0 ? Math.round(keptSec / (keptDistM / 1000)) : 0;
  const isModified = startIdx > 0 || endIdx < n - 1;

  const maxIdx = Math.max(1, n - 1);
  const startPct = (startIdx / maxIdx) * 100;
  const endPct = (endIdx / maxIdx) * 100;
  const nudgeStep = Math.max(1, Math.round(n / 150));

  const idxFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * maxIdx);
  };

  const applyHandleIdx = (handle: 'start' | 'end', rawIdx: number) => {
    if (handle === 'start') {
      setStartIdx(Math.max(0, Math.min(rawIdx, endIdx - 1)));
    } else {
      setEndIdx(Math.min(maxIdx, Math.max(rawIdx, startIdx + 1)));
    }
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rawIdx = idxFromClientX(e.clientX);
    const distToStart = Math.abs(rawIdx - startIdx);
    const distToEnd = Math.abs(rawIdx - endIdx);
    const handle: 'start' | 'end' =
      distToStart < distToEnd || (distToStart === distToEnd && rawIdx < startIdx) ? 'start' : 'end';
    setDraggingHandle(handle);
    applyHandleIdx(handle, rawIdx);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingHandle) return;
    applyHandleIdx(draggingHandle, idxFromClientX(e.clientX));
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingHandle) return;
    setDraggingHandle(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} disableDrag>
      <div className="m-trim-sheet">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{title}</h3>
          <button type="button" className="m-icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <p className="m-trim-sub">{subtitle}</p>

        {previewSvg && (
          <div className="m-trim-preview">
            <svg viewBox="0 0 320 132" width="100%" height="132" aria-label="Trimmed route preview">
              <polyline
                points={previewSvg.fullLine}
                fill="none"
                stroke="rgba(148, 163, 184, 0.34)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={previewSvg.keptLine}
                fill="none"
                stroke="#FF5A1F"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx={previewSvg.startPt[0]} cy={previewSvg.startPt[1]} r="5.5" fill="#10b981" stroke="#ffffff" strokeWidth="2" />
              <circle cx={previewSvg.endPt[0]} cy={previewSvg.endPt[1]} r="5.5" fill="#FF5A1F" stroke="#ffffff" strokeWidth="2" />
            </svg>
          </div>
        )}

        <div className="m-trim-stats">
          <div className="m-trim-stat">
            <span>Distance</span>
            <strong>{formatDistanceValue(keptDistM, units)} {distUnit(units)}</strong>
          </div>
          <div className="m-trim-stat">
            <span>Duration</span>
            <strong>{fmtDuration(keptSec)}</strong>
          </div>
          <div className="m-trim-stat">
            <span>Avg Pace</span>
            <strong>{avgPaceSec > 0 ? `${formatPaceFromSecPerKm(avgPaceSec, units)} ${paceUnit(units)}` : '--'}</strong>
          </div>
        </div>

        <div className="m-trim-dual-wrap">
          <div
            ref={trackRef}
            className="m-trim-dual-track"
            onPointerDown={handleTrackPointerDown}
            onPointerMove={handleTrackPointerMove}
            onPointerUp={handleTrackPointerUp}
            onPointerCancel={handleTrackPointerUp}
            role="group"
            aria-label="Trim start and end range"
          >
            <div className="m-trim-rail" />
            <div
              className="m-trim-rail-fill"
              style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
            />
            <button
              type="button"
              className={`m-trim-thumb start${draggingHandle === 'start' ? ' dragging' : ''}`}
              style={{ left: `${startPct}%` }}
              onPointerDown={e => {
                e.stopPropagation();
                e.preventDefault();
                setDraggingHandle('start');
                trackRef.current?.setPointerCapture(e.pointerId);
              }}
              aria-label="Trim start handle"
            />
            <button
              type="button"
              className={`m-trim-thumb end${draggingHandle === 'end' ? ' dragging' : ''}`}
              style={{ left: `${endPct}%` }}
              onPointerDown={e => {
                e.stopPropagation();
                e.preventDefault();
                setDraggingHandle('end');
                trackRef.current?.setPointerCapture(e.pointerId);
              }}
              aria-label="Trim end handle"
            />
          </div>

          <div className="m-trim-endpoints">
            <div className="m-trim-endpoint">
              <span className="m-trim-dot start">
                Start · {formatDistanceValue(startDistM, units)} {distUnit(units)}
              </span>
              <div className="m-trim-nudge-group">
                <button
                  type="button"
                  className="m-trim-nudge-btn"
                  disabled={startIdx <= 0}
                  onClick={() => applyHandleIdx('start', startIdx - nudgeStep)}
                  aria-label="Move start earlier"
                >−</button>
                <button
                  type="button"
                  className="m-trim-nudge-btn"
                  disabled={startIdx >= endIdx - 1}
                  onClick={() => applyHandleIdx('start', startIdx + nudgeStep)}
                  aria-label="Move start later"
                >+</button>
              </div>
            </div>

            <div className="m-trim-endpoint" style={{ alignItems: 'flex-end' }}>
              <span className="m-trim-dot end">
                End · {formatDistanceValue(endDistM, units)} {distUnit(units)}
              </span>
              <div className="m-trim-nudge-group">
                <button
                  type="button"
                  className="m-trim-nudge-btn"
                  disabled={endIdx <= startIdx + 1}
                  onClick={() => applyHandleIdx('end', endIdx - nudgeStep)}
                  aria-label="Move end earlier"
                >−</button>
                <button
                  type="button"
                  className="m-trim-nudge-btn"
                  disabled={endIdx >= maxIdx}
                  onClick={() => applyHandleIdx('end', endIdx + nudgeStep)}
                  aria-label="Move end later"
                >+</button>
              </div>
            </div>
          </div>
        </div>

        <div className="m-trim-actions">
          {(isModified || onReset) && (
            <button
              type="button"
              className="m-btn-outline"
              style={{ width: 'auto', padding: '0 14px', height: 44 }}
              disabled={busy}
              onClick={() => {
                setStartIdx(0);
                setEndIdx(n - 1);
                if (onReset) void onReset();
              }}
            >
              Reset
            </button>
          )}
          <button
            type="button"
            className="m-btn-primary"
            style={{ flex: 1, height: 44 }}
            disabled={busy || (!isModified && !onReset)}
            onClick={() => void onConfirm(startIdx, endIdx)}
          >
            {busy ? 'Applying…' : confirmLabel}
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
