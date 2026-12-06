import { useEffect, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  DEFAULT_CLOUD_SYNC_URL,
  deriveMcpUrl,
  ensureCloudAccount,
  loadCloudSyncConfig,
  saveCloudSyncConfig,
} from '../../core/sync/cloudSync';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useBackHandler } from './backHandler';

interface Props {
  backLabel?: string;
  onBack: () => void;
  onToast: (msg: string) => void;
}

type AiToolId =
  | 'claude_desktop'
  | 'claude_web'
  | 'chatgpt'
  | 'cursor'
  | 'antigravity'
  | 'vscode';

const AI_TOOL_OPTIONS: Array<{ id: AiToolId; label: string }> = [
  { id: 'claude_desktop', label: 'Claude Desktop' },
  { id: 'claude_web', label: 'Claude.ai / Claude Mobile' },
  { id: 'chatgpt', label: 'ChatGPT (Developer Mode)' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'antigravity', label: 'Antigravity / Windsurf' },
  { id: 'vscode', label: 'VS Code (Copilot MCP)' },
];

function CodePath({ children }: { children: string }) {
  return (
    <code
      style={{
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 11,
        padding: '1px 5px',
        borderRadius: 5,
        background: 'var(--bg)',
        border: '1px solid var(--line)',
        color: 'var(--text)',
        wordBreak: 'break-all',
      }}
    >
      {children}
    </code>
  );
}

function CopyIcon({ size = 14 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function SyncIcon({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 16h5v5" />
    </svg>
  );
}

function ShareIcon({ size = 15 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </svg>
  );
}

const fieldLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--muted)',
  marginBottom: 4,
};

const fieldInputStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  height: 36,
  padding: '0 10px',
  borderRadius: 8,
  border: '1px solid var(--line)',
  background: 'var(--panel-2)',
  color: 'var(--text)',
  fontSize: 13,
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};

const readonlyFieldStyle: React.CSSProperties = {
  ...fieldInputStyle,
  display: 'flex',
  alignItems: 'center',
  overflow: 'hidden',
  whiteSpace: 'nowrap',
  textOverflow: 'ellipsis',
  userSelect: 'none',
  cursor: 'default',
};
const copyBtnStyle: React.CSSProperties = {
  flexShrink: 0,
  height: 36,
  padding: '0 12px',
  fontSize: 12,
};

