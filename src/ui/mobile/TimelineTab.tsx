import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useStore } from '../../state/store';
import { eleUnit, formatElevationValue, formatPaceFromSecPerKm } from '../../core/util/units';
import { type StoredVideoMeta, useVideoLibraryStore } from '../../state/videoLibraryStore';
import type { ActivitySource, ActivitySport, ProviderId, StoredActivity } from '../../core/activity/types';
import type { RawArrays } from '../../core/track/pipeline';
import { computeActivityPrBadges } from '../../core/activity/stats';
import { computeRunHealth, type RunHealthSummary } from '../../core/activity/trainingLoad';
import { SHOW_EXTRA_PROVIDERS, SHOW_SAMSUNG_HEALTH } from '../../core/sync/featureFlags';
import { isSamsungSdkSupportedPlatform, openSamsungHealthApp } from '../../core/sync/samsungSdk';
import { BottomSheet } from './BottomSheet';
import { BrandLogoIcon } from './BrandLogoIcon';
import { HeaderAccountButton } from './HeaderAccountButton';
import { ProviderConnectSheet } from './ProviderConnectSheet';
import { RouteThumbnail } from './RouteThumbnail';
import { RunCardSheet } from './RunCardSheet';
import { RunDetailView } from './RunDetailView';
import { VideoPlayerSheet } from './VideoPlayerSheet';
import { useRecordingStore } from '../../state/recordingStore';

export type MobileTab = 'timeline' | 'flyover' | 'stats' | 'upload' | 'settings';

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
  onToast: (msg: string) => void;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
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
    default: return { icon: '🏃', label: 'Run' };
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

