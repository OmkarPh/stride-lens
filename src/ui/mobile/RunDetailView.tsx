import { useEffect, useMemo, useState } from 'react';
import type { StoredActivity } from '../../core/activity/types';
import { computeActivityPrBadges } from '../../core/activity/stats';
import { computeCardiacDrift, computeDetailedSplits } from '../../core/activity/splits';
import { computeRunHealth } from '../../core/activity/trainingLoad';
import { computeZoneBreakdown } from '../../core/activity/zones';
import { exportAndSaveRun, RUN_EXPORT_SPECS, type RunExportFormat } from '../../core/activity/exporters';
import type { RawArrays } from '../../core/track/pipeline';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useStore } from '../../state/store';
import {
  convertDistance,
  distUnit,
  eleUnit,
  formatDistanceValue,
  formatElevationValue,
  formatPaceFromSecPerKm,
  paceUnit,
  speedUnit,
} from '../../core/util/units';
import { useBackHandler } from './backHandler';
import { BottomSheet } from './BottomSheet';
import { InteractiveRouteMap } from './InteractiveRouteMap';
import { RunCardSheet } from './RunCardSheet';
import { TrimActivitySheet } from './TrimActivitySheet';

interface Props {
  activity: StoredActivity;
  backLabel?: string;
  onBack: () => void;
  onGenerateFlyover: (activity: StoredActivity) => void;
  onRequestRemove: (activity: StoredActivity) => void;
  onToast?: (msg: string) => void;
}

