import { useState } from 'react';
import { buildDefaultZones, DEFAULT_RUNNER_AGE } from '../../core/activity/zones';
import { isCloudSyncConfigured } from '../../core/sync/cloudSync';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useAuthStore } from '../../state/authStore';
import { useVideoLibraryStore } from '../../state/videoLibraryStore';
import { DEFAULT_SETTINGS, useStore } from '../../state/store';
import { DEFAULT_LAYOUT } from '../../core/overlays/schema';
import { getDiagnosticStats, recordAction, shareDiagnosticReport } from '../../core/diagnostics/logger';
import { BottomSheet } from './BottomSheet';
import { CloudSyncPage } from './CloudSyncPage';
import { ConnectedProvidersCard } from './ConnectedProvidersCard';
import { DevDiagnosticsSheet } from './DevDiagnosticsSheet';
import { HeaderAccountButton } from './HeaderAccountButton';
import { HrZonesSheet } from './HrZonesSheet';
import { SavedVideosSheet } from './SavedVideosSheet';
import { shareAppInvite } from './shareApp';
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
  const units = useStore(s => s.layout.units);
  const setLayout = useStore(s => s.setLayout);
  const hrZoneConfig = useActivitiesStore(s => s.hrZoneConfig);
  const setHrZoneConfig = useActivitiesStore(s => s.setHrZoneConfig);
  const activitiesCount = useActivitiesStore(s => s.activities.length);
  const authUser = useAuthStore(s => s.user);
  const deleteAccount = useAuthStore(s => s.deleteAccount);
  const clearAllActivities = useActivitiesStore(s => s.clearAllActivities);
  const videos = useVideoLibraryStore(s => s.videos);
  const savedVideosCount = videos.filter(v => v.bookmarked).length;
  const cachedVideosCount = videos.filter(v => !v.bookmarked).length;

  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmDeleteAccountOpen, setConfirmDeleteAccountOpen] = useState(false);
  const [deleteLocalRuns, setDeleteLocalRuns] = useState(true);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [zonesOpen, setZonesOpen] = useState(false);
  const [videosOpen, setVideosOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportNote, setReportNote] = useState('');
  const [devOpen, setDevOpen] = useState(false);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [devTaps, setDevTaps] = useState(0);
  const isDark = theme === 'dark' || (theme === 'system'
    && typeof document !== 'undefined'
    && document.documentElement.getAttribute('data-theme') !== 'light');

  if (cloudOpen) {
    return (
      <CloudSyncPage
        onBack={() => setCloudOpen(false)}
        onToast={onToast}
      />
    );
  }

  return (
    <>
      <header className="m-header">
        <div className="m-brand-group">
          <span>Settings</span>
        </div>
        <HeaderAccountButton />
      </header>

      <div className="m-scroll">
        <ConnectedProvidersCard
          title="Connected Fitness Apps"
          onNavigate={onNavigate}
          onToast={onToast}
          openGarminSetupSignal={openGarminSetupSignal}
        />

        <div className="m-settings-title">Cloud &amp; AI Access</div>
        <div className="m-settings-group">
          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Cloud Sync &amp; MCP</b>
              <p>Back up runs &amp; connect Claude, ChatGPT, or Cursor</p>
            </div>
            <button
              type="button"
              className="m-pill-btn"
              onClick={() => {
                const auth = useAuthStore.getState();
                if (!auth.sessionToken) {
                  auth.openAuth({
                    reason: 'Sign in to sync your runs and access your personal MCP link.',
                    onAuthenticated: () => setCloudOpen(true),
                  });
                  return;
                }
                setCloudOpen(true);
              }}
            >
              Configure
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
              <p>{units === 'imperial' ? 'Imperial (mi, ft)' : 'Metric (km, m)'}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={units === 'imperial'}
              aria-label="Toggle metric or imperial units"
              data-testid="units-toggle-switch"
              className={`m-units-switch ${units === 'imperial' ? 'imperial' : 'metric'}`}
              onClick={() => setLayout({ units: units === 'metric' ? 'imperial' : 'metric' })}
            >
              <span className="m-units-switch-lbl left">KM</span>
              <span className="m-units-switch-lbl right">MI</span>
              <span className="m-units-switch-knob" />
            </button>
          </div>

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Running Zones</b>
              <p>Age {hrZoneConfig.age} · Max HR {hrZoneConfig.maxHr} bpm · 5 HR zones</p>
            </div>
            <button
              className="m-pill-btn"
              data-testid="settings-edit-zones-btn"
              onClick={() => setZonesOpen(true)}
            >
              Edit
            </button>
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

          <div className="m-settings-item" data-testid="settings-share-row">
            <div className="m-settings-info">
              <b>Share</b>
              <p>Invite friends on Android, iPhone, or Web</p>
            </div>
            <button
              className="m-pill-btn"
              data-testid="settings-share-pwa-btn"
              onClick={() => void shareAppInvite(onToast)}
              style={{ gap: 5 }}
            >
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
              </svg>
              <span>Share</span>
            </button>
          </div>

          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Reset Preferences</b>
              <p>Restore theme &amp; studio defaults</p>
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
        </div>

        <div className="m-settings-title">Storage & Debug</div>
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
              <p>
                {isCloudSyncConfigured()
                  ? 'Remove all runs & GPS streams from this device and cloud'
                  : 'Remove all imported runs & GPS streams from this device'}
              </p>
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

          {authUser && (
            <div className="m-settings-item">
              <div className="m-settings-info">
                <b>Delete My Account</b>
                <p>Permanently delete your account, cloud runs, profile &amp; MCP token</p>
              </div>
              <button
                className="m-pill-btn"
                data-testid="delete-account-btn"
                aria-label="Delete my account"
                title="Delete my account"
                style={{
                  width: 38,
                  height: 36,
                  padding: 0,
                  justifyContent: 'center',
                  flexShrink: 0,
                  borderColor: 'rgba(255,122,122,0.45)',
                  color: '#ff7a7a',
                }}
                onClick={() => {
                  setDeleteLocalRuns(true);
                  setConfirmDeleteAccountOpen(true);
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="8.5" cy="7" r="4" />
                  <line x1="18" y1="8" x2="23" y2="13" />
                  <line x1="23" y1="8" x2="18" y2="13" />
                </svg>
              </button>
            </div>
          )}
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
          Stride Lens v0.1.0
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
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        testId="confirm-reset-prefs-sheet"
      >
        <b style={{ fontSize: 16, color: '#ff7a7a' }}>↺ Reset Preferences?</b>
        <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
          This will restore Appearance and all 3D Flyover Studio settings &amp; overlays to their defaults. Your imported runs will not be deleted.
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
          {isCloudSyncConfigured() ? (
            <>
              This will permanently delete all <b>{activitiesCount}</b> run{activitiesCount === 1 ? '' : 's'} and their GPS streams from this device and your cloud account. This action cannot be undone.
            </>
          ) : (
            <>
              This will permanently delete all <b>{activitiesCount}</b> run{activitiesCount === 1 ? '' : 's'} and their GPS streams from this device. This action cannot be undone.
            </>
          )}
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
              const cloudActive = isCloudSyncConfigured();
              await clearAllActivities();
              onToast(cloudActive ? 'Deleted all runs from this device and cloud' : 'Cleared all runs from this device');
            }}
          >
            Delete All Runs
          </button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={confirmDeleteAccountOpen}
        onClose={() => !deletingAccount && setConfirmDeleteAccountOpen(false)}
        testId="confirm-delete-account-sheet"
      >
        <b style={{ fontSize: 16, color: '#ff7a7a' }}>⚠️ Delete Your Account?</b>
        <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
          This will permanently delete your Google-linked cloud account (<b>{authUser?.email}</b>), all synced cloud runs, your athlete profile, HR zones, and your MCP token. This action cannot be undone.
        </p>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 12px',
            borderRadius: 10,
            background: 'rgba(255, 122, 122, 0.08)',
            border: '1px solid rgba(255, 122, 122, 0.28)',
            fontSize: 12,
            fontWeight: 600,
            color: 'var(--text)',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={deleteLocalRuns}
            onChange={e => setDeleteLocalRuns(e.target.checked)}
            disabled={deletingAccount}
            data-testid="delete-local-runs-checkbox"
            style={{ width: 16, height: 16, accentColor: '#e53935', cursor: 'pointer', flexShrink: 0 }}
          />
          <span>
            Also delete local runs on this device ({activitiesCount})
          </span>
        </label>
        <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
          <button
            className="m-btn-outline"
            style={{ flex: 1 }}
            disabled={deletingAccount}
            onClick={() => setConfirmDeleteAccountOpen(false)}
          >
            Cancel
          </button>
          <button
            className="m-btn-primary"
            data-testid="confirm-delete-account-btn"
            style={{ flex: 1, background: '#e53935', boxShadow: '0 4px 14px rgba(229,57,53,0.35)' }}
            disabled={deletingAccount}
            onClick={async () => {
              setDeletingAccount(true);
              try {
                await deleteAccount();
                if (deleteLocalRuns) {
                  await clearAllActivities();
                }
                recordAction('auth:delete_account', { deleteLocalRuns });
                setConfirmDeleteAccountOpen(false);
                onToast(
                  deleteLocalRuns
                    ? 'Account, cloud data & local runs deleted'
                    : 'Cloud account deleted (local runs kept on device)'
                );
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Failed to delete account');
              } finally {
                setDeletingAccount(false);
              }
            }}
          >
            {deletingAccount ? 'Deleting…' : 'Delete Account'}
          </button>
        </div>
      </BottomSheet>

      <HrZonesSheet
        open={zonesOpen}
        config={hrZoneConfig}
        onClose={() => setZonesOpen(false)}
        onSave={setHrZoneConfig}
        onToast={onToast}
      />

      <SavedVideosSheet
        open={videosOpen}
        onClose={() => setVideosOpen(false)}
        onToast={onToast}
      />
    </>
  );
}
