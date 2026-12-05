import { useEffect, useMemo, useState } from 'react';
import type { StoredActivity } from '../../core/activity/types';
import { computeActivityPrBadges } from '../../core/activity/stats';
import { haversineMeters } from '../../core/activity/dedup';
import { computeZoneBreakdown } from '../../core/activity/zones';
import type { RawArrays } from '../../core/track/pipeline';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useBackHandler } from './backHandler';
import { InteractiveRouteMap } from './InteractiveRouteMap';

interface Props {
  activity: StoredActivity;
  backLabel?: string;
  onBack: () => void;
  onGenerateFlyover: (activity: StoredActivity) => void;
  onRequestRemove: (activity: StoredActivity) => void;
}

interface SplitRow {
  km: number;
  paceSecPerKm: number;
  eleDeltaM: number;
}

function fmtDur(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtPace(secPerKm?: number): string {
  if (!secPerKm || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return '—';
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  if (s === 60) return `${m + 1}:00 /km`;
  return `${m}:${String(s).padStart(2, '0')} /km`;
}

function fmtDateFull(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return 'Unknown date';
  return new Date(ts).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function computeSplits(raw: RawArrays): SplitRow[] {
  const n = raw.lon.length;
  if (n < 2 || raw.time.length !== n) return [];
  const splits: SplitRow[] = [];
  let accDist = 0;
  let nextMark = 1000;
  let splitStartTime = raw.time[0];
  let splitStartEle = Number.isFinite(raw.ele[0]) ? raw.ele[0] : NaN;

  for (let i = 1; i < n; i++) {
    const d = haversineMeters([raw.lon[i - 1], raw.lat[i - 1]], [raw.lon[i], raw.lat[i]]);
    if (!Number.isFinite(d)) continue;
    accDist += d;
    if (accDist >= nextMark && Number.isFinite(raw.time[i]) && Number.isFinite(splitStartTime)) {
      const dt = (raw.time[i] - splitStartTime) / 1000;
      const curEle = Number.isFinite(raw.ele[i]) ? raw.ele[i] : NaN;
      const eleDelta = Number.isFinite(curEle) && Number.isFinite(splitStartEle) ? Math.round(curEle - splitStartEle) : 0;
      if (dt > 0) {
        splits.push({ km: splits.length + 1, paceSecPerKm: dt, eleDeltaM: eleDelta });
      }
      nextMark += 1000;
      splitStartTime = raw.time[i];
      splitStartEle = curEle;
    }
  }
  return splits.slice(0, 50);
}

function MiniSeriesChart({
  values,
  color,
  unit,
  label,
}: {
  values: number[];
  color: string;
  unit: string;
  label: string;
}) {
  const finite = values.filter(Number.isFinite);
  if (finite.length < 4) return null;

  // Downsample to ~80 points for crisp SVG rendering
  const step = Math.max(1, Math.floor(finite.length / 80));
  const pts: number[] = [];
  for (let i = 0; i < finite.length; i += step) pts.push(finite[i]);
  if (pts[pts.length - 1] !== finite[finite.length - 1]) pts.push(finite[finite.length - 1]);

  let minV = Infinity, maxV = -Infinity, sumV = 0;
  for (const v of pts) {
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
    sumV += v;
  }
  const avgV = sumV / pts.length;
  const span = Math.max(1, maxV - minV);
  const W = 320, H = 76, padY = 8;

  const coords = pts.map((v, idx) => {
    const x = (idx / Math.max(1, pts.length - 1)) * W;
    const y = H - padY - ((v - minV) / span) * (H - padY * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const lineD = `M${coords.join(' L')}`;
  const areaD = `${lineD} L${W},${H} L0,${H} Z`;

  return (
    <div style={{
      background: 'var(--panel)',
      border: '1px solid var(--line)',
      borderRadius: 14,
      padding: 12,
      display: 'flex',
      flexDirection: 'column',
      gap: 8,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
        <b>{label}</b>
        <span style={{ fontSize: 11, color: 'var(--muted)' }}>
          Min {Math.round(minV)}{unit} · Avg {Math.round(avgV)}{unit} · Max {Math.round(maxV)}{unit}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 76, display: 'block' }}>
        <path d={areaD} fill={color} fillOpacity="0.16" />
        <path d={lineD} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export function RunDetailView({ activity, backLabel = 'Timeline', onBack, onGenerateFlyover, onRequestRemove }: Props) {
  useBackHandler(true, onBack);
  const activities = useActivitiesStore(s => s.activities);
  const loadActivityStreams = useActivitiesStore(s => s.loadActivityStreams);
  const renameActivity = useActivitiesStore(s => s.renameActivity);
  const hrZoneConfig = useActivitiesStore(s => s.hrZoneConfig);
  const prBadges = useMemo(
    () => computeActivityPrBadges(activities).get(activity.id) ?? [],
    [activities, activity.id]
  );

  const [streams, setStreams] = useState<RawArrays | null>(null);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(activity.name);

  useEffect(() => {
    setEditText(activity.name);
  }, [activity.name]);

  useEffect(() => {
    let cancelled = false;
    setStreams(null);
    loadActivityStreams(activity.id).then(res => {
      if (!cancelled) setStreams(res);
    });
    return () => { cancelled = true; };
  }, [activity.id, loadActivityStreams]);

  const eleValues = useMemo(() => (streams ? Array.from(streams.ele) : []), [streams]);
  const hrValues = useMemo(
    () => (streams ? Array.from(streams.hr).filter(v => Number.isFinite(v) && v > 0) : []),
    [streams],
  );
  const splits = useMemo(() => (streams ? computeSplits(streams) : []), [streams]);
  const zoneBreakdown = useMemo(
    () => (streams ? computeZoneBreakdown(streams.hr, streams.time, hrZoneConfig) : null),
    [streams, hrZoneConfig],
  );
  const detailPoints = useMemo<[number, number][]>(() => {
    if (!streams || streams.lon.length < 2) return activity.thumbnailPoints;
    const n = streams.lon.length;
    const maxPts = 400;
    const step = n <= maxPts ? 1 : Math.ceil(n / maxPts);
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i += step) {
      pts.push([streams.lon[i], streams.lat[i]]);
    }
    if ((n - 1) % step !== 0) {
      pts.push([streams.lon[n - 1], streams.lat[n - 1]]);
    }
    return pts;
  }, [streams, activity.thumbnailPoints]);

  const distKm = (activity.distanceMeters / 1000).toFixed(2);
  const avgSpeedKmh = activity.durationSec > 0
    ? ((activity.distanceMeters / 1000) / (activity.durationSec / 3600)).toFixed(1)
    : '—';

  return (
    <>
      <header className="m-header">
        <button
          type="button"
          className="m-pill-btn"
          data-testid="run-detail-back-btn"
          onClick={onBack}
          style={{ height: 32, padding: '0 12px', gap: 5 }}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <line x1="19" y1="12" x2="5" y2="12" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
          <span>{backLabel}</span>
        </button>
        <span className={`m-src-tag ${activity.source}`}>{activity.source.toUpperCase()}</span>
      </header>

      <div className="m-scroll" data-testid="run-detail-view">
        <div style={{
          background: 'var(--panel)',
          border: '1px solid var(--line)',
          borderRadius: 16,
          overflow: 'hidden',
        }}>
          <InteractiveRouteMap points={detailPoints} />
          <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
              {fmtDateFull(activity.startTime)}
            </div>
            {editing ? (
              <div className="m-run-title-edit">
                <input
                  type="text"
                  className="m-run-title-input"
                  value={editText}
                  maxLength={80}
                  autoFocus
                  onChange={e => setEditText(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      void renameActivity(activity.id, editText);
                      setEditing(false);
                    } else if (e.key === 'Escape') {
                      setEditing(false);
                    }
                  }}
                />
                <button
                  type="button"
                  className="m-run-title-save"
                  aria-label="Save title"
                  onClick={() => {
                    void renameActivity(activity.id, editText);
                    setEditing(false);
                  }}
                >
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </button>
              </div>
            ) : (
              <div className="m-run-title-row">
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, letterSpacing: '-0.02em' }}>
                  {activity.name}
                </h2>
                <button
                  type="button"
                  className="m-run-title-edit-btn"
                  aria-label="Rename run"
                  onClick={() => { setEditText(activity.name); setEditing(true); }}
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                  </svg>
                </button>
              </div>
            )}

            <button
              className="m-btn-primary"
              data-testid="run-detail-flyover-btn"
              style={{ marginTop: 4 }}
              onClick={() => onGenerateFlyover(activity)}
            >
              <span>Generate 3D Flyover</span>
              <span>🎬</span>
            </button>
          </div>
        </div>

        {prBadges.length > 0 && (
          <div className="m-detail-pr-card" data-testid="run-detail-pr-card">
            <p className="m-stats-label" style={{ color: '#FFC800' }}>Personal Records</p>
            {prBadges.map(b => {
              const medal = b.rank === 1 ? '🥇' : b.rank === 2 ? '🥈' : '🥉';
              const rankText = b.rank === 1 ? 'All-Time #1' : b.rank === 2 ? 'All-Time #2' : 'All-Time #3';
              return (
                <div className="m-detail-pr-row" key={b.categoryId}>
                  <span>
                    {medal} <b>{b.title}</b>{' '}
                    <span style={{ color: 'var(--muted)', fontSize: 11 }}>({rankText})</span>
                  </span>
                  <b style={{ fontFamily: 'Oswald, Inter, sans-serif', fontSize: 16 }}>{b.valueLabel}</b>
                </div>
              );
            })}
          </div>
        )}

        {/* Detailed Metrics Grid */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: 8,
        }}>
          {[
            { label: 'Distance', val: `${distKm} km` },
            { label: 'Elapsed', val: fmtDur(activity.durationSec) },
            { label: 'Avg Pace', val: fmtPace(activity.avgPaceSecPerKm) },
            { label: 'Elev Gain', val: `+${activity.elevationGainMeters} m` },
            { label: 'Avg HR', val: activity.avgHeartRate ? `${activity.avgHeartRate} bpm` : '—' },
            { label: 'Avg Speed', val: avgSpeedKmh === '—' ? '—' : `${avgSpeedKmh} km/h` },
          ].map(m => (
            <div key={m.label} style={{
              background: 'var(--panel)',
              border: '1px solid var(--line)',
              borderRadius: 12,
              padding: '10px 10px',
            }}>
              <div style={{ fontSize: 10, color: 'var(--muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                {m.label}
              </div>
              <div style={{ fontSize: 15, fontWeight: 800, marginTop: 2 }}>{m.val}</div>
            </div>
          ))}
        </div>

        <MiniSeriesChart values={eleValues} color="#2ed47a" unit=" m" label="Elevation Profile" />
        <MiniSeriesChart values={hrValues} color="#ff5a1f" unit=" bpm" label="Heart Rate" />

        {zoneBreakdown && zoneBreakdown.totalSamples > 0 && (
          <div
            data-testid="run-detail-hr-zones"
            style={{
              background: 'var(--panel)',
              border: '1px solid var(--line)',
              borderRadius: 14,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
              <b>Heart Rate Zones</b>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                Age {hrZoneConfig.age} · Max {hrZoneConfig.maxHr} bpm
              </span>
            </div>

            <div style={{
              display: 'flex',
              height: 8,
              borderRadius: 999,
              overflow: 'hidden',
              background: 'var(--panel-2)',
              gap: 1,
            }}>
              {zoneBreakdown.zones.map(z => (
                z.percent > 0 ? (
                  <div
                    key={z.zone}
                    style={{
                      width: `${z.percent}%`,
                      background: z.color,
                      minWidth: 3,
                    }}
                    title={`Z${z.zone} ${z.name}: ${z.percent}%`}
                  />
                ) : null
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {zoneBreakdown.zones.map(z => (
                <div
                  key={z.zone}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '10px 1fr 72px 46px 36px',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 11,
                  }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: z.color }} />
                  <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <b>Z{z.zone}</b>{' '}
                    <span style={{ color: 'var(--muted)' }}>{z.name}</span>
                  </div>
                  <span style={{ color: 'var(--muted)', fontSize: 10, textAlign: 'right' }}>
                    {z.minBpm}–{z.maxBpm}
                  </span>
                  <span style={{ fontWeight: 700, textAlign: 'right' }}>
                    {z.seconds > 0 ? fmtDur(z.seconds) : '0:00'}
                  </span>
                  <span style={{ fontWeight: 700, textAlign: 'right', color: z.percent > 0 ? 'var(--text)' : 'var(--muted)' }}>
                    {z.percent}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {splits.length > 0 && (
          <div style={{
            background: 'var(--panel)',
            border: '1px solid var(--line)',
            borderRadius: 14,
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}>
            <b style={{ fontSize: 12 }}>Kilometer Splits</b>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
              {splits.map(sp => (
                <div key={sp.km} style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingBottom: 5,
                  borderBottom: '1px solid var(--line)',
                }}>
                  <span style={{ color: 'var(--muted)', fontWeight: 600 }}>KM {sp.km}</span>
                  <b>{fmtPace(sp.paceSecPerKm)}</b>
                  <span style={{ fontSize: 11, color: sp.eleDeltaM >= 0 ? '#2ed47a' : 'var(--muted)' }}>
                    {sp.eleDeltaM >= 0 ? `+${sp.eleDeltaM} m` : `${sp.eleDeltaM} m`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <button
          className="m-btn-outline"
          style={{ borderColor: 'rgba(255,122,122,0.45)', color: '#ff7a7a', marginTop: 4 }}
          onClick={() => onRequestRemove(activity)}
        >
          🗑️ Remove Run from Timeline
        </button>
      </div>
    </>
  );
}
