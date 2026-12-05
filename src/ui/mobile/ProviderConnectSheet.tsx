import { useEffect, useState } from 'react';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import type { ProviderId } from '../../core/activity/types';
import {
  checkSamsungSdkAvailability,
  isSamsungSdkSupportedPlatform,
  requestSamsungSdkPermissions,
} from '../../core/sync/samsungSdk';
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
  const syncSamsungSdk = useActivitiesStore(s => s.syncSamsungSdk);
  const syncGarmin = useActivitiesStore(s => s.syncGarmin);
  const isAndroidSamsungSdk = isSamsungSdkSupportedPlatform();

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

    if (provider === 'samsung' && isAndroidSamsungSdk) {
      try {
        const avail = await checkSamsungSdkAvailability();
        if (!avail.available || !avail.installed) {
          onToast(avail.reason || 'Samsung Health app is required on this phone.');
          return;
        }
        const perm = await requestSamsungSdkPermissions();
        if (!perm.granted) {
          onToast('Samsung Health exercise and route permissions are required to sync runs.');
          return;
        }
        setProvider('samsung', { connected: true, accountName: 'Samsung Health' });
        onClose();
        onToast('Syncing from Samsung Health…');
        const { added } = await syncSamsungSdk({ full: true });
        onToast(added > 0 ? `Synced ${added} ${added === 1 ? 'run' : 'runs'} from Samsung Health!` : 'Samsung Health connected!');
      } catch (err) {
        onToast((err as Error).message || 'Samsung Health setup failed.');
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
        setProvider('garmin', { connected: true, accountName: 'Garmin Personal API' });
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
        {provider === 'samsung' && 'Connect Samsung Health'}
        {provider === 'garmin' && 'Connect Garmin (Personal API Key)'}
      </b>
      <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
        {provider === 'strava' && 'Connects read-only to Strava API v3 (Single-Player hobby mode works immediately with your own Strava API app).'}
        {provider === 'samsung' && (isAndroidSamsungSdk
          ? 'Reads your Samsung Health exercises, GPS routes, and heart rate directly on-device via the Samsung Health Data SDK.'
          : 'Samsung Health has no cloud web API. Mark Samsung Health enabled and import your "Download personal data" ZIP or GPX files directly in the Upload tab (or use the Android app).')}
        {provider === 'garmin' && 'Syncs your personal Garmin Connect activities and .FIT files using a Personal API Key generated from your Garmin Connect Web account.'}
      </p>

      {provider === 'samsung' && isAndroidSamsungSdk && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 10,
            background: 'rgba(251, 191, 36, 0.1)',
            border: '1px solid rgba(251, 191, 36, 0.35)',
            fontSize: 12,
            lineHeight: 1.5,
            color: 'var(--text)',
          }}
        >
          <b style={{ display: 'block', marginBottom: 4, color: '#fbbf24' }}>
            Samsung Health Developer Mode Required{' '}
            <span style={{ fontWeight: 500, fontSize: 11, color: 'var(--muted)' }}>
              (not your Android Developer Mode)
            </span>
          </b>
          <div style={{ color: 'var(--muted)', marginBottom: 6 }}>
            Stride Lens does not have official Samsung Health partner approval yet, so direct sync works via Samsung Health&apos;s in-app Developer Mode only. Enable it inside the Samsung Health app:
          </div>
          <ol style={{ margin: 0, paddingLeft: 18, color: 'var(--text)' }}>
            <li>Open the <b>Samsung Health</b> app on your phone</li>
            <li>Go to <b>Settings</b> → <b>About Samsung Health</b></li>
            <li>Tap the <b>version number 10 times</b> until Developer mode options appear</li>
            <li>Select the second option: <b>Developer mode (Samsung Health Data SDK)</b></li>
            <li>Tap <b>Agree</b> on the Notice popup</li>
            <li>Ensure the <b>Developer mode</b> toggle is <b>On</b> (read-only)</li>
          </ol>
        </div>
      )}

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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              background: 'rgba(0, 168, 255, 0.08)',
              border: '1px solid rgba(0, 168, 255, 0.28)',
              fontSize: 12,
              lineHeight: 1.5,
              color: 'var(--text)',
            }}
          >
            <b style={{ display: 'block', marginBottom: 4, color: '#38bdf8' }}>
              How to get your Garmin Personal API Key
            </b>
            <ol style={{ margin: 0, paddingLeft: 18, color: 'var(--text)' }}>
              <li>
                Sign in at{' '}
                <a
                  href={garminRegion === 'cn' ? 'https://connect.garmin.cn/app' : 'https://connect.garmin.com/app'}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: '#38bdf8', textDecoration: 'underline' }}
                  onClick={e => {
                    if (Capacitor.isNativePlatform()) {
                      e.preventDefault();
                      void Browser.open({
                        url: garminRegion === 'cn' ? 'https://connect.garmin.cn/app' : 'https://connect.garmin.com/app',
                      });
                    }
                  }}
                >
                  {garminRegion === 'cn' ? 'connect.garmin.cn/app' : 'connect.garmin.com/app'}
                </a>
              </li>
              <li>Open <b>Profile icon → Settings → Personal API Key</b></li>
              <li>Click <b>Create Key</b>, accept Terms, pick an expiry, and click <b>Create</b></li>
              <li>Copy the key immediately and paste it below. Please save this somewhere safe for any future use as it is shown only once, and you can&apos;t retrieve it again; if you&apos;ve lost it, delete the existing key and create it again.</li>
            </ol>
          </div>
          <label style={{ fontSize: 11, color: 'var(--muted)' }}>
            Garmin Personal API Key
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
              <input
                type="password"
                value={garminApiKey}
                onChange={e => setGarminApiKey(e.target.value)}
                placeholder="Paste your Garmin Personal API Key"
                style={{ flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--panel-2)', color: 'var(--text)', fontSize: 13 }}
              />
              <button
                type="button"
                className="m-pill-btn"
                data-testid="garmin-paste-key-btn"
                style={{ flexShrink: 0, height: 34, padding: '0 12px', fontSize: 12 }}
                onClick={async () => {
                  try {
                    const nativeBridge = (window as unknown as {
                      StrideLensNative?: { readClipboardText?: () => string };
                    }).StrideLensNative;
                    const nativeText = Capacitor.isNativePlatform() && nativeBridge?.readClipboardText
                      ? nativeBridge.readClipboardText().trim()
                      : '';
                    const text = nativeText || (await navigator.clipboard?.readText?.())?.trim() || '';
                    if (!text) {
                      onToast('Clipboard is empty');
                      return;
                    }
                    setGarminApiKey(text);
                  } catch {
                    onToast('Unable to read clipboard — paste manually');
                  }
                }}
              >
                Paste
              </button>
            </div>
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
            ? (isAndroidSamsungSdk ? 'Proceed & Connect' : 'Enable & Go to Upload')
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
