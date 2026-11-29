import { useMemo, useState } from 'react';
import { useActivitiesStore } from '../../state/activitiesStore';
import type { ActivitySource, ActivitySport, StoredActivity } from '../../core/activity/types';
import { BottomSheet } from './BottomSheet';
import { RouteThumbnail } from './RouteThumbnail';

export type MobileTab = 'timeline' | 'flyover' | 'upload' | 'settings';

type DatePreset = 'all' | '7d' | '28d' | '3m' | '6m' | '1y' | 'year' | 'custom';

const PRESETS: Array<{ id: 'all' | '7d' | '28d' | '3m' | '6m' | '1y'; label: string; days?: number }> = [
  { id: 'all', label: 'All Time' },
  { id: '7d', label: 'Last Week', days: 7 },
  { id: '28d', label: 'Last 4 Weeks', days: 28 },
  { id: '3m', label: 'Last 3 Months', days: 90 },
  { id: '6m', label: 'Last 6 Months', days: 180 },
  { id: '1y', label: 'Last Year', days: 365 },
];

interface Props {
  onNavigate: (tab: MobileTab) => void;
  onGenerateFlyover: (activity: StoredActivity) => void;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatPace(secPerKm: number): string {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) return '—';
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatDateLabel(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Untimed route';
  const d = new Date(ms);
  const now = new Date();
  const diffDays = Math.floor((now.setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function sportMeta(sport: ActivitySport): { icon: string; label: string } {
  switch (sport) {
    case 'trail_run': return { icon: '⛰️', label: 'Trail Run' };
    case 'walk': return { icon: '🚶', label: 'Walk' };
    case 'hike': return { icon: '🥾', label: 'Hike' };
    case 'ride': return { icon: '🚴', label: 'Ride' };
    default: return { icon: '🏃', label: 'Road Run' };
  }
}

function sourceLabel(source: ActivitySource): string {
  switch (source) {
    case 'strava': return 'Strava';
    case 'samsung': return 'Samsung';
    case 'garmin': return 'Garmin';
    default: return 'GPX';
  }
}

export function TimelineTab({ onNavigate, onGenerateFlyover }: Props) {
  const activities = useActivitiesStore(s => s.activities);
  const providers = useActivitiesStore(s => s.providers);
  const removeActivity = useActivitiesStore(s => s.removeActivity);

  const anyConnected = providers.strava.connected || providers.samsung.connected || providers.garmin.connected;
  const showEmpty = activities.length === 0 && !anyConnected;

  const [filterOpen, setFilterOpen] = useState(false);
  const [preset, setPreset] = useState<DatePreset>('all');
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const availableYears = useMemo(() => {
    const yrs = new Set<number>();
    for (const a of activities) {
      if (Number.isFinite(a.startTime) && a.startTime > 0) {
        yrs.add(new Date(a.startTime).getFullYear());
      }
    }
    return Array.from(yrs).sort((a, b) => b - a);
  }, [activities]);

  const { filtered, filterLabel } = useMemo(() => {
    const now = Date.now();
    if (preset === 'all') {
      return { filtered: activities, filterLabel: 'Your Timeline' };
    }
    if (preset === 'year' && selectedYear !== null) {
      return {
        filtered: activities.filter(
          a => Number.isFinite(a.startTime) && new Date(a.startTime).getFullYear() === selectedYear,
        ),
        filterLabel: `${selectedYear}`,
      };
    }
    if (preset === 'custom') {
      const fromMs = customFrom ? new Date(customFrom + 'T00:00:00').getTime() : -Infinity;
      const toMs = customTo ? new Date(customTo + 'T23:59:59.999').getTime() : Infinity;
      const list = activities.filter(a => Number.isFinite(a.startTime) && a.startTime >= fromMs && a.startTime <= toMs);
      const fmtShort = (iso: string) =>
        iso ? new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '…';
      const label = customFrom || customTo ? `${fmtShort(customFrom)} – ${fmtShort(customTo)}` : 'Custom Range';
      return { filtered: list, filterLabel: label };
    }
    const found = PRESETS.find(p => p.id === preset);
    const cutoff = now - (found?.days ?? 30) * 86_400_000;
    return {
      filtered: activities.filter(a => Number.isFinite(a.startTime) && a.startTime >= cutoff),
      filterLabel: found?.label ?? 'Your Timeline',
    };
  }, [activities, preset, selectedYear, customFrom, customTo]);

  return (
    <>
      <header className="m-header">
        <div className="m-brand-group">
          <div className="m-brand-icon">
            <svg viewBox="0 0 1024 1024" width="32" height="32" aria-hidden>
              <circle cx="694" cy="512" r="130" fill="#FF5A1F" />
              <g fill="none" stroke="#FF5A1F" strokeWidth="60" strokeLinecap="round">
                <path d="M424 512H229" />
                <path d="M471 363H304" />
                <path d="M471 661H304" />
              </g>
            </svg>
          </div>
          <span>StrideLens</span>
        </div>
      </header>

      <div className="m-scroll">
        {showEmpty ? (
          <div className="m-empty-card" data-testid="timeline-empty-card">
            <div className="m-empty-icon">🔗</div>
            <h3>Connect a Fitness Provider</h3>
            <p>
              Sync all your runs automatically from <b>Strava, Samsung Health, or Garmin</b> to view your timeline and generate 3D flyovers.
            </p>
            <button className="m-btn-primary" onClick={() => onNavigate('settings')}>
              <span>Link Account in Settings</span>
              <span>→</span>
            </button>
            <button className="m-btn-ghost" onClick={() => onNavigate('upload')}>
              Or upload files manually
            </button>
          </div>
        ) : activities.length === 0 ? (
          <div className="m-empty-card" data-testid="timeline-no-runs-card">
            <div className="m-empty-icon">🏃</div>
            <h3>No Activities Imported Yet</h3>
            <p>
              Your accounts are ready. Import a Samsung Health ZIP, Garmin FIT, or GPX file to populate your timeline.
            </p>
            <button className="m-btn-primary" onClick={() => onNavigate('upload')}>
              <span>Upload Workout Files</span>
              <span>→</span>
            </button>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span
                data-testid="timeline-filter-heading"
                style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}
              >
                {filterLabel} ({filtered.length})
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  className="m-pill-btn"
                  data-testid="timeline-date-filter-btn"
                  aria-label="Filter by date"
                  title="Filter by date"
                  style={{
                    width: 32,
                    padding: 0,
                    justifyContent: 'center',
                    borderColor: preset !== 'all' ? 'var(--accent)' : undefined,
                    color: preset !== 'all' ? 'var(--accent)' : undefined,
                  }}
                  onClick={() => setFilterOpen(true)}
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                  </svg>
                </button>
                <button className="m-pill-btn" onClick={() => onNavigate('upload')}>
                  + Import
                </button>
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="m-empty-card" style={{ marginTop: 8 }}>
                <div className="m-empty-icon">📅</div>
                <h3>No Runs in {filterLabel}</h3>
                <p>Try expanding your date range or switch back to All Time.</p>
                <button className="m-btn-primary" onClick={() => setPreset('all')}>
                  Show All Time
                </button>
              </div>
            ) : filtered.map(act => {
              const sm = sportMeta(act.sport);
              return (
                <article key={act.id} className="m-run-card" data-testid="timeline-run-card">
                  <RouteThumbnail
                    points={act.thumbnailPoints}
                    source={act.source}
                    distanceMeters={act.distanceMeters}
                  />
                  <div className="m-run-body">
                    <div className="m-run-top">
                      <span className="m-run-sport">
                        {sm.icon} {sm.label} • {formatDateLabel(act.startTime)}
                      </span>
                      <span className={`m-src-tag ${act.source}`}>{sourceLabel(act.source)}</span>
                    </div>
                    <div className="m-run-title">{act.name}</div>
                    <div className="m-run-stats">
                      <div className="m-stat-col">
                        <b>{formatDuration(act.durationSec)}</b>
                        <span>Time</span>
                      </div>
                      <div className="m-stat-col">
                        <b>{formatPace(act.avgPaceSecPerKm)}</b>
                        <span>Pace</span>
                      </div>
                      <div className="m-stat-col">
                        <b>+{act.elevationGainMeters}m</b>
                        <span>Gain</span>
                      </div>
                      <div className="m-stat-col">
                        <b>{act.avgHeartRate ?? '—'}</b>
                        <span>BPM</span>
                      </div>
                    </div>
                    <div className="m-run-bottom">
                      <button
                        className="m-btn-ghost"
                        style={{ padding: '4px 6px', fontSize: 11 }}
                        onClick={() => removeActivity(act.id)}
                        title="Remove from timeline"
                      >
                        Remove
                      </button>
                      <button
                        className="m-btn-flyover-sm"
                        onClick={() => onGenerateFlyover(act)}
                      >
                        <span>Generate Flyover</span>
                        <span>🎬</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </>
        )}
      </div>

      <BottomSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        testId="date-filter-sheet"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <b style={{ fontSize: 16 }}>Filter Timeline</b>
          {preset !== 'all' && (
            <button
              className="m-pill-btn"
              onClick={() => {
                setPreset('all');
                setSelectedYear(null);
                setCustomOpen(false);
                setFilterOpen(false);
              }}
            >
              Reset
            </button>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {PRESETS.map(p => (
            <button
              key={p.id}
              className="m-btn-outline"
              style={{
                height: 38,
                fontSize: 12,
                borderColor: preset === p.id ? 'var(--accent)' : undefined,
                color: preset === p.id ? 'var(--accent)' : undefined,
                background: preset === p.id ? 'rgba(255, 90, 31, 0.12)' : undefined,
              }}
              onClick={() => {
                setPreset(p.id);
                setSelectedYear(null);
                setCustomOpen(false);
                setFilterOpen(false);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        {availableYears.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Choose Year
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {availableYears.map(yr => {
                const active = preset === 'year' && selectedYear === yr;
                return (
                  <button
                    key={yr}
                    className="m-pill-btn"
                    style={{
                      height: 34,
                      padding: '0 14px',
                      fontSize: 12,
                      fontWeight: 700,
                      borderColor: active ? 'var(--accent)' : undefined,
                      color: active ? 'var(--accent)' : undefined,
                      background: active ? 'rgba(255, 90, 31, 0.12)' : undefined,
                    }}
                    onClick={() => {
                      setSelectedYear(yr);
                      setPreset('year');
                      setCustomOpen(false);
                      setFilterOpen(false);
                    }}
                  >
                    {yr}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <button
          className="m-btn-outline"
          style={{
            height: 38,
            fontSize: 12,
            justifyContent: 'space-between',
            padding: '0 14px',
            borderColor: preset === 'custom' || customOpen ? 'var(--accent)' : undefined,
            color: preset === 'custom' ? 'var(--accent)' : undefined,
          }}
          onClick={() => setCustomOpen(v => !v)}
        >
          <span>Custom Date Range</span>
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>{customOpen ? '▲' : '▼'}</span>
        </button>

        {customOpen && (
          <div style={{
            padding: 12,
            borderRadius: 14,
            background: 'var(--panel)',
            border: '1px solid var(--line)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 11, fontWeight: 600, color: 'var(--muted)', minWidth: 0 }}>
                <span>Start Date</span>
                <input
                  type="date"
                  value={customFrom}
                  onChange={e => setCustomFrom(e.target.value)}
                  style={{
                    width: '100%',
                    minWidth: 0,
                    boxSizing: 'border-box',
                    height: 38,
                    background: 'var(--bg-2)',
                    color: 'var(--fg)',
                    border: '1px solid var(--line)',
                    borderRadius: 10,
                    padding: '0 10px',
                    fontSize: 12,
                    fontFamily: 'inherit',
                  }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 11, fontWeight: 600, color: 'var(--muted)', minWidth: 0 }}>
                <span>End Date</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={e => setCustomTo(e.target.value)}
                  style={{
                    width: '100%',
                    minWidth: 0,
                    boxSizing: 'border-box',
                    height: 38,
                    background: 'var(--bg-2)',
                    color: 'var(--fg)',
                    border: '1px solid var(--line)',
                    borderRadius: 10,
                    padding: '0 10px',
                    fontSize: 12,
                    fontFamily: 'inherit',
                  }}
                />
              </label>
            </div>
            <button
              className="m-btn-primary"
              style={{ height: 40, fontSize: 13 }}
              disabled={!customFrom && !customTo}
              onClick={() => {
                setPreset('custom');
                setSelectedYear(null);
                setFilterOpen(false);
              }}
            >
              Apply Date Range
            </button>
          </div>
        )}
      </BottomSheet>
    </>
  );
}
