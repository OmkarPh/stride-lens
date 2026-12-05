import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { ProviderId } from '../../core/activity/types';
import { SHOW_EXTRA_PROVIDERS, SHOW_SAMSUNG_HEALTH } from '../../core/sync/featureFlags';
import { isSamsungSdkSupportedPlatform } from '../../core/sync/samsungSdk';
import { buildDefaultZones, DEFAULT_RUNNER_AGE, type HrZoneConfig } from '../../core/activity/zones';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useVideoLibraryStore } from '../../state/videoLibraryStore';
import { DEFAULT_SETTINGS, useStore } from '../../state/store';
import { DEFAULT_LAYOUT } from '../../core/overlays/schema';
import { getDiagnosticStats, recordAction, shareDiagnosticReport } from '../../core/diagnostics/logger';
import { BottomSheet } from './BottomSheet';
import { DevDiagnosticsSheet } from './DevDiagnosticsSheet';
import { ProviderConnectSheet } from './ProviderConnectSheet';
import { SavedVideosSheet } from './SavedVideosSheet';
import type { MobileTab } from './TimelineTab';

interface Props {
  onNavigate: (tab: MobileTab) => void;
  onToast: (msg: string) => void;
  openGarminSetupSignal?: number;
}

export function SettingsTab({ onNavigate, onToast, openGarminSetupSignal }: Props) {
  const theme = useStore(s => s.theme);
  const setTheme = useStore(s => s.setTheme);
  const settings = useStore(s => s.settings);
  const setSettings = useStore(s => s.setSettings);
  const setLayout = useStore(s => s.setLayout);
  const providers = useActivitiesStore(s => s.providers);
  const disconnectProvider = useActivitiesStore(s => s.disconnectProvider);
  const thumbnailZoom = useActivitiesStore(s => s.thumbnailZoom);
  const setThumbnailZoom = useActivitiesStore(s => s.setThumbnailZoom);
  const hrZoneConfig = useActivitiesStore(s => s.hrZoneConfig);
  const setHrZoneConfig = useActivitiesStore(s => s.setHrZoneConfig);
  const activitiesCount = useActivitiesStore(s => s.activities.length);
  const clearAllActivities = useActivitiesStore(s => s.clearAllActivities);
  const videos = useVideoLibraryStore(s => s.videos);
  const savedVideosCount = videos.filter(v => v.bookmarked).length;
  const cachedVideosCount = videos.filter(v => !v.bookmarked).length;

  const [setupProvider, setSetupProvider] = useState<ProviderId | null>(null);
  const [confirmDisconnectProvider, setConfirmDisconnectProvider] = useState<ProviderId | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [zonesOpen, setZonesOpen] = useState(false);
  const [videosOpen, setVideosOpen] = useState(false);
  const [draftZones, setDraftZones] = useState<HrZoneConfig>(hrZoneConfig);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportNote, setReportNote] = useState('');
  const [devOpen, setDevOpen] = useState(false);
  const [devTaps, setDevTaps] = useState(0);
  const syncingStrava = useActivitiesStore(s => s.syncingStrava);
  const syncStrava = useActivitiesStore(s => s.syncStrava);
  const syncingSamsungSdk = useActivitiesStore(s => s.syncingSamsungSdk);
  const syncSamsungSdk = useActivitiesStore(s => s.syncSamsungSdk);
  const syncingGarmin = useActivitiesStore(s => s.syncingGarmin);
  const syncGarmin = useActivitiesStore(s => s.syncGarmin);
  const isAndroidSamsungSdk = isSamsungSdkSupportedPlatform();

  useEffect(() => {
    if (openGarminSetupSignal && openGarminSetupSignal > 0) {
      setSetupProvider('garmin');
    }
  }, [openGarminSetupSignal]);

  const isDark = theme === 'dark' || (theme === 'system'
    && typeof document !== 'undefined'
    && document.documentElement.getAttribute('data-theme') !== 'light');

  const handleProviderTap = (id: ProviderId) => {
    if (id === 'samsung' && !isAndroidSamsungSdk && !providers.samsung.connected) {
      onToast('Samsung Health direct sync is only available in the Android app. Import a Samsung ZIP in Upload.');
      return;
    }
    if (providers[id].connected) {
      setConfirmDisconnectProvider(id);
    } else {
      setSetupProvider(id);
    }
  };

  return (
    <>
      <header className="m-header">
        <div className="m-brand-group">
          <span>Settings</span>
        </div>
        <span style={{ fontSize: 11, color: 'var(--muted)' }}>Sync & Prefs</span>
      </header>

      <div className="m-scroll">
        <div className="m-settings-title">Connected Fitness Apps</div>
        <div className="m-settings-group">
          {SHOW_EXTRA_PROVIDERS && (
            <div className="m-settings-item">
              <div className="m-settings-info">
                <b>Strava</b>
                <p>OAuth 2.0 auto-sync for runs & streams</p>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {providers.strava.connected && (
                  <button
                    className="m-pill-btn"
                    disabled={syncingStrava}
                    onClick={() => {
                      void syncStrava().then(({ added }) => {
                        onToast(added > 0 ? `Synced ${added} new Strava ${added === 1 ? 'run' : 'runs'}` : 'Strava is up to date');
                      }).catch((err: Error) => onToast(err.message));
                    }}
                  >
                    {syncingStrava ? 'Syncing…' : 'Sync'}
                  </button>
                )}
                <button
                  className={`m-btn-connect ${providers.strava.connected ? 'connected' : 'unconnected'}`}
                  data-testid="connect-strava"
                  onClick={() => handleProviderTap('strava')}
                >
                  {providers.strava.connected ? 'Connected ✓' : 'Connect'}
                </button>
              </div>
            </div>
          )}

          {SHOW_SAMSUNG_HEALTH && (
            <div className="m-settings-item">
              <div className="m-settings-info">
                <b>Samsung Health</b>
                <p>{isAndroidSamsungSdk ? 'Direct on-device sync via Samsung Health SDK' : 'Android app only · use Upload tab for ZIP export'}</p>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {providers.samsung.connected && isAndroidSamsungSdk && (
                  <button
                    className="m-pill-btn"
                    disabled={syncingSamsungSdk}
                    onClick={() => {
                      void syncSamsungSdk({ full: true }).then(({ added }) => {
                        onToast(added > 0 ? `Synced ${added} new Samsung Health ${added === 1 ? 'run' : 'runs'}` : 'Samsung Health is up to date');
                      }).catch((err: Error) => onToast(err.message));
                    }}
                  >
                    {syncingSamsungSdk ? 'Syncing…' : 'Sync'}
                  </button>
                )}
                <button
                  className={`m-btn-connect ${providers.samsung.connected ? 'connected' : 'unconnected'}`}
                  data-testid="connect-samsung"
                  aria-disabled={!isAndroidSamsungSdk && !providers.samsung.connected}
                  style={!isAndroidSamsungSdk && !providers.samsung.connected ? { opacity: 0.55 } : undefined}
                  onClick={() => handleProviderTap('samsung')}
                >
                  {providers.samsung.connected ? 'Connected ✓' : isAndroidSamsungSdk ? 'Connect' : 'Android Only'}
                </button>
              </div>
            </div>
          )}

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Garmin Connect</b>
              <p>Personal API Key sync (or .FIT upload)</p>
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {providers.garmin.connected && (
                <>
                  <button
                    className="m-pill-btn"
                    onClick={() => setSetupProvider('garmin')}
                  >
                    Edit Key
                  </button>
                  <button
                    className="m-pill-btn"
                    disabled={syncingGarmin}
                    onClick={() => {
                      void syncGarmin().then(({ added }) => {
                        onToast(added > 0 ? `Synced ${added} new Garmin ${added === 1 ? 'run' : 'runs'}` : 'Garmin is up to date');
                      }).catch((err: Error) => onToast(err.message));
                    }}
                  >
                    {syncingGarmin ? 'Syncing…' : 'Sync'}
                  </button>
                </>
              )}
              <button
                className={`m-btn-connect ${providers.garmin.connected ? 'connected' : 'unconnected'}`}
                data-testid="connect-garmin"
                onClick={() => handleProviderTap('garmin')}
              >
                {providers.garmin.connected ? 'Connected ✓' : 'Connect'}
              </button>
            </div>
          </div>
        </div>

        <div className="m-settings-title">App Preferences</div>
        <div className="m-settings-group">
          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Appearance</b>
              <p>Choose dark or light theme</p>
            </div>
            <div className="m-theme-segmented">
              <button
                className={`m-theme-btn ${isDark ? 'active' : ''}`}
                data-testid="settings-theme-dark"
                onClick={() => setTheme('dark')}
              >
                🌙 Dark
              </button>
              <button
                className={`m-theme-btn ${!isDark ? 'active' : ''}`}
                data-testid="settings-theme-light"
                onClick={() => setTheme('light')}
              >
                ☀️ Light
              </button>
            </div>
          </div>

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Units</b>
              <p>Metric (km, m)</p>
            </div>
            <span style={{ fontWeight: 700, fontSize: 13 }}>Metric</span>
          </div>

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Default Video Length</b>
              <p>Standard social media length (10–90 s)</p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="m-pill-btn"
                aria-label="Decrease default video length"
                style={{ width: 30, padding: 0, justifyContent: 'center' }}
                disabled={settings.durationS <= 10}
                onClick={() => setSettings({ durationS: Math.max(10, settings.durationS - 1) })}
              >
                −
              </button>
              <input
                type="number"
                min={10}
                max={90}
                aria-label="Default video length in seconds"
                data-testid="settings-default-duration-input"
                value={settings.durationS}
                onChange={e => {
                  const val = Math.round(Number(e.target.value));
                  if (!Number.isFinite(val)) return;
                  setSettings({ durationS: Math.min(90, Math.max(10, val)) });
                }}
                style={{
                  width: 48,
                  height: 30,
                  textAlign: 'center',
                  borderRadius: 8,
                  border: '1px solid var(--line)',
                  background: 'var(--panel-2)',
                  color: 'var(--text)',
                  fontWeight: 700,
                  fontSize: 13,
                }}
              />
              <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>s</span>
              <button
                type="button"
                className="m-pill-btn"
                aria-label="Increase default video length"
                style={{ width: 30, padding: 0, justifyContent: 'center' }}
                disabled={settings.durationS >= 90}
                onClick={() => setSettings({ durationS: Math.min(90, settings.durationS + 1) })}
              >
                +
              </button>
            </div>
          </div>

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Thumbnail Zoom</b>
              <p>Route framing on Timeline cards</p>
            </div>
            <div className="m-theme-segmented">
              {([
                { id: 'close', label: 'Close' },
                { id: 'balanced', label: 'Balanced' },
                { id: 'wide', label: 'Wide' },
              ] as const).map(opt => (
                <button
                  key={opt.id}
                  className={`m-theme-btn ${thumbnailZoom === opt.id ? 'active' : ''}`}
                  data-testid={`settings-thumb-zoom-${opt.id}`}
                  onClick={() => { recordAction('settings:thumb_zoom', { zoom: opt.id }); setThumbnailZoom(opt.id); }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Running Zones</b>
              <p>Age {hrZoneConfig.age} · Max HR {hrZoneConfig.maxHr} bpm · 5 HR zones</p>
            </div>
            <button
              className="m-pill-btn"
              data-testid="settings-edit-zones-btn"
              onClick={() => {
                setDraftZones({
                  ...hrZoneConfig,
                  zones: hrZoneConfig.zones.map(z => ({ ...z })),
                });
                setZonesOpen(true);
              }}
            >
              Edit
            </button>
          </div>

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Reset Preferences</b>
              <p>Restore theme, thumbnail zoom &amp; studio defaults</p>
            </div>
            <button
              className="m-pill-btn"
              data-testid="settings-reset-prefs-btn"
              style={{
                borderColor: 'rgba(255,122,122,0.45)',
                color: '#ff7a7a',
              }}
              onClick={() => setConfirmResetOpen(true)}
            >
              ↺ Reset
            </button>
          </div>
          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Share iPhone / Web PWA</b>
              <p>Open in iPhone Safari → Share → Add to Home Screen</p>
            </div>
            <button
              className="m-pill-btn"
              data-testid="settings-share-pwa-btn"
              onClick={() => {
                const pwaUrl = (import.meta.env.VITE_PUBLIC_PWA_URL as string | undefined)?.trim()
                  || (Capacitor.isNativePlatform() ? 'https://omkarph.github.io/stride-lens/' : `${window.location.origin}${window.location.pathname}`);
                const text = `Try StrideLens on iPhone or Web: ${pwaUrl} (in iPhone Safari tap Share → Add to Home Screen)`;
                if (navigator.share) {
                  void navigator.share({ title: 'StrideLens', text, url: pwaUrl }).catch(() => {});
                } else if (navigator.clipboard) {
                  void navigator.clipboard.writeText(pwaUrl).then(() => onToast('PWA link copied!')).catch(() => {});
                } else {
                  onToast(pwaUrl);
                }
              }}
            >
              Share Link
            </button>
          </div>
        </div>

        <div className="m-settings-title">Local Storage & Debug</div>
        <div className="m-settings-group">
          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Saved Videos</b>
              <p>{savedVideosCount} saved · {cachedVideosCount} cached (max 4)</p>
            </div>
            <button
              className="m-pill-btn"
              data-testid="settings-saved-videos-btn"
              onClick={() => setVideosOpen(true)}
            >
              View
            </button>
          </div>

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Share Diagnostic Report</b>
              <p>Generate app logs &amp; device info for bug reports</p>
            </div>
            <button
              className="m-pill-btn"
              data-testid="settings-share-report-btn"
              onClick={() => setReportOpen(true)}
            >
              Report
            </button>
          </div>

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Clear All Runs ({activitiesCount})</b>
              <p>Remove all imported runs & GPS streams from this device</p>
            </div>
            <button
              className="m-pill-btn"
              data-testid="clear-all-runs-btn"
              aria-label="Clear all runs"
              title="Clear all runs"
              style={{
                width: 38,
                height: 36,
                padding: 0,
                justifyContent: 'center',
                flexShrink: 0,
                borderColor: activitiesCount > 0 ? 'rgba(255,122,122,0.45)' : undefined,
                color: activitiesCount > 0 ? '#ff7a7a' : undefined,
              }}
              disabled={activitiesCount === 0}
              onClick={() => setConfirmClearOpen(true)}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                <path d="M10 11v6" />
                <path d="M14 11v6" />
                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
              </svg>
            </button>
          </div>
        </div>

        <button
          type="button"
          data-testid="settings-version-tap"
          onClick={() => {
            const next = devTaps + 1;
            if (next >= 7) {
              setDevTaps(0);
              recordAction('dev:open_diagnostics');
              setDevOpen(true);
            } else {
              setDevTaps(next);
              if (next >= 4) onToast(`${7 - next} more tap${7 - next === 1 ? '' : 's'} for Developer Diagnostics`);
            }
          }}
          style={{
            margin: '14px auto 4px',
            background: 'transparent',
            border: 0,
            color: 'var(--muted)',
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
            display: 'block',
            padding: '6px 12px',
          }}
        >
          StrideLens v0.1.0
        </button>
      </div>

      <DevDiagnosticsSheet open={devOpen} onClose={() => setDevOpen(false)} onToast={onToast} />

      <BottomSheet
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        testId="bug-report-sheet"
      >
        <b style={{ fontSize: 16 }}>🐞 Share Diagnostic Report</b>
        <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
          Generates a JSON diagnostic bundle with app version, device details, current settings, and recent runtime logs ({getDiagnosticStats().totalLogs} entries, {getDiagnosticStats().errorCount} errors). Your GPS routes and personal files are not included.
        </p>
        <textarea
          value={reportNote}
          onChange={e => setReportNote(e.target.value)}
          placeholder="What happened? (optional, e.g. steps to reproduce)"
          rows={3}
          maxLength={500}
          data-testid="bug-report-note"
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '10px 12px',
            borderRadius: 12,
            border: '1px solid var(--line)',
            background: 'var(--panel)',
            color: 'var(--fg)',
            fontSize: 13,
            fontFamily: 'inherit',
            resize: 'vertical',
            outline: 'none',
          }}
        />
        <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
          <button className="m-btn-outline" style={{ flex: 1 }} onClick={() => setReportOpen(false)}>
            Cancel
          </button>
          <button
            className="m-btn-primary"
            style={{ flex: 1.4 }}
            data-testid="generate-report-btn"
            onClick={() => {
              const res = shareDiagnosticReport(reportNote);
              setReportOpen(false);
              setReportNote('');
              onToast(
                res.mode === 'native'
                  ? `Opening email with ${res.filename} attached`
                  : `Downloaded ${res.filename} & opened email`,
              );
            }}
          >
            Generate &amp; Email
          </button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(confirmDisconnectProvider)}
        onClose={() => setConfirmDisconnectProvider(null)}
        testId="confirm-disconnect-sheet"
      >
        {confirmDisconnectProvider && (
          <>
            <b style={{ fontSize: 16, color: '#ff7a7a' }}>
              Disconnect {confirmDisconnectProvider.charAt(0).toUpperCase() + confirmDisconnectProvider.slice(1)}?
            </b>
            <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
              Already imported runs in your Timeline will stay on this device, but syncing will be paused until you reconnect.
            </p>
            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <button className="m-btn-outline" style={{ flex: 1 }} onClick={() => setConfirmDisconnectProvider(null)}>
                Cancel
              </button>
              <button
                className="m-btn-primary"
                data-testid="confirm-disconnect-btn"
                style={{
                  flex: 1,
                  background: 'linear-gradient(135deg, #e53935, #ff5252)',
                  boxShadow: '0 4px 14px rgba(229, 57, 53, 0.32)',
                }}
                onClick={() => {
                  const id = confirmDisconnectProvider;
                  disconnectProvider(id);
                  setConfirmDisconnectProvider(null);
                  onToast(`${id.charAt(0).toUpperCase() + id.slice(1)} disconnected`);
                }}
              >
                Disconnect
              </button>
            </div>
          </>
        )}
      </BottomSheet>

      <BottomSheet
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        testId="confirm-reset-prefs-sheet"
      >
        <b style={{ fontSize: 16, color: '#ff7a7a' }}>↺ Reset Preferences?</b>
        <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
          This will restore Appearance, Thumbnail Zoom (Close), and all 3D Flyover Studio settings &amp; overlays to their defaults. Your imported runs will not be deleted.
        </p>
        <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
          <button className="m-btn-outline" style={{ flex: 1 }} onClick={() => setConfirmResetOpen(false)}>
            Cancel
          </button>
          <button
            className="m-btn-primary"
            style={{
              flex: 1,
              background: 'linear-gradient(135deg, #e53935, #ff5252)',
              boxShadow: '0 4px 14px rgba(229, 57, 53, 0.32)',
            }}
            data-testid="confirm-reset-prefs-btn"
            onClick={() => {
              recordAction('settings:reset_prefs');
              setTheme('system');
              setThumbnailZoom('close');
              setHrZoneConfig(buildDefaultZones(DEFAULT_RUNNER_AGE));
              setSettings(DEFAULT_SETTINGS);
              setLayout({ ...DEFAULT_LAYOUT, profileUserOverride: undefined });
              setConfirmResetOpen(false);
              onToast('Preferences reset to defaults');
            }}
          >
            Reset
          </button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        testId="confirm-clear-sheet"
      >
        <b style={{ fontSize: 16, color: '#ff7a7a' }}>⚠️ Clear All Runs?</b>
        <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
          This will permanently delete all <b>{activitiesCount}</b> cached run{activitiesCount === 1 ? '' : 's'} and their GPS streams from local storage on this device. This action cannot be undone.
        </p>
        <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
          <button className="m-btn-outline" style={{ flex: 1 }} onClick={() => setConfirmClearOpen(false)}>
            Cancel
          </button>
          <button
            className="m-btn-primary"
            data-testid="confirm-clear-runs-btn"
            style={{ flex: 1, background: '#e53935', boxShadow: '0 4px 14px rgba(229,57,53,0.35)' }}
            onClick={async () => {
              setConfirmClearOpen(false);
              recordAction('settings:clear_all_runs', { count: activitiesCount });
              await clearAllActivities();
              onToast('Cleared all runs from local storage');
            }}
          >
            Delete All Runs
          </button>
        </div>
      </BottomSheet>

      <ProviderConnectSheet
        provider={setupProvider}
        onClose={() => setSetupProvider(null)}
        onNavigate={onNavigate}
        onToast={onToast}
      />

      <BottomSheet
        open={zonesOpen}
        onClose={() => setZonesOpen(false)}
        testId="edit-zones-sheet"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <b style={{ fontSize: 16 }}>❤️ Edit Running Zones</b>
          <button
            type="button"
            className="m-pill-btn"
            style={{ height: 28, fontSize: 11 }}
            onClick={() => setDraftZones(buildDefaultZones(DEFAULT_RUNNER_AGE))}
          >
            Reset (Age 25)
          </button>
        </div>
        <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.4, margin: 0 }}>
          Defaults use age 25 (Max HR 195 bpm). Updating age recalculates zones automatically; you can fine-tune each bpm range below.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
            <span>Runner Age</span>
            <input
              type="number"
              min={10}
              max={100}
              data-testid="zones-age-input"
              value={draftZones.age}
              onChange={e => {
                const age = Number(e.target.value);
                if (!Number.isFinite(age)) return;
                setDraftZones(buildDefaultZones(age));
              }}
              style={{
                background: 'var(--panel)',
                border: '1px solid var(--line)',
                borderRadius: 10,
                padding: '8px 10px',
                color: 'var(--text)',
                fontSize: 14,
                fontWeight: 700,
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
            <span>Max HR (bpm)</span>
            <input
              type="number"
              min={100}
              max={240}
              data-testid="zones-maxhr-input"
              value={draftZones.maxHr}
              onChange={e => {
                const maxHr = Number(e.target.value);
                if (!Number.isFinite(maxHr)) return;
                setDraftZones(buildDefaultZones(draftZones.age, maxHr));
              }}
              style={{
                background: 'var(--panel)',
                border: '1px solid var(--line)',
                borderRadius: 10,
                padding: '8px 10px',
                color: 'var(--text)',
                fontSize: 14,
                fontWeight: 700,
              }}
            />
          </label>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
          {draftZones.zones.map((z, idx) => (
            <div
              key={z.zone}
              style={{
                display: 'grid',
                gridTemplateColumns: '12px 1fr 68px 12px 68px',
                alignItems: 'center',
                gap: 6,
                background: 'var(--panel)',
                border: '1px solid var(--line)',
                borderRadius: 10,
                padding: '7px 10px',
              }}
            >
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: z.color }} />
              <div style={{ fontSize: 12, fontWeight: 700 }}>
                Z{z.zone} <span style={{ color: 'var(--muted)', fontWeight: 500 }}>{z.name}</span>
              </div>
              <input
                type="number"
                aria-label={`Z${z.zone} min bpm`}
                value={z.minBpm}
                onChange={e => {
                  const v = Math.max(40, Math.min(240, Math.round(Number(e.target.value) || 0)));
                  setDraftZones(prev => ({
                    ...prev,
                    zones: prev.zones.map((item, i) => (i === idx ? { ...item, minBpm: v } : item)),
                  }));
                }}
                style={{
                  width: '100%',
                  background: 'var(--panel-2)',
                  border: '1px solid var(--line)',
                  borderRadius: 8,
                  padding: '5px 6px',
                  color: 'var(--text)',
                  fontSize: 12,
                  fontWeight: 700,
                  textAlign: 'center',
                }}
              />
              <span style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 11 }}>–</span>
              <input
                type="number"
                aria-label={`Z${z.zone} max bpm`}
                value={z.maxBpm}
                onChange={e => {
                  const v = Math.max(40, Math.min(240, Math.round(Number(e.target.value) || 0)));
                  setDraftZones(prev => ({
                    ...prev,
                    zones: prev.zones.map((item, i) => (i === idx ? { ...item, maxBpm: v } : item)),
                  }));
                }}
                style={{
                  width: '100%',
                  background: 'var(--panel-2)',
                  border: '1px solid var(--line)',
                  borderRadius: 8,
                  padding: '5px 6px',
                  color: 'var(--text)',
                  fontSize: 12,
                  fontWeight: 700,
                  textAlign: 'center',
                }}
              />
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
          <button className="m-btn-outline" style={{ flex: 1 }} onClick={() => setZonesOpen(false)}>
            Cancel
          </button>
          <button
            className="m-btn-primary"
            style={{ flex: 1 }}
            data-testid="save-zones-btn"
            onClick={() => {
              setHrZoneConfig(draftZones);
              recordAction('settings:save_hr_zones', { age: draftZones.age, maxHr: draftZones.maxHr });
              setZonesOpen(false);
              onToast(`Saved HR zones (Max ${draftZones.maxHr} bpm)`);
            }}
          >
            Save Zones
          </button>
        </div>
      </BottomSheet>

      <SavedVideosSheet
        open={videosOpen}
        onClose={() => setVideosOpen(false)}
        onToast={onToast}
      />
    </>
  );
}
