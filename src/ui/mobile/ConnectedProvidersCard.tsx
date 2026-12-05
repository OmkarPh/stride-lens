import { useEffect, useState } from 'react';
import type { ProviderId } from '../../core/activity/types';
import { SHOW_EXTRA_PROVIDERS, SHOW_SAMSUNG_HEALTH } from '../../core/sync/featureFlags';
import { isSamsungSdkSupportedPlatform } from '../../core/sync/samsungSdk';
import { useActivitiesStore } from '../../state/activitiesStore';
import { BottomSheet } from './BottomSheet';
import { ProviderConnectSheet } from './ProviderConnectSheet';
import type { MobileTab } from './TimelineTab';

interface Props {
  title: string;
  onNavigate: (tab: MobileTab) => void;
  onToast: (msg: string) => void;
  openGarminSetupSignal?: number;
}

export function ConnectedProvidersCard({ title, onNavigate, onToast, openGarminSetupSignal }: Props) {
  const providers = useActivitiesStore(s => s.providers);
  const disconnectProvider = useActivitiesStore(s => s.disconnectProvider);
  const syncingStrava = useActivitiesStore(s => s.syncingStrava);
  const syncStrava = useActivitiesStore(s => s.syncStrava);
  const syncingSamsungSdk = useActivitiesStore(s => s.syncingSamsungSdk);
  const syncSamsungSdk = useActivitiesStore(s => s.syncSamsungSdk);
  const syncingGarmin = useActivitiesStore(s => s.syncingGarmin);
  const syncGarmin = useActivitiesStore(s => s.syncGarmin);

  const [setupProvider, setSetupProvider] = useState<ProviderId | null>(null);
  const [confirmDisconnectProvider, setConfirmDisconnectProvider] = useState<ProviderId | null>(null);
  const isAndroidSamsungSdk = isSamsungSdkSupportedPlatform();

  useEffect(() => {
    if (openGarminSetupSignal && openGarminSetupSignal > 0) {
      setSetupProvider('garmin');
    }
  }, [openGarminSetupSignal]);

  const handleProviderTap = (id: ProviderId) => {
    if (id === 'samsung' && !isAndroidSamsungSdk && !providers.samsung.connected) {
      onToast('Samsung Health direct sync is only available in the Android app. Import a Samsung ZIP below.');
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
      <div className="m-settings-title">{title}</div>
      <div className="m-settings-group">
        {SHOW_EXTRA_PROVIDERS && (
          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Strava</b>
              <p>OAuth 2.0 auto-sync for runs &amp; streams</p>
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
              <p>{isAndroidSamsungSdk ? 'Direct on-device sync via Samsung Health SDK' : 'Android app only · use ZIP import below'}</p>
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

      <ProviderConnectSheet
        provider={setupProvider}
        onClose={() => setSetupProvider(null)}
        onNavigate={onNavigate}
        onToast={onToast}
      />
    </>
  );
}