function fmtDur(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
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

export function RunDetailView({ activity, backLabel = 'Timeline', onBack, onGenerateFlyover, onRequestRemove, onToast }: Props) {
  useBackHandler(true, onBack);
  const activities = useActivitiesStore(s => s.activities);
  const units = useStore(s => s.layout.units);
  const loadActivityStreams = useActivitiesStore(s => s.loadActivityStreams);
  const renameActivity = useActivitiesStore(s => s.renameActivity);
  const trimActivity = useActivitiesStore(s => s.trimActivity);
  const hrZoneConfig = useActivitiesStore(s => s.hrZoneConfig);
  const prBadges = useMemo(
    () => computeActivityPrBadges(activities).get(activity.id) ?? [],
    [activities, activity.id]
  );

  const [streams, setStreams] = useState<RawArrays | null>(null);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(activity.name);
  const [shareCardOpen, setShareCardOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<RunExportFormat | null>(null);
  const [trimOpen, setTrimOpen] = useState(false);
  const [trimBusy, setTrimBusy] = useState(false);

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
  const splits = useMemo(() => (streams ? computeDetailedSplits(streams, units) : []), [streams, units]);
  const cardiacDrift = useMemo(() => (streams ? computeCardiacDrift(streams) : null), [streams]);
  const runHealth = useMemo(
    () =>
      Number.isFinite(activity.startTime)
        ? computeRunHealth(activities, activity.startTime, hrZoneConfig)
        : null,
    [activities, activity.startTime, hrZoneConfig]
  );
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

            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button
                className="m-btn-primary"
                data-testid="run-detail-flyover-btn"
                style={{ flex: 1, width: 'auto', minWidth: 0 }}
                onClick={() => onGenerateFlyover(activity)}
              >
                <span>Generate 3D Flyover</span>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <polygon points="5 3 19 12 5 21 5 3" />
                </svg>
              </button>
              <button
                type="button"
                className="m-btn-outline"
                data-testid="run-detail-share-card-btn"
                style={{ width: 'auto', flexShrink: 0, padding: '0 12px', height: 44 }}
                onClick={() => setShareCardOpen(true)}
              >
                <span>Share</span>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <circle cx="18" cy="5" r="3" />
                  <circle cx="6" cy="12" r="3" />
                  <circle cx="18" cy="19" r="3" />
                  <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                  <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                </svg>
              </button>
              {streams && streams.lon.length >= 2 && (
                <button
                  type="button"
                  className="m-btn-outline"
                  data-testid="run-detail-trim-btn"
                  aria-label="Trim run"
                  title="Trim start or end of run"
                  style={{ width: 44, flexShrink: 0, padding: 0, height: 44, justifyContent: 'center' }}
                  onClick={() => setTrimOpen(true)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <circle cx="6" cy="6" r="3" />
                    <circle cx="6" cy="18" r="3" />
                    <line x1="20" y1="4" x2="8.12" y2="15.88" />
                    <line x1="14.47" y1="14.48" x2="20" y2="20" />
                    <line x1="8.12" y1="8.12" x2="12" y2="12" />
                  </svg>
                </button>
              )}
              <button
                type="button"
                className="m-btn-outline"
                data-testid="run-detail-export-btn"
                aria-label="Export run file"
                title="Export FIT / GPX / TCX"
                style={{ width: 44, flexShrink: 0, padding: 0, height: 44, justifyContent: 'center' }}
                onClick={() => setExportOpen(true)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {prBadges.length > 0 && (
          <div className="m-detail-pr-card" data-testid="run-detail-pr-card">
            <p className="m-stats-label" style={{ color: '#FFC800' }}>Personal Records</p>
            {prBadges.map(b => {
              const medal = b.rank === 1 ? '🥇' : b.rank === 2 ? '🥈' : '🥉';
              const rankText = b.rank === 1 ? 'All-Time #1' : b.rank === 2 ? 'All-Time #2' : 'All-Time #3';
              const displayTitle = b.rank === 1 ? b.title : b.title.replace(/^Fastest\s+/i, '');
              return (
                <div className="m-detail-pr-row" key={b.categoryId}>
                  <span>
                    {medal} <b>{displayTitle}</b>{' '}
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
            { label: 'Distance', val: `${formatDistanceValue(activity.distanceMeters, units, 2)} ${distUnit(units)}` },
            { label: 'Elapsed', val: fmtDur(activity.durationSec) },
            { label: 'Avg Pace', val: `${formatPaceFromSecPerKm(activity.avgPaceSecPerKm, units)} ${paceUnit(units)}` },
            { label: 'Elev Gain', val: `+${formatElevationValue(activity.elevationGainMeters, units)} ${eleUnit(units)}` },
            { label: 'Avg HR', val: activity.avgHeartRate ? `${activity.avgHeartRate} bpm` : '—' },
            {
              label: 'Avg Speed',
              val:
                activity.durationSec > 0 && activity.distanceMeters > 0
                  ? `${(convertDistance(activity.distanceMeters, units) / (activity.durationSec / 3600)).toFixed(1)} ${speedUnit(units)}`
                  : '—',
            },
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

        {runHealth && (
          <div
            data-testid="run-detail-health-card"
            style={{
              background: 'var(--panel)',
              border: '1px solid var(--line)',
              borderRadius: 14,
              padding: 12,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <div>
              <b style={{ fontSize: 12 }}>Run Health (ACWR)</b>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                {runHealth.headline}
              </div>
            </div>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              flexShrink: 0,
              fontSize: 11,
              fontWeight: 800,
              padding: '3px 9px',
              borderRadius: 999,
              background: `${runHealth.color}22`,
              color: runHealth.color,
            }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: runHealth.color }} />
              {runHealth.badge} · {runHealth.acwr.toFixed(2)}×
            </span>
          </div>
        )}

        {cardiacDrift && (
          <div
            data-testid="run-cardiac-drift-card"
            style={{
              background: 'var(--panel)',
              border: '1px solid var(--line)',
              borderRadius: 14,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <b style={{ fontSize: 12 }}>Cardiac Drift (Pa:Hr)</b>
              <span style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: 999,
                background: cardiacDrift.driftPct < 5
                  ? 'rgba(46, 212, 122, 0.14)'
                  : cardiacDrift.driftPct <= 10
                    ? 'rgba(245, 158, 11, 0.14)'
                    : 'rgba(239, 68, 68, 0.14)',
                color: cardiacDrift.driftPct < 5 ? '#2ed47a' : cardiacDrift.driftPct <= 10 ? '#f59e0b' : '#ef4444',
              }}>
                {cardiacDrift.driftPct >= 0 ? `+${cardiacDrift.driftPct}%` : `${cardiacDrift.driftPct}%`} · {cardiacDrift.label}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)' }}>
              <span>
                1st half: <b style={{ color: 'var(--text)' }}>{formatPaceFromSecPerKm(cardiacDrift.firstHalfGapSecPerKm, units)} {paceUnit(units)}</b> GAP · {cardiacDrift.firstHalfHr} bpm
              </span>
              <span>
                2nd half: <b style={{ color: 'var(--text)' }}>{formatPaceFromSecPerKm(cardiacDrift.secondHalfGapSecPerKm, units)} {paceUnit(units)}</b> GAP · {cardiacDrift.secondHalfHr} bpm
              </span>
            </div>
          </div>
        )}

        {splits.length > 0 && (
          <div
            data-testid="run-splits-card"
            style={{
              background: 'var(--panel)',
              border: '1px solid var(--line)',
              borderRadius: 14,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <b style={{ fontSize: 12 }}>{units === 'imperial' ? 'Mile Splits' : 'Kilometer Splits'}</b>
              <span style={{ fontSize: 10, color: 'var(--muted)' }}>GAP = Grade-Adjusted Pace</span>
            </div>
            <div style={{
              display: 'grid',
              gridTemplateColumns: '54px 1fr 1fr 44px 52px',
              gap: 6,
              fontSize: 10,
              fontWeight: 700,
              color: 'var(--muted)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              paddingBottom: 4,
              borderBottom: '1px solid var(--line)',
            }}>
              <span>Split</span>
              <span>Pace</span>
              <span>GAP</span>
              <span style={{ textAlign: 'right' }}>HR</span>
              <span style={{ textAlign: 'right' }}>Ele</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
              {splits.map(sp => {
                const eleDisplay = formatElevationValue(sp.eleDeltaM, units);
                const splitLabel = sp.isPartial
                  ? `${formatDistanceValue(sp.distanceMeters, units)} ${distUnit(units)}`
                  : `${units === 'imperial' ? 'MI' : 'KM'} ${sp.index}`;
                return (
                  <div
                    key={sp.index}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '54px 1fr 1fr 44px 52px',
                      gap: 6,
                      alignItems: 'center',
                      paddingBottom: 5,
                      borderBottom: '1px solid var(--line)',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    <span style={{ color: 'var(--muted)', fontWeight: 600, fontSize: 11 }}>{splitLabel}</span>
                    <b>{formatPaceFromSecPerKm(sp.paceSecPerKm, units)}</b>
                    <span style={{ fontWeight: 700, color: '#22b8f0' }}>
                      {formatPaceFromSecPerKm(sp.gapSecPerKm, units)}
                    </span>
                    <span style={{ textAlign: 'right', fontSize: 11, color: sp.avgHr ? 'var(--text)' : 'var(--muted)' }}>
                      {sp.avgHr ?? '—'}
                    </span>
                    <span style={{ textAlign: 'right', fontSize: 11, color: sp.eleDeltaM >= 0 ? '#2ed47a' : 'var(--muted)' }}>
                      {eleDisplay >= 0 ? `+${eleDisplay}` : `${eleDisplay}`} {eleUnit(units)}
                    </span>
                  </div>
                );
              })}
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

      {shareCardOpen && (
        <RunCardSheet
          open={true}
          activity={activity}
          streams={streams}
          units={units}
          prLabel={prBadges[0] ? `${prBadges[0].rank === 1 ? '🥇' : prBadges[0].rank === 2 ? '🥈' : '🥉'} ${prBadges[0].badge} PR · ${prBadges[0].valueLabel}` : null}
          onClose={() => setShareCardOpen(false)}
          onToast={msg => onToast?.(msg)}
        />
      )}

      <BottomSheet
        open={exportOpen}
        onClose={() => !exportingFormat && setExportOpen(false)}
        testId="run-export-sheet"
      >
        <b style={{ fontSize: 16 }}>Export Run File</b>
        <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.45, margin: 0 }}>
          Save this activity&apos;s GPS, elevation &amp; heart rate track to <b>Downloads/StrideLens</b> for Garmin, Strava, or backup.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {RUN_EXPORT_SPECS.map(spec => {
            const busy = exportingFormat === spec.format;
            return (
              <button
                key={spec.format}
                type="button"
                className="m-btn-outline"
                data-testid={`export-run-${spec.format}-btn`}
                disabled={Boolean(exportingFormat)}
                style={{
                  height: 'auto',
                  padding: '11px 14px',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  textAlign: 'left',
                  gap: 10,
                }}
                onClick={async () => {
                  setExportingFormat(spec.format);
                  try {
                    const raw = streams ?? await loadActivityStreams(activity.id);
                    if (!raw || raw.lat.length < 2) {
                      onToast?.('No GPS stream available to export for this run.');
                      return;
                    }
                    const res = await exportAndSaveRun(activity, raw, spec.format);
                    setExportOpen(false);
                    onToast?.(res.path ? `Saved to ${res.path}` : `Downloaded ${res.fileName}`);
                  } catch (err) {
                    onToast?.(err instanceof Error ? err.message : `Failed to export ${spec.format.toUpperCase()}`);
                  } finally {
                    setExportingFormat(null);
                  }
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <b style={{ fontSize: 14, display: 'block' }}>{spec.label}</b>
                  <span style={{ fontSize: 11, color: 'var(--muted)', display: 'block', marginTop: 2 }}>
                    {spec.description}
                  </span>
                </div>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)', flexShrink: 0 }}>
                  {busy ? 'Saving…' : 'Save'}
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="m-btn-ghost"
          disabled={Boolean(exportingFormat)}
          onClick={() => setExportOpen(false)}
        >
          Cancel
        </button>
      </BottomSheet>
      <TrimActivitySheet
        open={trimOpen}
        onClose={() => !trimBusy && setTrimOpen(false)}
        arrays={streams}
        title="Trim Saved Run"
        subtitle="Crop the start or end of this run. Distance, pace, splits, and GPS route will be recalculated and saved."
        confirmLabel="Save Trimmed Run"
        busy={trimBusy}
        onConfirm={async (startIdx, endIdx) => {
          setTrimBusy(true);
          try {
            const updated = await trimActivity(activity.id, startIdx, endIdx);
            if (updated) {
              const refreshed = await loadActivityStreams(activity.id);
              setStreams(refreshed);
              setTrimOpen(false);
              onToast?.('Run trimmed and stats updated.');
            } else {
              onToast?.('Could not trim this run.');
            }
          } catch (err) {
            onToast?.(err instanceof Error ? err.message : 'Failed to trim run.');
          } finally {
            setTrimBusy(false);
          }
        }}
      />
    </>
  );
}