export function CloudSyncPage({ backLabel = 'Settings', onBack, onToast }: Props) {
  useBackHandler(true, onBack);

  const syncToCloudNow = useActivitiesStore(s => s.syncToCloudNow);
  const pullFromCloudNow = useActivitiesStore(s => s.pullFromCloudNow);
  const activitiesCount = useActivitiesStore(s => s.activities.length);

  const initial = loadCloudSyncConfig();
  const [syncUrl, setSyncUrl] = useState(initial.syncUrl || DEFAULT_CLOUD_SYNC_URL);
  const [syncKey, setSyncKey] = useState(initial.syncKey);
  const [mcpToken, setMcpToken] = useState(initial.mcpToken || '');
  const [lastSyncedAt, setLastSyncedAt] = useState(initial.lastSyncedAt);
  const [lastSyncedCount, setLastSyncedCount] = useState(initial.lastSyncedCount);
  const [showRestore, setShowRestore] = useState(false);
  const [selectedTool, setSelectedTool] = useState<AiToolId>('claude_desktop');
  const [busy, setBusy] = useState<'sync' | 'init' | null>(null);

  const mcpUrl = deriveMcpUrl(syncUrl);

  useEffect(() => {
    if (syncKey) return;
    let cancelled = false;
    setBusy('init');
    ensureCloudAccount(loadCloudSyncConfig())
      .then(cfg => {
        if (cancelled) return;
        setSyncKey(cfg.syncKey);
        setMcpToken(cfg.mcpToken || '');
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setBusy(null);
      });
    return () => { cancelled = true; };
  }, [syncKey]);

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

  const shareText = async (text: string, title: string, label: string) => {
    const nativeBridge = (window as unknown as {
      StrideLensNative?: { shareText?: (t: string, body: string) => boolean };
    }).StrideLensNative;
    if (Capacitor.isNativePlatform() && nativeBridge?.shareText?.(title, text)) {
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    await copyText(text, label);
  };

  const handleSync = async () => {
    persist();
    setBusy('sync');
    try {
      const pullRes = await pullFromCloudNow();
      const pushRes = await syncToCloudNow();
      const updated = loadCloudSyncConfig();
      setSyncKey(updated.syncKey);
      setMcpToken(updated.mcpToken || '');
      setLastSyncedAt(pushRes.serverTime);
      setLastSyncedCount(pushRes.total);
      onToast(
        pullRes.added > 0
          ? `Synced ${pushRes.total} activities (${pullRes.added} pulled)`
          : `Synced ${pushRes.total} activities to cloud`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cloud sync failed');
    } finally {
      setBusy(null);
    }
  };

  const tokenDisplay = mcpToken.trim() || '<YOUR_MCP_TOKEN>';
  const toolDetails: Record<
    AiToolId,
    { title: string; hint: ReactNode; configText: string; isJson: boolean }
  > = {
    claude_desktop: {
      title: 'Claude Desktop',
      hint: (
        <>
          Paste into <CodePath>claude_desktop_config.json</CodePath> (Mac:{' '}
          <CodePath>~/Library/Application Support/Claude/claude_desktop_config.json</CodePath> · Windows:{' '}
          <CodePath>%APPDATA%\Claude\claude_desktop_config.json</CodePath>).
        </>
      ),
      isJson: true,
      configText: JSON.stringify(
        {
          mcpServers: {
            stridelens: {
              command: 'npx',
              args: [
                '-y',
                'mcp-remote',
                mcpUrl,
                '--header',
                `Authorization: Bearer ${tokenDisplay}`,
              ],
            },
          },
        },
        null,
        2
      ),
    },
    claude_web: {
      title: 'Claude.ai / Claude Mobile',
      hint: 'Open Customize → Connectors (or Settings → Connectors) → + → Add custom connector, then enter the URL and Bearer token under Advanced Settings.',
      isJson: false,
      configText: `Name: StrideLens\nRemote MCP URL: ${mcpUrl}\nAuthentication: Bearer Token\nToken: ${tokenDisplay}`,
    },
    chatgpt: {
      title: 'ChatGPT (Developer Mode)',
      hint: 'Open Settings → Apps & Connectors → Advanced Settings → enable Developer Mode → Add custom MCP server. Paste the URL below and select No authentication (your token is in the URL).',
      isJson: false,
      configText: `Name: StrideLens\nMCP Server URL: ${mcpUrl}?token=${tokenDisplay}\nAuthentication: No authentication`,
    },
    cursor: {
      title: 'Cursor',
      hint: (
        <>
          Paste into <CodePath>~/.cursor/mcp.json</CodePath> or <CodePath>.cursor/mcp.json</CodePath> in your workspace.
        </>
      ),
      isJson: true,
      configText: JSON.stringify(
        {
          mcpServers: {
            stridelens: {
              url: mcpUrl,
              headers: {
                Authorization: `Bearer ${tokenDisplay}`,
              },
            },
          },
        },
        null,
        2
      ),
    },
    antigravity: {
      title: 'Antigravity / Windsurf',
      hint: (
        <>
          Paste into <CodePath>~/.gemini/antigravity/mcp_config.json</CodePath> or{' '}
          <CodePath>~/.codeium/windsurf/mcp_config.json</CodePath>.
        </>
      ),
      isJson: true,
      configText: JSON.stringify(
        {
          mcpServers: {
            stridelens: {
              serverUrl: mcpUrl,
              headers: {
                Authorization: `Bearer ${tokenDisplay}`,
              },
            },
          },
        },
        null,
        2
      ),
    },
    vscode: {
      title: 'VS Code (Copilot MCP)',
      hint: (
        <>
          Paste into <CodePath>.vscode/mcp.json</CodePath> or run <CodePath>MCP: Open User Configuration</CodePath>.
        </>
      ),
      isJson: true,
      configText: JSON.stringify(
        {
          servers: {
            stridelens: {
              type: 'http',
              url: mcpUrl,
              headers: {
                Authorization: `Bearer ${tokenDisplay}`,
              },
            },
          },
        },
        null,
        2
      ),
    },
  };
  const activeTool = toolDetails[selectedTool];

  return (
    <>
      <header className="m-header">
        <button
          type="button"
          className="m-pill-btn"
          onClick={onBack}
          style={{ height: 32, padding: '0 12px', gap: 5 }}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <line x1="19" y1="12" x2="5" y2="12" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
          <span>{backLabel}</span>
        </button>
        <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>Cloud &amp; AI (MCP)</span>
      </header>

      <div className="m-scroll">
        <div className="m-connect-card" style={{ padding: '12px 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <b style={{ fontSize: 14 }}>Cloud Sync</b>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>{activitiesCount} local</span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {lastSyncedAt
                  ? `Synced ${new Date(lastSyncedAt).toLocaleString()}${typeof lastSyncedCount === 'number' ? ` · ${lastSyncedCount} in cloud` : ''}`
                  : 'Back up runs for AI & other devices'}
              </div>
            </div>
            <button
              type="button"
              className="m-btn-primary"
              style={{ width: 'auto', flexShrink: 0, height: 36, padding: '0 14px', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              disabled={busy !== null}
              onClick={handleSync}
            >
              <SyncIcon size={14} />
              <span>{busy === 'sync' ? 'Syncing…' : 'Sync Now'}</span>
            </button>
          </div>
        </div>

        <div className="m-settings-title" style={{ marginTop: 14 }}>Connect AI Assistant (MCP)</div>
        <div className="m-connect-card" style={{ padding: 16 }}>
          <label className="m-field-label">Select AI Tool</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
            {AI_TOOL_OPTIONS.map(opt => {
              const active = selectedTool === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedTool(opt.id)}
                  style={{
                    padding: '7px 12px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                    border: active ? '1px solid var(--accent)' : '1px solid var(--line)',
                    background: active ? 'rgba(255, 90, 31, 0.14)' : 'var(--panel-2)',
                    color: active ? 'var(--accent)' : 'var(--text)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <p className="m-connect-desc" style={{ margin: '0 0 12px', lineHeight: 1.45 }}>
            {activeTool.hint}
          </p>

          {activeTool.isJson ? (
            <pre
              style={{
                margin: 0,
                padding: '12px 14px',
                borderRadius: 10,
                background: 'var(--bg)',
                border: '1px solid var(--line)',
                fontSize: 11,
                lineHeight: 1.5,
                overflowX: 'auto',
                color: 'var(--text)',
                userSelect: 'all',
              }}
            >
              {activeTool.configText}
            </pre>
          ) : selectedTool === 'chatgpt' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label style={fieldLabelStyle}>ChatGPT MCP URL (includes your token)</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div style={readonlyFieldStyle}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {mcpToken ? `${mcpUrl}?token=${tokenDisplay}` : mcpUrl}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="m-pill-btn"
                    style={{ ...copyBtnStyle, gap: 5 }}
                    disabled={!mcpToken.trim()}
                    onClick={() => copyText(`${mcpUrl}?token=${tokenDisplay}`, 'ChatGPT MCP URL')}
                  >
                    <CopyIcon size={13} />
                    <span>Copy</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label style={fieldLabelStyle}>Remote MCP URL</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div style={readonlyFieldStyle}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{mcpUrl}</span>
                  </div>
                  <button type="button" className="m-pill-btn" style={{ ...copyBtnStyle, gap: 5 }} onClick={() => copyText(mcpUrl, 'MCP URL')}>
                    <CopyIcon size={13} />
                    <span>Copy</span>
                  </button>
                </div>
              </div>
              <div>
                <label style={fieldLabelStyle}>Bearer Token</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div style={{ ...readonlyFieldStyle, color: mcpToken ? 'var(--text)' : 'var(--muted)' }}>
                    {mcpToken
                      ? '•'.repeat(20)
                      : busy === 'init'
                        ? 'Generating…'
                        : 'Tap Sync Now to generate'}
                  </div>
                  <button
                    type="button"
                    className="m-pill-btn"
                    style={{ ...copyBtnStyle, gap: 5 }}
                    disabled={!mcpToken.trim()}
                    onClick={() => copyText(mcpToken.trim(), 'MCP token')}
                  >
                    <CopyIcon size={13} />
                    <span>Copy</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
            <button
              type="button"
              className="m-btn-primary"
              style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              onClick={() => copyText(activeTool.configText, `${activeTool.title} config`)}
            >
              <CopyIcon size={15} />
              <span>Copy {activeTool.isJson ? 'JSON' : 'Config'}</span>
            </button>
            <button
              type="button"
              className="m-btn-outline"
              style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              onClick={() => shareText(activeTool.configText, `StrideLens ${activeTool.title} MCP`, `${activeTool.title} config`)}
            >
              <ShareIcon size={15} />
              <span>Share</span>
            </button>
          </div>
        </div>

        <div className="m-settings-title" style={{ marginTop: 18 }}>Multi-Device &amp; Advanced</div>
        <div className="m-connect-card" style={{ padding: 16, marginBottom: 24 }}>
          <button
            type="button"
            className="m-pill-btn"
            style={{ width: '100%', justifyContent: 'space-between' }}
            onClick={() => setShowRestore(v => !v)}
          >
            <span>Link Another Device / Custom URL</span>
            <span>{showRestore ? '▲' : '▼'}</span>
          </button>

          {showRestore && (
            <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={fieldLabelStyle}>Device Recovery Sync Key</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="password"
                    value={syncKey}
                    onChange={e => setSyncKey(e.target.value)}
                    onBlur={persist}
                    placeholder="Auto-generated per device"
                    style={fieldInputStyle}
                  />
                  <button
                    type="button"
                    className="m-pill-btn"
                    style={{ ...copyBtnStyle, gap: 5 }}
                    disabled={!syncKey.trim()}
                    onClick={() => copyText(syncKey.trim(), 'Recovery key')}
                  >
                    <CopyIcon size={13} />
                    <span>Copy</span>
                  </button>
                </div>
              </div>

              <div>
                <label style={fieldLabelStyle}>Custom Backend URL</label>
                <input
                  type="url"
                  value={syncUrl}
                  onChange={e => setSyncUrl(e.target.value)}
                  onBlur={persist}
                  placeholder={DEFAULT_CLOUD_SYNC_URL}
                  style={{ ...fieldInputStyle, width: '100%' }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
