import { useMemo, useState } from 'react';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useStore } from '../../state/store';
import type { StoredActivity } from '../../core/activity/types';
import {
  computeRunningStats,
  type StatsTimeframe,
} from '../../core/activity/stats';
import { computeRacePredictions } from '../../core/activity/predictor';
import { computeRunHealth } from '../../core/activity/trainingLoad';
import {
  convertDistance,
  distUnit,
  eleUnit,
  formatElevationValue,
  formatPaceFromSecPerKm,
  paceUnit,
} from '../../core/util/units';
import { BottomSheet } from './BottomSheet';
import { BrandLogoIcon } from './BrandLogoIcon';
import { HeaderAccountButton } from './HeaderAccountButton';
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
  const units = useStore(s => s.layout.units);
  const tf = useActivitiesStore(s => s.statsTimeframe);
  const setTf = useActivitiesStore(s => s.setStatsTimeframe);
  const hrZoneConfig = useActivitiesStore(s => s.hrZoneConfig);

  const [showAllPrs, setShowAllPrs] = useState(false);
  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>({});
  const [catLimits, setCatLimits] = useState<Record<string, number>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmRemoveAct, setConfirmRemoveAct] = useState<StoredActivity | null>(null);

  useBackHandler(showAllPrs && !selectedId, () => setShowAllPrs(false));

  const stats = useMemo(() => computeRunningStats(activities, tf, undefined, units), [activities, tf, units]);
  const racePredictions = useMemo(() => computeRacePredictions(activities), [activities]);
  const runHealth = useMemo(() => computeRunHealth(activities, Date.now(), hrZoneConfig), [activities, hrZoneConfig]);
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
            Remove <b>{confirmRemoveAct.name}</b> from your Stride Lens library?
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
          onToast={onToast}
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

  const totalDist = convertDistance(stats.totalDistanceMeters, units);
  const dUnit = distUnit(units);
  const eUnit = eleUnit(units);
  const pUnit = paceUnit(units);
  const barValues = stats.bars.map(b => ({
    label: b.label,
    val: Math.round(convertDistance(b.km * 1000, units) * 10) / 10,
  }));
  const maxBarVal = Math.max(...barValues.map(b => b.val), 0.1);
  const avgRunHours = stats.runCount > 0 ? Math.round((stats.totalDurationSec / stats.runCount) / 60) : 0;
  const displayEle = formatElevationValue(stats.totalElevationGainMeters, units);
  const elePerDist = totalDist > 0.2 ? (displayEle / totalDist).toFixed(1) : '0.0';
  const hasAnyRuns = stats.prCategories.length > 0;

  return (
    <>
      <header className="m-header">
        <div className="m-brand-group">
          <BrandLogoIcon />
          <span>Stats</span>
        </div>
        <HeaderAccountButton />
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
                  <span className="m-stats-big-num">{totalDist.toFixed(totalDist >= 100 ? 0 : 1)}</span>
                  <span className="m-stats-unit">{dUnit}</span>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>
                    {stats.runCount} {stats.runCount === 1 ? 'run' : 'runs'}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                    {totalDist > 0 && stats.runCount > 0
                      ? `Avg ${(totalDist / stats.runCount).toFixed(1)} ${dUnit} / run`
                      : 'No runs in window'}
                  </div>
                </div>
              </div>

              <div
                className={`m-stats-bars ${barValues.length > 8 ? 'dense' : ''}`}
                style={{ gridTemplateColumns: `repeat(${Math.max(1, barValues.length)}, minmax(0, 1fr))` }}
              >
                {barValues.map((bar, idx) => {
                  const h = bar.val > 0 ? Math.max(10, Math.round((bar.val / maxBarVal) * 60)) : 6;
                  return (
                    <div className="m-stats-bar-col" key={`${tf}-${idx}`}>
                      <span className="m-stats-bar-val">{bar.val > 0 ? bar.val : '—'}</span>
                      <div
                        className={`m-stats-bar-fill ${bar.val === 0 ? 'muted' : ''}`}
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
                  {formatPaceFromSecPerKm(stats.avgPaceSecPerKm, units)}{' '}
                  <span className="m-stats-kpi-unit">{pUnit}</span>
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
                  {displayEle.toLocaleString()}{' '}
                  <span className="m-stats-kpi-unit">{eUnit}</span>
                </div>
                <div className="m-stats-kpi-sub">{elePerDist} {eUnit} / {dUnit}</div>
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
                    <span style={{ textAlign: 'right', color: 'var(--muted)' }}>
                      {Math.round(convertDistance(bucket.km * 1000, units) * 10) / 10} {dUnit}
                    </span>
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

            {runHealth && (() => {
              // Map ACWR [0 .. 2.0] onto 0%..100% gauge width
              const markerPct = Math.max(2, Math.min(98, (runHealth.acwr / 2) * 100));
              const acuteDisp = Math.round(convertDistance(runHealth.acuteKm * 1000, units) * 10) / 10;
              const chronicDisp = Math.round(convertDistance(runHealth.chronicWeeklyKm * 1000, units) * 10) / 10;
              return (
                <section className="m-stats-card" data-testid="stats-run-health-card">
                  <div className="m-stats-row-head">
                    <div>
                      <p className="m-stats-label">Run Health (ACWR)</p>
                      <div style={{ fontSize: 12, fontWeight: 700, marginTop: 2 }}>
                        {runHealth.headline}
                      </div>
                    </div>
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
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

                  {/* ACWR Spectrum Bar (0.0 -> 2.0) */}
                  <div style={{ position: 'relative', height: 8, borderRadius: 999, overflow: 'hidden', display: 'flex', marginTop: 10 }}>
                    <div style={{ width: '40%', background: '#22b8f0', opacity: 0.55 }} />
                    <div style={{ width: '25%', background: '#2ed47a', opacity: 0.75 }} />
                    <div style={{ width: '10%', background: '#f59e0b', opacity: 0.75 }} />
                    <div style={{ width: '25%', background: '#ef4444', opacity: 0.7 }} />
                    <div
                      style={{
                        position: 'absolute',
                        top: -2,
                        left: `calc(${markerPct}% - 5px)`,
                        width: 10,
                        height: 12,
                        borderRadius: 3,
                        background: '#fff',
                        border: '2px solid #0b0e14',
                        boxShadow: '0 1px 4px rgba(0,0,0,0.5)',
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--muted)', marginTop: 6 }}>
                    <span>7d: <b style={{ color: 'var(--text)' }}>{acuteDisp} {dUnit}</b></span>
                    <span>Sweet spot: 0.8–1.3×</span>
                    <span>28d avg: <b style={{ color: 'var(--text)' }}>{chronicDisp} {dUnit}/wk</b></span>
                  </div>
                </section>
              );
            })()}

            {racePredictions && (
              <section className="m-stats-card" data-testid="stats-race-predictor-card">
                <div className="m-stats-row-head">
                  <div>
                    <p className="m-stats-label">Race Time Predictor</p>
                    <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                      Based on {racePredictions.anchorLabel}
                    </div>
                  </div>
                  <span style={{
                    fontSize: 10,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: racePredictions.confidence === 'high'
                      ? 'rgba(46, 212, 122, 0.14)'
                      : racePredictions.confidence === 'medium'
                        ? 'rgba(245, 158, 11, 0.14)'
                        : 'rgba(148, 163, 184, 0.16)',
                    color: racePredictions.confidence === 'high'
                      ? '#2ed47a'
                      : racePredictions.confidence === 'medium'
                        ? '#f59e0b'
                        : 'var(--muted)',
                  }}>
                    {racePredictions.confidence} confidence
                  </span>
                </div>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: 8,
                  marginTop: 10,
                }}>
                  {racePredictions.predictions.map(p => (
                    <div
                      key={p.id}
                      style={{
                        padding: '8px 6px',
                        borderRadius: 10,
                        background: 'var(--panel-2)',
                        border: '1px solid var(--line)',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase' }}>
                        {p.label}
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 800, marginTop: 3, fontVariantNumeric: 'tabular-nums' }}>
                        {p.formattedTime}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>
                        {formatPaceFromSecPerKm(p.paceSecPerKm, units)} {pUnit}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </>
  );
}
