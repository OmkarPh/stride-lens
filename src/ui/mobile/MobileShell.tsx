import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import type { StoredActivity } from '../../core/activity/types';
import { exchangeStravaCode } from '../../core/sync/strava';
import { isSamsungSdkSupportedPlatform } from '../../core/sync/samsungSdk';
import { isCloudSyncConfigured, loadCloudSyncConfig } from '../../core/sync/cloudSync';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useAuthStore } from '../../state/authStore';
import { useVideoLibraryStore } from '../../state/videoLibraryStore';
import { useStore } from '../../state/store';
import { recordAction } from '../../core/diagnostics/logger';
import { ExportDialog } from '../ExportDialog';
import { AuthSheet } from './AuthSheet';
import { dispatchTopBackHandler, useBackHandler } from './backHandler';
import { BottomSheet } from './BottomSheet';
import { FlyoverTab } from './FlyoverTab';
import { SettingsTab } from './SettingsTab';
import { SplashOverlay } from './SplashOverlay';
import { StatsTab } from './StatsTab';
import { TimelineTab, type MobileTab } from './TimelineTab';
import { UploadTab } from './UploadTab';
import './mobile.css';

class TabErrorBoundary extends Component<
  { tabKey: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prevProps: { tabKey: string }) {
    if (prevProps.tabKey !== this.props.tabKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="m-empty-card" style={{ margin: 16 }}>
          <div className="m-empty-icon">⚠️</div>
          <h3>Something went wrong</h3>
          <p style={{ fontSize: 12, wordBreak: 'break-word' }}>{this.state.error.message}</p>
          <button className="m-btn-primary" onClick={() => this.setState({ error: null })}>
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function MobileShell() {
  const [tab, setTabState] = useState<MobileTab>('timeline');
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [openGarminSetupSignal, setOpenGarminSetupSignal] = useState(0);

  const setTab = (next: MobileTab) => {
    setTabState(next);
    recordAction('nav:tab', { tab: next });
  };

  const timeline = useStore(s => s.timeline);
  const loadRawArrays = useStore(s => s.loadRawArrays);
  const restoreActivities = useActivitiesStore(s => s.restoreActivities);
  const restoreVideos = useVideoLibraryStore(s => s.restoreVideos);
  const loadActivityStreams = useActivitiesStore(s => s.loadActivityStreams);
  const setActiveActivityId = useActivitiesStore(s => s.setActiveActivityId);
  const hydrated = useActivitiesStore(s => s.hydrated);
  const stravaConnected = useActivitiesStore(s => s.providers.strava.connected);
  const stravaLastSyncAt = useActivitiesStore(s => s.providers.strava.lastSyncAt);
  const syncStrava = useActivitiesStore(s => s.syncStrava);
  const samsungConnected = useActivitiesStore(s => s.providers.samsung.connected);
  const samsungLastSyncAt = useActivitiesStore(s => s.providers.samsung.lastSyncAt);
  const syncSamsungSdk = useActivitiesStore(s => s.syncSamsungSdk);
  const garminConnected = useActivitiesStore(s => s.providers.garmin.connected);
  const garminLastSyncAt = useActivitiesStore(s => s.providers.garmin.lastSyncAt);
  const syncGarmin = useActivitiesStore(s => s.syncGarmin);
  const garminKeyAlert = useActivitiesStore(s => s.garminKeyAlert);
  const garminDaysLeft = useActivitiesStore(s => s.garminDaysLeft);
  const dismissGarminKeyAlert = useActivitiesStore(s => s.dismissGarminKeyAlert);
  const syncToCloudNow = useActivitiesStore(s => s.syncToCloudNow);
  const pullFromCloudNow = useActivitiesStore(s => s.pullFromCloudNow);
  const sessionToken = useAuthStore(s => s.sessionToken);
  const autoSyncedRef = useRef(false);
  const prevSessionTokenRef = useRef<string | null>(sessionToken);

  useEffect(() => {
    restoreActivities();
    restoreVideos();
    void useAuthStore.getState().hydrate();
  }, [restoreActivities, restoreVideos]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast(cur => (cur === msg ? null : cur));
    }, 3000);
  }, []);

  const handleStravaCode = useCallback(async (code: string) => {
    try {
      showToast('Connecting Strava…');
      await exchangeStravaCode(code);
      const { added } = await syncStrava({ full: true });
      showToast(added > 0 ? `Strava connected! Synced ${added} runs.` : 'Strava connected!');
    } catch (err) {
      showToast((err as Error).message || 'Strava connection failed.');
    }
  }, [showToast, syncStrava]);

  // Handle Web OAuth redirect (?code=...) and Android deep link (stridelens://oauth/strava?code=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (code && (!state || state === 'web' || state === 'android')) {
      const cleanUrl = `${window.location.pathname}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
      void handleStravaCode(code);
    }

    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener('appUrlOpen', ({ url }) => {
      if (url.startsWith('stridelens://auth/callback')) {
        void Browser.close().catch(() => {});
        const parsed = new URL(url);
        const token = parsed.searchParams.get('token');
        if (token) {
          void useAuthStore.getState().completeTokenSignIn(token).then(
            () => showToast('Signed in with Google'),
            (err) => showToast(err instanceof Error ? err.message : 'Google sign-in failed')
          );
        }
        return;
      }
      if (!url.startsWith('stridelens://oauth/strava')) return;
      void Browser.close().catch(() => {});
      const parsed = new URL(url);
      const deepCode = parsed.searchParams.get('code');
      const err = parsed.searchParams.get('error');
      if (err) {
        showToast(`Strava authorization cancelled (${err}).`);
        return;
      }
      if (deepCode) void handleStravaCode(deepCode);
    }).then(h => {
      handle = h;
    });
    return () => {
      void handle?.remove();
    };
  }, [handleStravaCode, showToast]);

  const tabRef = useRef<MobileTab>(tab);
  tabRef.current = tab;

  useBackHandler(exportOpen, () => {
    recordAction('export:close');
    setExportOpen(false);
  });

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener('backButton', () => {
      if (dispatchTopBackHandler()) return;
      if (tabRef.current !== 'timeline') {
        setTabState('timeline');
        recordAction('nav:tab', { tab: 'timeline', via: 'androidBack' });
        return;
      }
      void CapApp.exitApp();
    }).then(h => {
      handle = h;
    });
    return () => {
      void handle?.remove();
    };
  }, []);

  // Background incremental sync on app open (>5 min) and every >10 min while open / resumed
  const runAutoSync = useCallback((minAgeMs: number) => {
    const now = Date.now();
    if (stravaConnected && (!stravaLastSyncAt || now - stravaLastSyncAt > minAgeMs)) {
      void syncStrava().then(({ added }) => {
        if (added > 0) showToast(`Synced ${added} new Strava ${added === 1 ? 'run' : 'runs'}`);
      }).catch(() => {});
    }
    if (garminConnected && (!garminLastSyncAt || now - garminLastSyncAt > minAgeMs)) {
      void syncGarmin().then(({ added }) => {
        if (added > 0) showToast(`Synced ${added} new Garmin ${added === 1 ? 'run' : 'runs'}`);
      }).catch(() => {});
    }
    if (samsungConnected && isSamsungSdkSupportedPlatform() && (!samsungLastSyncAt || now - samsungLastSyncAt > minAgeMs)) {
      void syncSamsungSdk().then(({ added }) => {
        if (added > 0) showToast(`Synced ${added} new Samsung Health ${added === 1 ? 'run' : 'runs'}`);
      }).catch((err) => {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('asleep in the background')) {
          showToast('Samsung Health is asleep — open it once to sync');
        } else if (msg.includes('needs an update')) {
          showToast('Update Samsung Health to sync runs');
        }
      });
    }
    if (isCloudSyncConfigured()) {
      const lastCloudSync = loadCloudSyncConfig().lastSyncedAt ?? 0;
      if (now - lastCloudSync > minAgeMs) {
        void pullFromCloudNow()
          .then(() => syncToCloudNow())
          .catch(() => {});
      }
    }
  }, [stravaConnected, stravaLastSyncAt, syncStrava, garminConnected, garminLastSyncAt, syncGarmin, samsungConnected, samsungLastSyncAt, syncSamsungSdk, pullFromCloudNow, syncToCloudNow, showToast]);

  useEffect(() => {
    if (!hydrated || autoSyncedRef.current) return;
    if (!stravaConnected && !garminConnected && !(samsungConnected && isSamsungSdkSupportedPlatform()) && !isCloudSyncConfigured()) return;
    autoSyncedRef.current = true;
    runAutoSync(5 * 60 * 1000);
  }, [hydrated, stravaConnected, garminConnected, samsungConnected, sessionToken, runAutoSync]);

  useEffect(() => {
    const prev = prevSessionTokenRef.current;
    prevSessionTokenRef.current = sessionToken;
    if (!hydrated || !sessionToken || sessionToken === prev) return;
    void pullFromCloudNow()
      .then(() => syncToCloudNow())
      .catch(() => {});
  }, [hydrated, sessionToken, pullFromCloudNow, syncToCloudNow]);

  useEffect(() => {
    if (!hydrated) return;
    const TEN_MIN_MS = 10 * 60 * 1000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') runAutoSync(TEN_MIN_MS);
    }, TEN_MIN_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') runAutoSync(TEN_MIN_MS);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [hydrated, runAutoSync]);

  const handleGenerateFlyover = async (activity: StoredActivity) => {
    try {
      const streams = await loadActivityStreams(activity.id);
      if (!streams) {
        showToast('No GPS stream cached for this activity.');
        return;
      }
      setActiveActivityId(activity.id);
      setTab('flyover');
      await loadRawArrays(activity.name, streams);
    } catch (err) {
      showToast((err as Error).message || 'Could not load GPS stream.');
    }
  };

  return (
    <div className="m-shell" data-testid="mobile-shell">
      <SplashOverlay />
      {toast && <div key={toast} className="m-toast" role="status">{toast}</div>}

      <main className="m-viewport" key={tab}>
        <TabErrorBoundary tabKey={tab}>
          {tab === 'timeline' && (
            <TimelineTab onNavigate={setTab} onGenerateFlyover={handleGenerateFlyover} onToast={showToast} />
          )}
          {tab === 'flyover' && (
            <FlyoverTab onNavigate={setTab} onOpenExport={() => setExportOpen(true)} />
          )}
          {tab === 'stats' && (
            <StatsTab onNavigate={setTab} onGenerateFlyover={handleGenerateFlyover} onToast={showToast} />
          )}
          {tab === 'upload' && (
            <UploadTab onNavigate={setTab} onToast={showToast} />
          )}
          {tab === 'settings' && (
            <SettingsTab
              onNavigate={setTab}
              onToast={showToast}
              openGarminSetupSignal={openGarminSetupSignal}
            />
          )}
        </TabErrorBoundary>
      </main>

      <nav className="m-bottom-nav" aria-label="Main navigation">
        <button
          className={`m-nav-item ${tab === 'timeline' ? 'active' : ''}`}
          data-testid="nav-timeline"
          onClick={() => setTab('timeline')}
        >
          <svg viewBox="0 0 24 24" aria-hidden><path d="M4 6h16M4 12h16M4 18h7" /></svg>
          <span>Timeline</span>
        </button>

        <button
          className={`m-nav-item ${tab === 'flyover' ? 'active' : ''}`}
          data-testid="nav-flyover"
          onClick={() => setTab('flyover')}
        >
          <svg viewBox="0 0 24 24" aria-hidden><polygon points="5 3 19 12 5 21 5 3" /></svg>
          <span>Flyover</span>
        </button>

        <button
          className={`m-nav-item ${tab === 'stats' ? 'active' : ''}`}
          data-testid="nav-stats"
          onClick={() => setTab('stats')}
        >
          <svg viewBox="0 0 24 24" aria-hidden><path d="M18 20V10M12 20V4M6 20v-6" /></svg>
          <span>Stats</span>
        </button>

        <button
          className={`m-nav-item ${tab === 'upload' ? 'active' : ''}`}
          data-testid="nav-upload"
          onClick={() => setTab('upload')}
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          <span>Import</span>
        </button>

        <button
          className={`m-nav-item ${tab === 'settings' ? 'active' : ''}`}
          data-testid="nav-settings"
          onClick={() => setTab('settings')}
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
          <span>Settings</span>
        </button>
      </nav>

      {exportOpen && timeline && <ExportDialog onClose={() => { recordAction('export:close'); setExportOpen(false); }} />}

      <BottomSheet
        open={garminKeyAlert !== 'none'}
        onClose={dismissGarminKeyAlert}
        testId="garmin-key-alert-sheet"
      >
        <b style={{ fontSize: 16, color: garminKeyAlert === 'expired' ? '#ff7a7a' : 'var(--accent)' }}>
          {garminKeyAlert === 'expired'
            ? '⚠️ Garmin API Key Expired'
            : `⏳ Garmin API Key Expiring in ${garminDaysLeft ?? 0} Day${garminDaysLeft === 1 ? '' : 's'}`}
        </b>
        <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
          {garminKeyAlert === 'expired'
            ? 'Your Garmin Personal API Key has expired or been revoked. Generate a new key in Garmin Connect and update it to resume syncing.'
            : 'Your Garmin Personal API Key is nearing its expiry date. Generate a fresh key in Garmin Connect and update it anytime in Settings.'}
        </p>
        <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
          <button className="m-btn-outline" style={{ flex: 1 }} onClick={dismissGarminKeyAlert}>
            Later
          </button>
          <button
            className="m-btn-primary"
            style={{ flex: 1 }}
            onClick={() => {
              dismissGarminKeyAlert();
              setTab('settings');
              setOpenGarminSetupSignal(s => s + 1);
            }}
          >
            Update Key
          </button>
        </div>
      </BottomSheet>

      <AuthSheet
        onToast={showToast}
        onOpenCloudSync={() => setTab('settings')}
      />
    </div>
  );
}
