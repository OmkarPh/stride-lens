import { useState } from 'react';
import {
  DEFAULT_CLOUD_SYNC_URL,
  deriveMcpUrl,
  loadCloudSyncConfig,
  saveCloudSyncConfig,
} from '../../core/sync/cloudSync';
import { useActivitiesStore } from '../../state/activitiesStore';
import { BottomSheet } from './BottomSheet';

interface Props {
  open: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function CloudSyncSheet({ open, onClose, onToast }: Props) {
  const syncToCloudNow = useActivitiesStore(s => s.syncToCloudNow);
  const pullFromCloudNow = useActivitiesStore(s => s.pullFromCloudNow);
  const activitiesCount = useActivitiesStore(s => s.activities.length);

  const initial = loadCloudSyncConfig();
  const [syncUrl, setSyncUrl] = useState(initial.syncUrl || DEFAULT_CLOUD_SYNC_URL);
  const [syncKey, setSyncKey] = useState(initial.syncKey);
  const [mcpToken, setMcpToken] = useState(initial.mcpToken || '');
  const [lastSyncedAt, setLastSyncedAt] = useState(initial.lastSyncedAt);
  const [lastSyncedCount, setLastSyncedCount] = useState(initial.lastSyncedCount);
  const [busy, setBusy] = useState<'push' | 'pull' | null>(null);

  const mcpUrl = deriveMcpUrl(syncUrl);

  const persist = () => {
    saveCloudSyncConfig({
      syncUrl: syncUrl.trim() || DEFAULT_CLOUD_SYNC_URL,
      syncKey: syncKey.trim(),
      mcpToken: mcpToken.trim(),
      lastSyncedAt,
      lastSyncedCount,
    });
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(`${label} copied`);
    } catch {
      onToast(`Unable to copy ${label}`);
    }
  };

  const handlePush = async () => {
    persist();
    if (!syncKey.trim()) {
      onToast('Enter your SYNC_API_KEY first');
      return;
    }
    setBusy('push');
    try {
      const res = await syncToCloudNow();
      setLastSyncedAt(res.serverTime);
      setLastSyncedCount(res.total);
      onToast(`Synced ${res.total} activities to MongoDB`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cloud push failed');
    } finally {
      setBusy(null);
    }
  };

  const handlePull = async () => {
    persist();
    if (!syncKey.trim()) {
      onToast('Enter your SYNC_API_KEY first');
      return;
    }
    setBusy('pull');
    try {
      const res = await pullFromCloudNow();
      onToast(res.added > 0 ? `Pulled ${res.added} new activities` : 'Already up to date');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cloud pull failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose}>
      <div className="m-sheet-title">Cloud Sync &amp; AI (MCP)</div>
      <div className="m-sheet-stack">
        <div className="m-connect-card">
          <div className="m-connect-desc" style={{ marginBottom: 10 }}>
            Sync your {activitiesCount} activity summaries to MongoDB Atlas so Claude, ChatGPT, and your other devices can access them.
          </div>

          <label className="m-field-label">Sync Endpoint URL</label>
          <input
            type="url"
            className="m-input"
            value={syncUrl}
            onChange={e => setSyncUrl(e.target.value)}
            onBlur={persist}
            placeholder={DEFAULT_CLOUD_SYNC_URL}
          />

          <label className="m-field-label" style={{ marginTop: 10 }}>Sync API Key (SYNC_API_KEY)</label>
          <input
            type="password"
            className="m-input"
            value={syncKey}
            onChange={e => setSyncKey(e.target.value)}
            onBlur={persist}
            placeholder="Paste SYNC_API_KEY from Vercel"
          />

          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button
              type="button"
              className="m-btn-primary"
              style={{ flex: 1 }}
              disabled={busy !== null}
              onClick={handlePush}
            >
              {busy === 'push' ? 'Pushing…' : 'Push to Cloud'}
            </button>
            <button
              type="button"
              className="m-pill-btn"
              style={{ flex: 1, justifyContent: 'center' }}
              disabled={busy !== null}
              onClick={handlePull}
            >
              {busy === 'pull' ? 'Pulling…' : 'Pull from Cloud'}
            </button>
          </div>

          {lastSyncedAt && (
            <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 8 }}>
              Last synced: {new Date(lastSyncedAt).toLocaleString()}
              {typeof lastSyncedCount === 'number' ? ` · ${lastSyncedCount} in cloud` : ''}
            </div>
          )}
        </div>

        <div className="m-connect-card">
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>Connect Claude / ChatGPT (MCP)</div>
          <div className="m-connect-desc" style={{ marginBottom: 10 }}>
            Add a custom Remote MCP connector in Claude or ChatGPT using the URL and Bearer token below.
          </div>

          <label className="m-field-label">Remote MCP URL</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="text"
              className="m-input"
              readOnly
              value={mcpUrl}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="m-pill-btn"
              onClick={() => copyText(mcpUrl, 'MCP URL')}
            >
              Copy
            </button>
          </div>

          <label className="m-field-label" style={{ marginTop: 10 }}>MCP Bearer Token (optional, for quick copy)</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="password"
              className="m-input"
              value={mcpToken}
              onChange={e => setMcpToken(e.target.value)}
              onBlur={persist}
              placeholder="Paste MCP_AUTH_TOKEN"
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="m-pill-btn"
              disabled={!mcpToken.trim()}
              onClick={() => copyText(mcpToken.trim(), 'MCP token')}
            >
              Copy
            </button>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
}
