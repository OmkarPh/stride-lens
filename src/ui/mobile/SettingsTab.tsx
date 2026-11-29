import { useState } from 'react';
import type { ProviderId } from '../../core/activity/types';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useStore } from '../../state/store';
import { BottomSheet } from './BottomSheet';
import type { MobileTab } from './TimelineTab';

interface Props {
  onNavigate: (tab: MobileTab) => void;
  onToast: (msg: string) => void;
}

export function SettingsTab({ onNavigate, onToast }: Props) {
  const theme = useStore(s => s.theme);
  const setTheme = useStore(s => s.setTheme);
  const settings = useStore(s => s.settings);
  const providers = useActivitiesStore(s => s.providers);
  const setProvider = useActivitiesStore(s => s.setProvider);
  const disconnectProvider = useActivitiesStore(s => s.disconnectProvider);
  const activitiesCount = useActivitiesStore(s => s.activities.length);
  const clearAllActivities = useActivitiesStore(s => s.clearAllActivities);

  const [setupProvider, setSetupProvider] = useState<ProviderId | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const isDark = theme === 'dark' || (theme === 'system'
    && typeof document !== 'undefined'
    && document.documentElement.getAttribute('data-theme') !== 'light');

  const handleProviderTap = (id: ProviderId) => {
    if (providers[id].connected) {
      disconnectProvider(id);
      onToast(`${id.charAt(0).toUpperCase() + id.slice(1)} disconnected`);
    } else {
      setSetupProvider(id);
    }
  };

  const confirmProviderConnect = (id: ProviderId) => {
    setProvider(id, { connected: true, lastSyncAt: Date.now() });
    setSetupProvider(null);
    onToast(`${id.charAt(0).toUpperCase() + id.slice(1)} connected!`);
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
          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Strava</b>
              <p>OAuth 2.0 auto-sync for runs & streams</p>
            </div>
            <button
              className={`m-btn-connect ${providers.strava.connected ? 'connected' : 'unconnected'}`}
              data-testid="connect-strava"
              onClick={() => handleProviderTap('strava')}
            >
              {providers.strava.connected ? 'Connected ✓' : 'Connect'}
            </button>
          </div>

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Samsung Health</b>
              <p>Health Connect or personal data ZIP export</p>
            </div>
            <button
              className={`m-btn-connect ${providers.samsung.connected ? 'connected' : 'unconnected'}`}
              data-testid="connect-samsung"
              onClick={() => handleProviderTap('samsung')}
            >
              {providers.samsung.connected ? 'Connected ✓' : 'Connect'}
            </button>
          </div>

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Garmin Connect</b>
              <p>Official Developer Program Free Tier</p>
            </div>
            <button
              className={`m-btn-connect ${providers.garmin.connected ? 'connected' : 'unconnected'}`}
              data-testid="connect-garmin"
              onClick={() => handleProviderTap('garmin')}
            >
              {providers.garmin.connected ? 'Connected ✓' : 'Connect'}
            </button>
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
              <p>Standard social media length</p>
            </div>
            <span style={{ fontWeight: 700, fontSize: 13 }}>{settings.durationS} s</span>
          </div>
        </div>

        <div className="m-settings-title">Local Storage & Debug</div>
        <div className="m-settings-group">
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
      </div>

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
              await clearAllActivities();
              onToast('Cleared all runs from local storage');
            }}
          >
            Delete All Runs
          </button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(setupProvider)}
        onClose={() => setSetupProvider(null)}
        testId="provider-setup-sheet"
      >
        <b style={{ fontSize: 16 }}>
          {setupProvider === 'strava' && 'Connect Strava'}
          {setupProvider === 'samsung' && 'Connect Samsung Health'}
          {setupProvider === 'garmin' && 'Connect Garmin Connect'}
        </b>
        <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
          {setupProvider === 'strava' && 'Authorizes read-only access to your Strava activities and GPS streams via OAuth 2.0.'}
          {setupProvider === 'samsung' && 'Samsung Health has no cloud web API. Mark Samsung Health enabled and import your "Download personal data" ZIP or GPX files directly in the Upload tab.'}
          {setupProvider === 'garmin' && 'Uses the Garmin Connect Developer Program Free Starter Tier OAuth 2.0 flow (or import .FIT / .ZIP files directly).'}
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
          <button className="m-btn-primary" onClick={() => setupProvider && confirmProviderConnect(setupProvider)}>
            {setupProvider === 'samsung' ? 'Enable & Go to Upload' : 'Connect Account'}
          </button>
          {setupProvider === 'samsung' && (
            <button
              className="m-btn-outline"
              onClick={() => {
                confirmProviderConnect('samsung');
                onNavigate('upload');
              }}
            >
              Open Samsung ZIP Importer
            </button>
          )}
          <button className="m-btn-ghost" onClick={() => setSetupProvider(null)}>
            Cancel
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
