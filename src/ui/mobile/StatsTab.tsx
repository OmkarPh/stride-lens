import { useMemo, useState } from 'react';
import { useActivitiesStore } from '../../state/activitiesStore';
import type { StoredActivity } from '../../core/activity/types';
import {
  computeRunningStats,
  formatPaceMinSec,
  type StatsTimeframe,
} from '../../core/activity/stats';
import { BottomSheet } from './BottomSheet';
import { BrandLogoIcon } from './BrandLogoIcon';
import { RunDetailView } from './RunDetailView';
import { useBackHandler } from './backHandler';
import type { MobileTab } from './TimelineTab';

interface Props {
  onNavigate: (tab: MobileTab) => void;
  onGenerateFlyover: (activity: StoredActivity) => void;
  onToast: (msg: string) => void;
}

const TIMEFRAMES: Array<{ id: StatsTimeframe; label: string }> = [
  { id: '7d', label: 'This Week' },
  { id: '4w', label: '4 Weeks' },
  { id: 'ytd', label: String(new Date().getFullYear()) },
  { id: 'all', label: 'All Time' },
];

function formatHoursMinutes(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function StatsTab({ onNavigate, onGenerateFlyover, onToast }: Props) {
  const activities = useActivitiesStore(s => s.activities);
  const removeActivity = useActivitiesStore(s => s.removeActivity);
  const tf = useActivitiesStore(s => s.statsTimeframe);
  const setTf = useActivitiesStore(s => s.setStatsTimeframe);

  const [showAllPrs, setShowAllPrs] = useState(false);
  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>({});
  const [catLimits, setCatLimits] = useState<Record<string, number>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmRemoveAct, setConfirmRemoveAct] = useState<StoredActivity | null>(null);

  useBackHandler(showAllPrs && !selectedId, () => setShowAllPrs(false));

  const stats = useMemo(() => computeRunningStats(activities, tf), [activities, tf]);
  const selectedActivity = useMemo(
    () => (selectedId ? activities.find(a => a.id === selectedId) ?? null : null),
    [activities, selectedId]
  );

  const removeConfirmSheet = (
    <BottomSheet
      open={Boolean(confirmRemoveAct)}
      onClose={() => setConfirmRemoveAct(null)}
      testId="stats-remove-confirm-sheet"
    >
      {confirmRemoveAct && (
        <>
          <b style={{ fontSize: 16 }}>Remove Run?</b>
          <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
            Remove <b>{confirmRemoveAct.name}</b> from your StrideLens library?
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
            <button
              className="m-btn-primary"
              style={{ background: '#dc2626', borderColor: '#dc2626' }}
              onClick={() => {
                const target = confirmRemoveAct;
                setConfirmRemoveAct(null);
                setSelectedId(null);
                void removeActivity(target.id);
                onToast('Run removed.');
              }}
            >
              Remove Run
            </button>
            <button className="m-btn-ghost" onClick={() => setConfirmRemoveAct(null)}>
              Cancel
            </button>
          </div>
        </>
      )}
    </BottomSheet>
  );

  if (selectedActivity) {
    return (
      <>
        <RunDetailView
          activity={selectedActivity}
          backLabel="Stats"
          onBack={() => setSelectedId(null)}
          onGenerateFlyover={onGenerateFlyover}
          onRequestRemove={act => setConfirmRemoveAct(act)}
        />
        {removeConfirmSheet}
      </>
    );
  }

  if (showAllPrs) {
    return (
      <div className="m-stats-pr-page" data-testid="stats-prs-top5">
        <header className="m-header">
          <button
            className="m-pill-btn"
            data-testid="stats-prs-back"
            onClick={() => setShowAllPrs(false)}
          >
            ← Stats
          </button>
          <b style={{ fontSize: 14 }}>All-Time PRs</b>
          <span style={{ width: 54 }} />
        </header>

        <div className="m-scroll" style={{ paddingBottom: 24 }}>
          {stats.prCategories.map(cat => {
            const isCollapsed = Boolean(collapsedCats[cat.id]);
            const limit = catLimits[cat.id] ?? 5;
            const visibleEntries = cat.entries.slice(0, limit);
            const hasMore = cat.entries.length > limit;
            const nextLimit = limit < 20 ? limit + 5 : limit + 10;

            return (
              <section className="m-stats-card" key={cat.id}>
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedCats(prev => ({ ...prev, [cat.id]: !prev[cat.id] }))
                  }
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    color: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  <span className="m-stats-label">{cat.title} ({cat.entries.length})</span>
                  <span style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 700 }}>
                    {isCollapsed ? '▸' : '▾'}
                  </span>
                </button>

                {!isCollapsed && (
                  <>
                    <div className="m-stats-pr-list" style={{ marginTop: 10 }}>
                      {visibleEntries.map((entry, idx) => (
                        <button
                          key={entry.activity.id}
                          type="button"
                          className="m-stats-pr-row"
                          onClick={() => setSelectedId(entry.activity.id)}
                        >
                          <div className="m-stats-pr-left">
                            <span className={`m-stats-rank ${idx < 3 ? `rank-${idx + 1}` : ''}`}>
                              #{idx + 1}
                            </span>
                            <div style={{ textAlign: 'left', minWidth: 0 }}>
                              <div className="m-stats-pr-name">{entry.activity.name}</div>
                              <div className="m-stats-pr-date">{entry.subLabel}</div>
                            </div>
                          </div>
                          <div className="m-stats-pr-val">
                            {entry.valueLabel} <span className="m-stats-chev">›</span>
                          </div>
                        </button>
                      ))}
                    </div>

                    {hasMore && (
                      <button
                        type="button"
                        className="m-stats-more-btn"
                        style={{ width: '100%', marginTop: 10, padding: '7px 12px', textAlign: 'center' }}
                        onClick={() =>
                          setCatLimits(prev => ({ ...prev, [cat.id]: nextLimit }))
                        }
                      >
                        More ▾ ({cat.entries.length - limit} left)
                      </button>
                    )}
                  </>
                )}
              </section>
            );
          })}
        </div>
      </div>
    );
  }

  const totalKm = stats.totalDistanceMeters / 1000;
  const maxBarKm = Math.max(...stats.bars.map(b => b.km), 0.1);
  const avgRunHours = stats.runCount > 0 ? Math.round((stats.totalDurationSec / stats.runCount) / 60) : 0;
  const elePerKm = totalKm > 0.2 ? (stats.totalElevationGainMeters / totalKm).toFixed(1) : '0.0';
  const hasAnyRuns = stats.prCategories.length > 0;

  return (
    <>
      <header className="m-header">
        <div className="m-brand-group">
          <BrandLogoIcon />
          <span>Stats</span>
        </div>
        <span className="m-stats-badge-accent">🏃 Running</span>
      </header>

      <div className="m-scroll" data-testid="stats-tab">
        {!hasAnyRuns ? (
          <div className="m-empty-card" style={{ marginTop: 12 }}>
            <div className="m-empty-icon">📊</div>
            <h3>No Running Stats Yet</h3>
            <p>
              Sync your Garmin / Samsung Health runs or upload a GPX/FIT file to unlock mileage trends, pace distribution, and Personal Records.
            </p>
            <button className="m-btn-primary" onClick={() => onNavigate('upload')}>
              Import a Run
            </button>
          </div>
        ) : (
          <>
            <div className="m-stats-pill-tabs" role="tablist" aria-label="Stats timeframe">
              {TIMEFRAMES.map(item => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tf === item.id}
                  className={`m-stats-pill-tab ${tf === item.id ? 'active' : ''}`}
                  data-testid={`stats-tf-${item.id}`}
                  onClick={() => setTf(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <section className="m-stats-card">
              <div className="m-stats-row-head">
                <p className="m-stats-label">{stats.periodLabel}</p>
                {stats.prevDeltaPct !== null && (
                  <span className={`m-stats-delta ${stats.prevDeltaPct >= 0 ? 'up' : 'down'}`}>
                    {stats.prevDeltaPct >= 0 ? '▲' : '▼'} {Math.abs(stats.prevDeltaPct)}% vs prev
                  </span>
                )}
              </div>

              <div className="m-stats-hero-row">
                <div>
                  <span className="m-stats-big-num">{totalKm.toFixed(totalKm >= 100 ? 0 : 1)}</span>
                  <span className="m-stats-unit">km</span>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>
                    {stats.runCount} {stats.runCount === 1 ? 'run' : 'runs'}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                    {totalKm > 0 && stats.runCount > 0
                      ? `Avg ${(totalKm / stats.runCount).toFixed(1)} km / run`
                      : 'No runs in window'}
                  </div>
                </div>
              </div>

              <div
                className="m-stats-bars"
                style={{ gridTemplateColumns: `repeat(${Math.max(1, stats.bars.length)}, 1fr)` }}
              >
                {stats.bars.map(bar => {
                  const h = bar.km > 0 ? Math.max(10, Math.round((bar.km / maxBarKm) * 68)) : 6;
                  return (
                    <div className="m-stats-bar-col" key={bar.label}>
                      <span className="m-stats-bar-val">{bar.km > 0 ? bar.km : '—'}</span>
                      <div
                        className={`m-stats-bar-fill ${bar.km === 0 ? 'muted' : ''}`}
                        style={{ height: `${h}px` }}
                      />
                      <span className="m-stats-bar-day">{bar.label}</span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="m-stats-kpi-grid">
              <div className="m-stats-card-sm">
                <p className="m-stats-label">Avg Pace</p>
                <div className="m-stats-kpi-val">
                  {formatPaceMinSec(stats.avgPaceSecPerKm)}{' '}
                  <span className="m-stats-kpi-unit">/km</span>
                </div>
                <div className="m-stats-kpi-sub">Weighted by distance</div>
              </div>

              <div className="m-stats-card-sm">
                <p className="m-stats-label">Moving Time</p>
                <div className="m-stats-kpi-val">{formatHoursMinutes(stats.totalDurationSec)}</div>
                <div className="m-stats-kpi-sub">Avg {avgRunHours}m / run</div>
              </div>

              <div className="m-stats-card-sm">
                <p className="m-stats-label">Elevation Gain</p>
                <div className="m-stats-kpi-val">
                  {stats.totalElevationGainMeters.toLocaleString()}{' '}
                  <span className="m-stats-kpi-unit">m</span>
                </div>
                <div className="m-stats-kpi-sub">{elePerKm} m / km</div>
              </div>

              <div className="m-stats-card-sm">
                <p className="m-stats-label">Avg Heart Rate</p>
                <div className="m-stats-kpi-val">
                  {stats.avgHeartRate ?? '—'}{' '}
                  {stats.avgHeartRate ? <span className="m-stats-kpi-unit">bpm</span> : null}
                </div>
                <div className="m-stats-kpi-sub">
                  {stats.avgHeartRate ? 'Duration-weighted' : 'No HR data'}
                </div>
              </div>
            </section>

            <section className="m-stats-card">
              <div className="m-stats-row-head">
                <p className="m-stats-label">Personal Records (PRs)</p>
                <button
                  type="button"
                  className="m-stats-more-btn"
                  data-testid="stats-prs-more"
                  onClick={() => setShowAllPrs(true)}
                >
                  More ›
                </button>
              </div>
              <div className="m-stats-pr-list">
                {stats.summaryPrCategories.map(cat => {
                  const best = cat.entries[0];
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      className="m-stats-pr-row"
                      data-testid={`stats-pr-${cat.id}`}
                      onClick={() => setSelectedId(best.activity.id)}
                    >
                      <div className="m-stats-pr-left">
                        <span className="m-stats-pr-medal">{cat.badge}</span>
                        <div style={{ textAlign: 'left', minWidth: 0 }}>
                          <div className="m-stats-pr-name">{cat.title}</div>
                          <div className="m-stats-pr-date">
                            {best.activity.name} · {best.subLabel}
                          </div>
                        </div>
                      </div>
                      <div className="m-stats-pr-val">
                        {best.valueLabel} <span className="m-stats-chev">›</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="m-stats-card">
              <div className="m-stats-row-head">
                <p className="m-stats-label">Pace Distribution</p>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>By distance</span>
              </div>
              <div style={{ marginTop: 4 }}>
                {stats.paceDistribution.map(bucket => (
                  <div className="m-stats-hist-row" key={bucket.id}>
                    <span>{bucket.label}</span>
                    <div className="m-stats-hist-bar">
                      <div
                        className="m-stats-hist-fill"
                        style={{ width: `${bucket.pct}%`, background: bucket.color }}
                      />
                    </div>
                    <span style={{ textAlign: 'right', color: 'var(--muted)' }}>{bucket.km} km</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="m-stats-card m-stats-streak-row">
              <div>
                <p className="m-stats-label">Consistency Streak</p>
                <div style={{ fontSize: 16, fontWeight: 800, marginTop: 4 }}>
                  🔥 {stats.streak.currentWeeks}{' '}
                  {stats.streak.currentWeeks === 1 ? 'Week' : 'Weeks'} Active
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  Consecutive weeks with at least 1 run
                </div>
              </div>
              <span className="m-stats-badge-accent">Best: {stats.streak.bestWeeks} wks</span>
            </section>
          </>
        )}
      </div>
    </>
  );
}