export function TimelineTab({ onNavigate, onGenerateFlyover, onToast }: Props) {
  const activities = useActivitiesStore(s => s.activities);
  const units = useStore(s => s.layout.units);
  const providers = useActivitiesStore(s => s.providers);
  const hrZoneConfig = useActivitiesStore(s => s.hrZoneConfig);
  const renameActivity = useActivitiesStore(s => s.renameActivity);
  const removeActivity = useActivitiesStore(s => s.removeActivity);
  const syncingStrava = useActivitiesStore(s => s.syncingStrava);
  const syncStrava = useActivitiesStore(s => s.syncStrava);
  const syncingSamsungSdk = useActivitiesStore(s => s.syncingSamsungSdk);
  const syncSamsungSdk = useActivitiesStore(s => s.syncSamsungSdk);
  const syncingGarmin = useActivitiesStore(s => s.syncingGarmin);
  const syncGarmin = useActivitiesStore(s => s.syncGarmin);
  const samsungSyncAlert = useActivitiesStore(s => s.samsungSyncAlert);
  const dismissSamsungSyncAlert = useActivitiesStore(s => s.dismissSamsungSyncAlert);
  const isAndroidSamsungSdk = isSamsungSdkSupportedPlatform();
  const canSyncAny =
    providers.strava.connected ||
    providers.garmin.connected ||
    (providers.samsung.connected && isAndroidSamsungSdk);
  const isSyncing = syncingStrava || syncingSamsungSdk || syncingGarmin;

  const anyConnected = providers.strava.connected || providers.samsung.connected || providers.garmin.connected;
  const showEmpty = activities.length === 0 && !anyConnected;
  const prBadgesByActivity = useMemo(() => computeActivityPrBadges(activities), [activities]);

  const [filterOpen, setFilterOpen] = useState(false);
  const [preset, setPreset] = useState<DatePreset>('all');
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [prOnly, setPrOnly] = useState(false);
  const [confirmRemoveAct, setConfirmRemoveAct] = useState<StoredActivity | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [shareCardAct, setShareCardAct] = useState<StoredActivity | null>(null);
  const [shareCardStreams, setShareCardStreams] = useState<RawArrays | null>(null);
  const [viewingVideo, setViewingVideo] = useState<StoredVideoMeta | null>(null);
  const [setupProvider, setSetupProvider] = useState<ProviderId | null>(null);
  const [pwaHelpOpen, setPwaHelpOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null>(null);
  const [isStandalone, setIsStandalone] = useState(() =>
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true),
  );
  const showAddPwa = !Capacitor.isNativePlatform() && !isStandalone;

  useEffect(() => {
    if (!showAddPwa) return;
    const isPhoneBrowser = /Android|iPhone|iPod/i.test(navigator.userAgent);
    if (!isPhoneBrowser) return;
    const seenKey = 'stridelens:install_prompt_seen';
    try {
      if (localStorage.getItem(seenKey)) return;
    } catch {
      return;
    }
    const timer = setTimeout(() => {
      setPwaHelpOpen(true);
      try {
        localStorage.setItem(seenKey, '1');
      } catch {
        // ignore storage errors
      }
    }, 1600);
    return () => clearTimeout(timer);
  }, [showAddPwa]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as unknown as { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> });
    };
    const onInstalled = () => {
      setIsStandalone(true);
      setInstallPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleAddPwa = () => {
    setPwaHelpOpen(true);
  };
  const videos = useVideoLibraryStore(s => s.videos);

  const selectedActivity = useMemo(
    () => (selectedId ? activities.find(a => a.id === selectedId) ?? null : null),
    [activities, selectedId],
  );

  const availableYears = useMemo(() => {
    const yrs = new Set<number>();
    for (const a of activities) {
      if (Number.isFinite(a.startTime) && a.startTime > 0) {
        yrs.add(new Date(a.startTime).getFullYear());
      }
    }
    return Array.from(yrs).sort((a, b) => b - a);
  }, [activities]);

  const { filtered: dateFiltered, filterLabel: dateFilterLabel } = useMemo(() => {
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

  const filtered = useMemo(
    () => (prOnly ? dateFiltered.filter(a => prBadgesByActivity.has(a.id)) : dateFiltered),
    [dateFiltered, prOnly, prBadgesByActivity],
  );
  const filterLabel = prOnly ? `${dateFilterLabel} · PRs` : dateFilterLabel;

  const runHealthByActivity = useMemo(() => {
    const map = new Map<string, RunHealthSummary>();
    for (const a of filtered) {
      if (!Number.isFinite(a.startTime)) continue;
      const health = computeRunHealth(activities, a.startTime, hrZoneConfig);
      if (health) map.set(a.id, health);
    }
    return map;
  }, [activities, filtered, hrZoneConfig]);

  const removeConfirmSheet = (
    <BottomSheet
      open={Boolean(confirmRemoveAct)}
      onClose={() => setConfirmRemoveAct(null)}
      testId="confirm-remove-run-sheet"
    >
      {confirmRemoveAct && (
        <>
          <b style={{ fontSize: 16, color: '#ff7a7a' }}>🗑️ Remove Run?</b>
          <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
            Remove <b>{confirmRemoveAct.name}</b> and its cached GPS stream from this device? This action cannot be undone.
          </p>
          <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
            <button className="m-btn-outline" style={{ flex: 1 }} onClick={() => setConfirmRemoveAct(null)}>
              Cancel
            </button>
            <button
              className="m-btn-primary"
              data-testid="confirm-remove-run-btn"
              style={{
                flex: 1,
                background: 'linear-gradient(135deg, #e53935, #ff5252)',
                boxShadow: '0 4px 14px rgba(229, 57, 53, 0.32)',
              }}
              onClick={() => {
                const target = confirmRemoveAct;
                setConfirmRemoveAct(null);
                if (selectedId === target.id) {
                  setSelectedId(null);
                  void removeActivity(target.id);
                } else {
                  setRemovingId(target.id);
                  setTimeout(() => {
                    void removeActivity(target.id);
                    setRemovingId(cur => (cur === target.id ? null : cur));
                  }, 340);
                }
              }}
            >
              Remove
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
          onBack={() => setSelectedId(null)}
          onGenerateFlyover={onGenerateFlyover}
          onRequestRemove={act => setConfirmRemoveAct(act)}
          onToast={onToast}
        />
        {removeConfirmSheet}
      </>
    );
  }

  return (
    <>
      <header className="m-header">
        <div className="m-brand-group">
          <BrandLogoIcon />
          <span>Stride Lens</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {showAddPwa && (
            <button
              className="m-pill-btn"
              data-testid="timeline-add-pwa-btn"
              onClick={handleAddPwa}
              style={{ gap: 5 }}
            >
              <span>+ Get App</span>
              <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden>
                <path d="M17.6 9.48l1.84-3.18c.16-.31.04-.69-.26-.85-.29-.15-.65-.06-.83.22l-1.88 3.24a11.43 11.43 0 0 0-8.94 0L5.65 5.67c-.19-.29-.55-.38-.84-.22-.3.16-.42.54-.26.85l1.84 3.18C3.58 11.01 1.71 13.84 1.5 17.13h21c-.21-3.29-2.08-6.12-4.9-7.65zM7 14.5a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm10 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2z" />
              </svg>
              <span style={{ opacity: 0.45, fontSize: 10 }}>/</span>
              <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden>
                <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z" />
              </svg>
            </button>
          )}
          <HeaderAccountButton />
        </div>
      </header>

      <div className="m-scroll">
        {showEmpty ? (
          <div className="m-empty-card" data-testid="timeline-empty-card">
            <div className="m-empty-icon">🔗</div>
            <h3>Connect a Fitness Provider</h3>
            <p>
              {SHOW_EXTRA_PROVIDERS
                ? <>Sync your runs directly from <b>Garmin, Samsung Health, or Strava</b> to view your timeline and generate 3D flyovers.</>
                : SHOW_SAMSUNG_HEALTH
                  ? <>Sync your runs directly from <b>Garmin</b> or <b>Samsung Health</b> to view your timeline and generate 3D flyovers.</>
                  : <>Sync your runs directly from <b>Garmin</b> to view your timeline and generate 3D flyovers.</>}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
              <button className="m-btn-outline" data-testid="empty-connect-garmin" onClick={() => setSetupProvider('garmin')}>
                <span>Connect Garmin</span>
              </button>
              {SHOW_SAMSUNG_HEALTH && (
                <button
                  className="m-btn-outline"
                  data-testid="empty-connect-samsung"
                  aria-disabled={!isAndroidSamsungSdk}
                  style={!isAndroidSamsungSdk ? { opacity: 0.55 } : undefined}
                  onClick={() => {
                    if (!isAndroidSamsungSdk) {
                      onToast('Samsung Health direct sync is only available in the Android app. Import a Samsung ZIP in Import.');
                      return;
                    }
                    setSetupProvider('samsung');
                  }}
                >
                  <span>{isAndroidSamsungSdk ? 'Connect Samsung Health' : 'Connect Samsung Health (Android Only)'}</span>
                </button>
              )}
              {SHOW_EXTRA_PROVIDERS && (
                <button className="m-btn-outline" data-testid="empty-connect-strava" onClick={() => setSetupProvider('strava')}>
                  <span>Connect Strava</span>
                </button>
              )}
            </div>
            <button className="m-btn-ghost" onClick={() => onNavigate('upload')}>
              Or upload files manually
            </button>
          </div>
        ) : activities.length === 0 ? (
          <div className="m-empty-card" data-testid="timeline-no-runs-card">
            <div className="m-empty-icon">🏃</div>
            <h3>No Activities Imported Yet</h3>
            <p>
              Connected accounts sync automatically, or you can connect another provider below.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
              {([
                { id: 'garmin', label: 'Garmin', connectLabel: 'Connect Garmin' },
                ...(SHOW_SAMSUNG_HEALTH
                  ? ([
                      {
                        id: 'samsung',
                        label: 'Samsung Health',
                        connectLabel: isAndroidSamsungSdk ? 'Connect Samsung Health' : 'Connect Samsung Health (Android Only)',
                      },
                    ] as const)
                  : []),
                ...(SHOW_EXTRA_PROVIDERS
                  ? ([
                      { id: 'strava', label: 'Strava', connectLabel: 'Connect Strava' },
                    ] as const)
                  : []),
              ] as const).map(p => {
                const isConnected = providers[p.id].connected;
                if (isConnected) {
                  const pSyncing =
                    (p.id === 'garmin' && syncingGarmin) ||
                    (p.id === 'samsung' && syncingSamsungSdk) ||
                    (p.id === 'strava' && syncingStrava);
                  const canResync = p.id !== 'samsung' || isAndroidSamsungSdk;
                  return (
                    <div
                      key={p.id}
                      data-testid={`no-runs-status-${p.id}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '8px 12px',
                        borderRadius: 12,
                        border: '1px solid rgba(46, 212, 122, 0.35)',
                        background: 'rgba(46, 212, 122, 0.08)',
                        fontSize: 13,
                        fontWeight: 600,
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <span
                          aria-hidden
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: '#2ed47a',
                            boxShadow: '0 0 6px rgba(46, 212, 122, 0.7)',
                          }}
                        />
                        {p.label}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 11, color: '#2ed47a', fontWeight: 700 }}>Connected</span>
                        {canResync && (
                          <button
                            type="button"
                            className="m-pill-btn"
                            data-testid={`no-runs-resync-${p.id}`}
                            disabled={pSyncing}
                            style={{ padding: '4px 10px', fontSize: 11 }}
                            onClick={async () => {
                              try {
                                const res = p.id === 'garmin'
                                  ? await syncGarmin()
                                  : p.id === 'samsung'
                                    ? await syncSamsungSdk({ full: true })
                                    : await syncStrava({ full: true });
                                onToast(
                                  res.added > 0
                                    ? `Synced ${res.added} ${res.added === 1 ? 'activity' : 'activities'} from ${p.label}`
                                    : `No new activities found in ${p.label}`,
                                );
                              } catch (err) {
                                onToast((err as Error).message || `Failed to sync ${p.label}`);
                              }
                            }}
                          >
                            {pSyncing ? 'Syncing…' : 'Resync'}
                          </button>
                        )}
                      </span>
                    </div>
                  );
                }
                const isSamsungWebDisabled = p.id === 'samsung' && !isAndroidSamsungSdk;
                return (
                  <button
                    key={p.id}
                    className="m-btn-outline"
                    data-testid={`no-runs-connect-${p.id}`}
                    aria-disabled={isSamsungWebDisabled}
                    style={isSamsungWebDisabled ? { opacity: 0.55 } : undefined}
                    onClick={() => {
                      if (isSamsungWebDisabled) {
                        onToast('Samsung Health direct sync is only available in the Android app. Import a Samsung ZIP in Import.');
                        return;
                      }
                      setSetupProvider(p.id);
                    }}
                  >
                    <span>{p.connectLabel}</span>
                  </button>
                );
              })}
            </div>
            <button className="m-btn-ghost" onClick={() => onNavigate('upload')}>
              Upload workout files manually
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
                <button
                  type="button"
                  className="m-pill-btn"
                  data-testid="timeline-pr-filter-btn"
                  aria-pressed={prOnly}
                  aria-label="Filter PR runs only"
                  title="PR runs only"
                  style={{
                    width: 32,
                    padding: 0,
                    justifyContent: 'center',
                    borderColor: prOnly ? '#FFC800' : undefined,
                    background: prOnly ? 'rgba(255, 200, 0, 0.16)' : undefined,
                    color: prOnly ? '#FFC800' : undefined,
                  }}
                  onClick={() => setPrOnly(v => !v)}
                >
                  <span aria-hidden style={{ fontSize: 13 }}>🥇</span>
                </button>
                {canSyncAny && (
                  <button
                    className="m-pill-btn"
                    data-testid="timeline-sync-btn"
                    disabled={isSyncing}
                    onClick={() => {
                      if (providers.strava.connected) void syncStrava().catch(() => {});
                      if (providers.garmin.connected) void syncGarmin().catch(() => {});
                      if (providers.samsung.connected && isAndroidSamsungSdk) {
                        void syncSamsungSdk().catch(() => {});
                      }
                    }}
                  >
                    {isSyncing ? 'Syncing…' : '↻ Sync'}
                  </button>
                )}
              </div>
            </div>

            {SHOW_SAMSUNG_HEALTH && isAndroidSamsungSdk && samsungSyncAlert !== 'none' && (
              <div
                data-testid="samsung-sync-alert-card"
                style={{
                  marginBottom: 10,
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: 'rgba(251, 191, 36, 0.08)',
                  border: '1px solid rgba(251, 191, 36, 0.30)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ fontSize: 12, lineHeight: 1.4, color: 'var(--text)' }}>
                    <b style={{ color: '#fbbf24' }}>
                      {samsungSyncAlert === 'asleep'
                        ? 'Samsung Health is asleep in the background'
                        : 'Samsung Health needs an update'}
                    </b>
                    <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                      {samsungSyncAlert === 'asleep'
                        ? 'Open Samsung Health once (or Force Stop & reopen), then tap Retry.'
                        : 'Update Samsung Health in Play Store or Galaxy Store to sync runs.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Dismiss Samsung Health notice"
                    onClick={dismissSamsungSyncAlert}
                    style={{ background: 'none', border: 0, color: 'var(--muted)', fontSize: 14, cursor: 'pointer', padding: '0 2px', lineHeight: 1 }}
                  >
                    ✕
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="m-pill-btn"
                    style={{ height: 30, padding: '0 10px', fontSize: 11, fontWeight: 700 }}
                    onClick={() => void openSamsungHealthApp()}
                  >
                    Open Samsung Health
                  </button>
                  <button
                    type="button"
                    className="m-pill-btn"
                    disabled={syncingSamsungSdk}
                    style={{ height: 30, padding: '0 10px', fontSize: 11, fontWeight: 700 }}
                    onClick={() => void syncSamsungSdk().catch(() => {})}
                  >
                    {syncingSamsungSdk ? 'Syncing…' : '↻ Retry'}
                  </button>
                </div>
              </div>
            )}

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
                <article
                  key={act.id}
                  className={`m-run-card${removingId === act.id ? ' removing' : ''}`}
                  data-testid="timeline-run-card"
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    if (editingId !== act.id) setSelectedId(act.id);
                  }}
                >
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
                    {editingId === act.id ? (
                      <div className="m-run-title-edit" onClick={e => e.stopPropagation()}>
                        <input
                          type="text"
                          className="m-run-title-input"
                          data-testid="edit-run-title-input"
                          value={editingText}
                          maxLength={80}
                          autoFocus
                          aria-label="Edit run title"
                          onChange={e => setEditingText(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              void renameActivity(act.id, editingText);
                              setEditingId(null);
                            } else if (e.key === 'Escape') {
                              setEditingId(null);
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="m-run-title-save"
                          data-testid="save-run-title-btn"
                          aria-label="Save run title"
                          onClick={() => {
                            void renameActivity(act.id, editingText);
                            setEditingId(null);
                          }}
                        >
                          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </button>
                      </div>
                    ) : (
                      <div className="m-run-title-row">
                        <div className="m-run-title">{act.name}</div>
                        <button
                          type="button"
                          className="m-run-title-edit-btn"
                          data-testid="edit-run-title-btn"
                          aria-label="Rename run"
                          title="Rename run"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingId(act.id);
                            setEditingText(act.name);
                          }}
                        >
                          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                          </svg>
                        </button>
                      </div>
                    )}
                    {(() => {
                      const badges = prBadgesByActivity.get(act.id);
                      if (!badges || badges.length === 0) return null;
                      const shown = badges.slice(0, 2);
                      const extra = badges.length - shown.length;
                      return (
                        <div className="m-pr-strip" data-testid="timeline-pr-strip">
                          {shown.map(b => {
                            const medal = b.rank === 1 ? '🥇' : b.rank === 2 ? '🥈' : '🥉';
                            const label = b.rank === 1 ? `${b.badge} PR` : `${b.badge} #${b.rank}`;
                            return (
                              <span key={b.categoryId} className={`m-pr-pill rank-${b.rank}`}>
                                {medal} {label} · {b.valueLabel}
                              </span>
                            );
                          })}
                          {extra > 0 && <span className="m-pr-pill">+{extra} more</span>}
                        </div>
                      );
                    })()}
                    {(() => {
                      const health = runHealthByActivity.get(act.id);
                      if (!health) return null;
                      return (
                        <div className="m-pr-strip" data-testid={`timeline-health-${act.id}`}>
                          <span
                            className="m-pr-pill"
                            style={{
                              borderColor: `${health.color}55`,
                              background: `${health.color}18`,
                              color: health.color,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                            }}
                          >
                            <span style={{ width: 6, height: 6, borderRadius: '50%', background: health.color }} />
                            {health.badge} {health.acwr.toFixed(2)}×
                          </span>
                        </div>
                      );
                    })()}
                    <div className="m-run-stats">
                      <div className="m-stat-col">
                        <b>{formatDuration(act.durationSec)}</b>
                        <span>Time</span>
                      </div>
                      <div className="m-stat-col">
                        <b>{formatPaceFromSecPerKm(act.avgPaceSecPerKm, units)}</b>
                        <span>Pace</span>
                      </div>
                      <div className="m-stat-col">
                        <b>+{formatElevationValue(act.elevationGainMeters, units)}{eleUnit(units)}</b>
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
                        data-testid="remove-run-btn"
                        style={{
                          padding: '4px 8px',
                          fontSize: 11,
                          color: '#ff7a7a',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                        onClick={(e) => { e.stopPropagation(); setConfirmRemoveAct(act); }}
                        title="Remove from timeline"
                      >
                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          <path d="M10 11v6" />
                          <path d="M14 11v6" />
                          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                        </svg>
                        <span>Remove</span>
                      </button>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {(() => {
                          const latestVideo = videos.find(v => v.activityId === act.id);
                          if (!latestVideo) return null;
                          return (
                            <button
                              type="button"
                              className="m-pill-btn"
                              data-testid="timeline-view-video-btn"
                              style={{
                                height: 30,
                                padding: '0 10px',
                                fontSize: 11,
                                fontWeight: 700,
                                borderColor: 'rgba(46, 212, 122, 0.45)',
                                color: '#2ed47a',
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setViewingVideo(latestVideo);
                              }}
                            >
                              ▶ View Video
                            </button>
                          );
                        })()}
                        <button
                          type="button"
                          className="m-pill-btn"
                          data-testid={`timeline-share-card-${act.id}`}
                          style={{ height: 30, padding: '0 10px', fontSize: 11, fontWeight: 700 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setShareCardAct(act);
                            setShareCardStreams(null);
                            void useActivitiesStore.getState().loadActivityStreams(act.id)
                              .then(res => setShareCardStreams(res))
                              .catch(() => {});
                          }}
                        >
                          <span>Share</span>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <circle cx="18" cy="5" r="3" />
                            <circle cx="6" cy="12" r="3" />
                            <circle cx="18" cy="19" r="3" />
                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                          </svg>
                        </button>
                        <button
                          className="m-btn-flyover-sm"
                          onClick={(e) => { e.stopPropagation(); onGenerateFlyover(act); }}
                        >
                          <span>Generate Flyover</span>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <polygon points="5 3 19 12 5 21 5 3" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </>
        )}
      </div>

      {removeConfirmSheet}

      {shareCardAct && (() => {
        const topPr = (prBadgesByActivity.get(shareCardAct.id) ?? [])[0];
        return (
          <RunCardSheet
            open={true}
            activity={shareCardAct}
            streams={shareCardStreams}
            units={units}
            prLabel={topPr ? `${topPr.rank === 1 ? '🥇' : topPr.rank === 2 ? '🥈' : '🥉'} ${topPr.badge} PR · ${topPr.valueLabel}` : null}
            onClose={() => setShareCardAct(null)}
            onToast={onToast}
          />
        );
      })()}

      <VideoPlayerSheet
        video={viewingVideo}
        onClose={() => setViewingVideo(null)}
      />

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

      <ProviderConnectSheet
        provider={setupProvider}
        onClose={() => setSetupProvider(null)}
        onNavigate={onNavigate}
        onToast={onToast}
      />

      <BottomSheet
        open={pwaHelpOpen}
        onClose={() => setPwaHelpOpen(false)}
        testId="pwa-install-sheet"
      >
        <b style={{ fontSize: 16 }}>Install Stride Lens App</b>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <b style={{ fontSize: 13 }}>iPhone / iPad (Safari, Chrome &amp; Brave)</b>
            <ol style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.55, margin: '4px 0 0', paddingLeft: 18 }}>
              <li>In <b>Safari</b>, tap <b>Share (↑)</b> at the bottom; in <b>Chrome</b>, tap <b>Share (↑)</b> in the address bar; in <b>Brave</b>, tap <b>⋯ → Share</b>.</li>
              <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
            </ol>
          </div>
          <div>
            <b style={{ fontSize: 13 }}>Android (Release APK)</b>
            <ol style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.55, margin: '4px 0 0', paddingLeft: 18 }}>
              <li>
                Download the latest APK:{' '}
                <a
                  href="https://drive.google.com/file/d/15Sv_PWelc9SH_ZaAamTItxLKbh_eTWoL/view?usp=sharing"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--accent)', fontWeight: 600 }}
                >
                  Download Stride Lens APK
                </a>
              </li>
              <li>Open the downloaded file and allow <b>Install unknown apps</b> if prompted.</li>
              <li>If Play Protect warns about an unverified app, tap <b>More details → Install anyway</b>.</li>
            </ol>
            <p style={{ fontSize: 11, color: 'var(--muted)', margin: '4px 0 0' }}>
              {installPrompt ? (
                <button
                  type="button"
                  onClick={() => {
                    void installPrompt.prompt();
                    setInstallPrompt(null);
                  }}
                  style={{ background: 'none', border: 'none', color: 'var(--accent)', padding: 0, font: 'inherit', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
                >
                  Or install Android Web PWA directly
                </button>
              ) : (
                <>(Or in Android Chrome, tap <b>⋮ → Install app</b> to use the Web PWA.)</>
              )}
            </p>
          </div>
        </div>
        <button className="m-btn-primary" onClick={() => setPwaHelpOpen(false)}>
          Got it
        </button>
      </BottomSheet>

      <RecordFab />
    </>
  );
}

function RecordFab() {
  const status = useRecordingStore(s => s.status);
  const openRecorder = useRecordingStore(s => s.openRecorder);
  if (status === 'recording' || status === 'paused') {
    return null; // Persistent LiveRecordingBanner in MobileShell takes over
  }

  return (
    <button
      type="button"
      className="m-record-fab"
      data-testid="record-run-fab"
      onClick={openRecorder}
    >
      <span className="m-record-fab-dot" aria-hidden="true" />
      <span>Record Run</span>
    </button>
  );
}
