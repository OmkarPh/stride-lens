import { useEffect, useState } from 'react';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import type { ProviderId } from '../../core/activity/types';
import {
  checkHealthConnectAvailability,
  isHealthConnectSupportedPlatform,
  openHealthConnectSettings,
  requestHealthConnectPermissions,
} from '../../core/sync/healthConnect';
import { loadGarminPersonalConfig, saveGarminPersonalConfig } from '../../core/sync/garminPersonal';
import { decodeJwtExpMs } from '../../core/sync/garminPersonal';
import { buildStravaAuthorizeUrl, loadStravaConfig, saveStravaConfig } from '../../core/sync/strava';
import { useActivitiesStore } from '../../state/activitiesStore';
import { BottomSheet } from './BottomSheet';
import type { MobileTab } from './TimelineTab';

interface Props {
  provider: ProviderId | null;
  onClose: () => void;
  onNavigate: (tab: MobileTab) => void;
  onToast: (msg: string) => void;
}

export function ProviderConnectSheet({ provider, onClose, onNavigate, onToast }: Props) {
  const setProvider = useActivitiesStore(s => s.setProvider);
  const syncHealthConnect = useActivitiesStore(s => s.syncHealthConnect);
  const syncGarmin = useActivitiesStore(s => s.syncGarmin);
  const isAndroidHc = isHealthConnectSupportedPlatform();

  const [stravaClientId, setStravaClientId] = useState('');
  const [stravaProxyUrl, setStravaProxyUrl] = useState('');
  const [stravaSecret, setStravaSecret] = useState('');
  const [garminApiKey, setGarminApiKey] = useState('');
  const [garminRegion, setGarminRegion] = useState<'global' | 'cn'>('global');

  useEffect(() => {
    if (provider === 'strava') {
      void loadStravaConfig().then(cfg => {
        setStravaClientId(cfg.clientId);
        setStravaProxyUrl(cfg.proxyUrl ?? '');
        setStravaSecret(cfg.personalClientSecret ?? '');
      });
    } else if (provider === 'garmin') {
      void loadGarminPersonalConfig().then(cfg => {
        setGarminApiKey(cfg?.apiKey ?? '');
        setGarminRegion(cfg?.region === 'cn' ? 'cn' : 'global');
      });
    }
  }, [provider]);

  const handleConnect = async () => {
    if (!provider) return;

    if (provider === 'strava') {
      const clientId = stravaClientId.trim();
      const proxyUrl = stravaProxyUrl.trim().replace(/\/+$/, '');
      const personalClientSecret = stravaSecret.trim();
      if (!clientId) {
        onToast('Enter your Strava Client ID first.');
        return;
      }
      if (!proxyUrl && !personalClientSecret) {
        onToast('Enter your Auth Proxy URL or Personal Client Secret.');
        return;
      }
      const cfg = {
        clientId,
        proxyUrl: proxyUrl || undefined,
        personalClientSecret: personalClientSecret || undefined,
      };
      await saveStravaConfig(cfg);
      const isNative = Capacitor.isNativePlatform();
      if (isNative && !cfg.proxyUrl) {
        onToast('Android OAuth requires the Auth Proxy URL for the HTTPS callback.');
        return;
      }
      const authUrl = buildStravaAuthorizeUrl(cfg, { isNative });
      onClose();
      if (isNative) {
        await Browser.open({ url: authUrl });
      } else {
        window.location.assign(authUrl);
      }
      return;
    }

    if (provider === 'samsung' && isAndroidHc) {
      try {
        const avail = await checkHealthConnectAvailability();
        if (avail.status !== 'available') {
          onToast('Health Connect needs to be installed/updated on this phone.');
          await openHealthConnectSettings();
          return;
        }
        const perm = await requestHealthConnectPermissions();
        if (!perm.hasExercise) {
          onToast('Exercise permission is required to sync runs.');
          return;
        }
        onClose();
        onToast('Syncing from Health Connect…');
        const { added } = await syncHealthConnect({ full: true, promptRouteConsent: true });
        onToast(added > 0 ? `Synced ${added} ${added === 1 ? 'run' : 'runs'} from Health Connect!` : 'Health Connect connected!');
      } catch (err) {
        onToast((err as Error).message || 'Health Connect setup failed.');
      }
      return;
    }

    if (provider === 'garmin') {
      const apiKey = garminApiKey.trim();
      if (!apiKey) {
        onToast('Paste your Garmin Personal API Key first.');
        return;
      }
      try {
        const keyExpiresAtMs = decodeJwtExpMs(apiKey) ?? undefined;
        await saveGarminPersonalConfig({ apiKey, region: garminRegion, keyExpiresAtMs });
        onClose();
        onToast('Syncing Garmin activities…');
        const { added } = await syncGarmin();
        onToast(added > 0 ? `Garmin connected! Synced ${added} ${added === 1 ? 'run' : 'runs'}.` : 'Garmin connected!');
      } catch (err) {
        onToast((err as Error).message || 'Garmin Personal API connection failed.');
      }
      return;
    }

    setProvider(provider, { connected: true, lastSyncAt: Date.now() });
    onClose();
    onToast(`${provider.charAt(0).toUpperCase() + provider.slice(1)} connected!`);
  };

  return (
    <BottomSheet
      open={Boolean(provider)}
      onClose={onClose}
      testId="provider-setup-sheet"
    >
      <b style={{ fontSize: 16 }}>
        {provider === 'strava' && 'Connect Strava'}
        {provider === 'samsung' && (isAndroidHc ? 'Connect Health Connect' : 'Connect Samsung Health')}
        {provider === 'garmin' && 'Connect Garmin (Personal API Key)'}
      </b>
      <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
        {provider === 'strava' && 'Connects read-only to Strava API v3 (Single-Player hobby mode works immediately with your own Strava API app).'}
        {provider === 'samsung' && (isAndroidHc
          ? 'Reads your Samsung Health / phone workouts & GPS routes directly on-device via Google Health Connect (make sure Health Connect is enabled inside Samsung Health Settings).'
          : 'Samsung Health has no cloud web API. Mark Samsung Health enabled and import your "Download personal data" ZIP or GPX files directly in the Upload tab (or use Health Connect in the Android app).')}
        {provider === 'garmin' && 'Syncs your personal Garmin Connect activities and .FIT files using a Personal API Key generated from your Garmin Connect Web account.'}
      </p>

      {provider === 'strava' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label style={{ fontSize: 11, color: 'var(--muted)' }}>
            Strava Client ID
            <input
              type="text"
              value={stravaClientId}
              onChange={e => setStravaClientId(e.target.value)}
              placeholder="e.g. 123456"
              style={{ width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--panel-2)', color: 'var(--text)', fontSize: 13 }}
            />
          </label>
          <label style={{ fontSize: 11, color: 'var(--muted)' }}>
            Auth Proxy URL (recommended for Web & Android)
            <input
              type="url"
              value={stravaProxyUrl}
              onChange={e => setStravaProxyUrl(e.target.value)}
              placeholder="https://stridelens-strava-auth.<you>.workers.dev"
              style={{ width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--panel-2)', color: 'var(--text)', fontSize: 13 }}
            />
          </label>
          <label style={{ fontSize: 11, color: 'var(--muted)' }}>
            Personal Client Secret (optional, Web localhost only)
            <input
              type="password"
              value={stravaSecret}
              onChange={e => setStravaSecret(e.target.value)}
              placeholder="Only needed if no Auth Proxy URL"
              style={{ width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--panel-2)', color: 'var(--text)', fontSize: 13 }}
            />
          </label>
        </div>
      )}

      {provider === 'garmin' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label style={{ fontSize: 11, color: 'var(--muted)' }}>
            Garmin Personal API Key
            <input
              type="password"
              value={garminApiKey}
              onChange={e => setGarminApiKey(e.target.value)}
              placeholder="Paste your Garmin Personal API Key"
              style={{ width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--panel-2)', color: 'var(--text)', fontSize: 13 }}
            />
          </label>
          <label style={{ fontSize: 11, color: 'var(--muted)' }}>
            Region
            <select
              value={garminRegion}
              onChange={e => setGarminRegion(e.target.value === 'cn' ? 'cn' : 'global')}
              style={{ width: '100%', marginTop: 4, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--panel-2)', color: 'var(--text)', fontSize: 13 }}
            >
              <option value="global">Global (garmin.com)</option>
              <option value="cn">China (garmin.cn)</option>
            </select>
          </label>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
        <button className="m-btn-primary" onClick={() => void handleConnect()}>
          {provider === 'samsung'
            ? (isAndroidHc ? 'Connect Health Connect' : 'Enable & Go to Upload')
            : provider === 'strava'
              ? 'Authorize with Strava'
              : 'Connect & Sync'}
        </button>
        {provider === 'samsung' && (
          <button
            className="m-btn-outline"
            onClick={() => {
              setProvider('samsung', { connected: true, lastSyncAt: Date.now() });
              onClose();
              onNavigate('upload');
            }}
          >
            Open Samsung ZIP Importer
          </button>
        )}
        <button className="m-btn-ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
    </BottomSheet>
  );
}
