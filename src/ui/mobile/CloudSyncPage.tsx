import { useEffect, useState, type ReactNode } from 'react';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import {
  DEFAULT_CLOUD_SYNC_URL,
  deriveMcpUrl,
  ensureCloudAccount,
  loadCloudSyncConfig,
  saveCloudSyncConfig,
} from '../../core/sync/cloudSync';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useAuthStore } from '../../state/authStore';
import { useBackHandler } from './backHandler';

interface Props {
  backLabel?: string;
  onBack: () => void;
  onToast: (msg: string) => void;
}

type AiToolId =
  | 'claude_web'
  | 'claude_mobile'
  | 'claude_desktop'
  | 'chatgpt_web'
  | 'chatgpt_mobile'
  | 'cursor'
  | 'antigravity'
  | 'vscode';

const AI_TOOL_OPTIONS: Array<{ id: AiToolId; label: string }> = [
  { id: 'claude_web', label: 'Claude.ai (Web)' },
  { id: 'claude_mobile', label: 'Claude (Mobile)' },
  { id: 'claude_desktop', label: 'Claude Desktop' },
  { id: 'chatgpt_web', label: 'ChatGPT (Web)' },
  { id: 'chatgpt_mobile', label: 'ChatGPT (Mobile)' },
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

function formatSyncedTime(tsMs: number): string {
  const diffMs = Date.now() - tsMs;
  if (diffMs >= 0 && diffMs < 60_000) return 'Synced just now';

  const d = new Date(tsMs);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfTarget) / 86_400_000);
  const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  if (dayDiff === 0) return `Synced today, ${timeStr}`;
  if (dayDiff === 1) return `Synced yesterday, ${timeStr}`;
  return `Synced ${d.toLocaleString()}`;
}

const SELECTED_TOOL_STORAGE_KEY = 'stridelens:selectedAiTool';

function loadSelectedTool(): AiToolId {
  try {
    const saved = localStorage.getItem(SELECTED_TOOL_STORAGE_KEY);
    if (saved && AI_TOOL_OPTIONS.some(opt => opt.id === saved)) {
      return saved as AiToolId;
    }
  } catch {
    // Ignore storage errors
  }
  return 'claude_web';
}

export function CloudSyncPage({ backLabel = 'Settings', onBack, onToast }: Props) {
  useBackHandler(true, onBack);

  const syncToCloudNow = useActivitiesStore(s => s.syncToCloudNow);
  const pullFromCloudNow = useActivitiesStore(s => s.pullFromCloudNow);
  const activitiesCount = useActivitiesStore(s => s.activities.length);
  const authSessionToken = useAuthStore(s => s.sessionToken);
  const authMcpToken = useAuthStore(s => s.mcpToken);
  const authUser = useAuthStore(s => s.user);

  const initial = loadCloudSyncConfig();
  const [syncUrl, setSyncUrl] = useState(initial.syncUrl || DEFAULT_CLOUD_SYNC_URL);
  const [syncKey, setSyncKey] = useState(initial.syncKey);
  const [mcpToken, setMcpToken] = useState(authMcpToken || initial.mcpToken || '');
  const [lastSyncedAt, setLastSyncedAt] = useState(initial.lastSyncedAt);
  const [lastSyncedCount, setLastSyncedCount] = useState(initial.lastSyncedCount);
  const [showRestore, setShowRestore] = useState(false);
  const [selectedTool, setSelectedTool] = useState<AiToolId>(loadSelectedTool);
  const selectTool = (id: AiToolId) => {
    setSelectedTool(id);
    try {
      localStorage.setItem(SELECTED_TOOL_STORAGE_KEY, id);
    } catch {
      // Ignore storage errors
    }
  };
  const [busy, setBusy] = useState<'sync' | 'init' | null>(null);

  const mcpUrl = deriveMcpUrl(syncUrl);

  useEffect(() => {
    if (authMcpToken) {
      setMcpToken(authMcpToken);
      return;
    }
    if (authSessionToken || syncKey) return;
    let cancelled = false;
    setBusy('init');
    ensureCloudAccount(loadCloudSyncConfig())
      .then(cfg => {
        if (cancelled) return;
        setSyncKey(cfg.syncKey);
        setMcpToken(cfg.mcpToken || '');
      })
      .catch(() => { })
      .finally(() => {
        if (!cancelled) setBusy(null);
      });
    return () => { cancelled = true; };
  }, [authMcpToken, authSessionToken, syncKey]);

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
  const chatGptWebSteps: ReactNode[] = [
    <li key="cg1">Log in to <b>chatgpt.com</b>.</li>,
    <li key="cg2">
      Open{' '}
      <a
        href="https://chatgpt.com/plugins"
        target="_blank"
        rel="noopener noreferrer"
        onClick={e => {
          if (Capacitor.isNativePlatform()) {
            e.preventDefault();
            const url = 'https://chatgpt.com/plugins';
            const nativeBridge = (window as unknown as {
              StrideLensNative?: { openInExternalBrowser?: (u: string) => boolean };
            }).StrideLensNative;
            if (!nativeBridge?.openInExternalBrowser?.(url)) {
              void Browser.open({ url });
            }
          }
        }}
        style={{ color: 'var(--accent)', fontWeight: 600, textDecoration: 'underline' }}
      >
        chatgpt.com/plugins
      </a>{' '}
      &gt; <b>Add</b> dropdown &gt; <b>Add custom MCP server</b>.
    </li>,
    <li key="cg3">Enter <b>Name</b> (<CodePath>StrideLens</CodePath>) &amp; <b>Connection / Server URL</b> below (your token is already in it).</li>,
    <li key="cg4">
      Select <b>No authentication</b>, check <b>&quot;I understand and want to continue&quot;</b>, click <b>Create as a plugin</b>, &amp; click <b>Create Plugin</b> if a confirmation popup appears.
    </li>,
  ];
  const toolDetails: Record<
    AiToolId,
    { title: string; hint: ReactNode; configText: string; isJson: boolean }
  > = {
    claude_web: {
      title: 'Claude.ai (Web)',
      hint: (
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>Open Claude &gt; <b>Sidebar &gt; Plugins &gt; Add</b> dropdown &gt; <b>Add custom connector</b>.</li>
          <li>Paste the <b>Server URL</b> below (<b>Name</b>, <b>API key</b>, &amp; <b>Send as: Authorization: Bearer</b> auto-fill).</li>
          <li>Paste the <b>API Key</b> below &amp; save.</li>
        </ol>
      ),
      isJson: false,
      configText: `Server URL: ${mcpUrl}\nSign-in method: API key\nSend as: Authorization: Bearer\nAPI key: ${tokenDisplay}`,
    },
    claude_desktop: {
      title: 'Claude Desktop',
      hint: (
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>
            Open Claude Desktop &gt; <b>Settings &gt; Developer &gt; Edit Config</b> (opens <CodePath>claude_desktop_config.json</CodePath>):
            <ul style={{ margin: '4px 0 0', paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <li>
                <b>Mac:</b> <CodePath>~/Library/Application Support/Claude/claude_desktop_config.json</CodePath>
              </li>
              <li>
                <b>Windows:</b> <CodePath>%APPDATA%\Claude\claude_desktop_config.json</CodePath>
              </li>
            </ul>
          </li>
          <li>
            If the file is empty, paste the whole JSON below. If it has other settings without <CodePath>&quot;mcpServers&quot;</CodePath>, add the <CodePath>&quot;mcpServers&quot;: &#123; ... &#125;</CodePath> block inside the outer <CodePath>&#123; &#125;</CodePath>. If <CodePath>&quot;mcpServers&quot;</CodePath> is already there, only add the <CodePath>&quot;stridelens&quot;</CodePath> entry inside it.
          </li>
          <li>Save &amp; restart Claude Desktop.</li>
        </ol>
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
    claude_mobile: {
      title: 'Claude (Mobile)',
      hint: (
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>Open Claude &gt; <b>Sidebar &gt; Settings</b> (or Profile icon) &gt; <b>Connectors &gt; + / Add &gt; Add custom connector</b>.</li>
          <li>Enter <b>Name</b> (<CodePath>StrideLens</CodePath>) &amp; <b>Server URL</b> below.</li>
          <li>
            Under <b>Authentication</b>, select <b>No sign-in</b>{' '}
            <span style={{ color: 'var(--muted)' }}>(a warning about sign-in / API keys appears—that&apos;s expected, continue below)</span>.
          </li>
          <li>Under <b>Request headers</b>, paste the <b>Header Name</b> &amp; <b>Header Value</b> below &amp; tap <b>Add</b>.</li>
        </ol>
      ),
      isJson: false,
      configText: `Name: StrideLens\nServer URL: ${mcpUrl}\nAuthentication: No sign-in\nHeader Name: Authorization\nHeader Value: Bearer ${tokenDisplay}`,
    },
    chatgpt_web: {
      title: 'ChatGPT (Web)',
      hint: (
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {chatGptWebSteps}
        </ol>
      ),
      isJson: false,
      configText: `Name: StrideLens\nServer URL: ${mcpUrl}?token=${tokenDisplay}\nAuthentication: No authentication`,
    },
    chatgpt_mobile: {
      title: 'ChatGPT (Mobile)',
      hint: (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div>
            The ChatGPT mobile app cannot add custom MCP servers directly, add it once on <b>chatgpt.com</b> (same account) &amp; it syncs to your phone:
          </div>
          <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {chatGptWebSteps}
            <li>Open the <b>ChatGPT mobile app</b> &amp; start a new chat - you should be able to use <b>StrideLens</b> plugin.</li>
          </ol>
        </div>
      ),
      isJson: false,
      configText: `Name: StrideLens\nServer URL: ${mcpUrl}?token=${tokenDisplay}\nAuthentication: No authentication`,
    },
    cursor: {
      title: 'Cursor',
      hint: (
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>
            Open <b>Cursor Settings &gt; Tools &amp; MCP &gt; Add Custom MCP</b>, or edit your config file:
            <ul style={{ margin: '4px 0 0', paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <li>
                <b>Mac / Linux:</b> <CodePath>~/.cursor/mcp.json</CodePath>
              </li>
              <li>
                <b>Windows:</b> <CodePath>%USERPROFILE%\.cursor\mcp.json</CodePath>
              </li>
            </ul>
          </li>
          <li>Paste the JSON below &amp; save.</li>
        </ol>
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
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>
            Open MCP settings &gt; <b>View raw config</b>, or edit your config file:
            <ul style={{ margin: '4px 0 0', paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <li>
                <b>Antigravity (Mac / Linux):</b> <CodePath>~/.gemini/antigravity/mcp_config.json</CodePath>
              </li>
              <li>
                <b>Antigravity (Windows):</b> <CodePath>%USERPROFILE%\.gemini\antigravity\mcp_config.json</CodePath>
              </li>
              <li>
                <b>Windsurf (Mac / Linux):</b> <CodePath>~/.codeium/windsurf/mcp_config.json</CodePath>
              </li>
              <li>
                <b>Windsurf (Windows):</b> <CodePath>%USERPROFILE%\.codeium\windsurf\mcp_config.json</CodePath>
              </li>
            </ul>
          </li>
          <li>Paste the JSON below &amp; save.</li>
        </ol>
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
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>Press <CodePath>Cmd+Shift+P</CodePath> (Mac) or <CodePath>Ctrl+Shift+P</CodePath> (Windows).</li>
          <li>Run <CodePath>MCP: Open User Configuration</CodePath> (or open <CodePath>.vscode/mcp.json</CodePath> in your project).</li>
          <li>Paste the JSON below &amp; save.</li>
        </ol>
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
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {activitiesCount} local{authUser?.email ? ` · ${authUser.email}` : ''}
                </span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {lastSyncedAt
                  ? `${formatSyncedTime(lastSyncedAt)}${typeof lastSyncedCount === 'number' ? ` · ${lastSyncedCount} in cloud` : ''}`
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
                  onClick={() => selectTool(opt.id)}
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

          <div className="m-connect-desc" style={{ margin: '0 0 12px', lineHeight: 1.45 }}>
            {activeTool.hint}
          </div>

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
          ) : selectedTool === 'chatgpt_web' || selectedTool === 'chatgpt_mobile' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[
                { label: 'Name', display: 'StrideLens', copyValue: 'StrideLens', toastLabel: 'Connector name', disabled: false },
                {
                  label: 'Server URL (includes your token)',
                  display: mcpToken ? `${mcpUrl}?token=${tokenDisplay}` : mcpUrl,
                  copyValue: `${mcpUrl}?token=${tokenDisplay}`,
                  toastLabel: 'ChatGPT Server URL',
                  disabled: !mcpToken.trim(),
                },
              ].map(row => (
                <div key={row.label}>
                  <label style={fieldLabelStyle}>{row.label}</label>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <div style={readonlyFieldStyle}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.display}</span>
                    </div>
                    <button
                      type="button"
                      className="m-pill-btn"
                      style={{ ...copyBtnStyle, gap: 5 }}
                      disabled={row.disabled}
                      onClick={() => copyText(row.copyValue, row.toastLabel)}
                    >
                      <CopyIcon size={13} />
                      <span>Copy</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : selectedTool === 'claude_mobile' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[
                { label: 'Name', display: 'StrideLens', copyValue: 'StrideLens', toastLabel: 'Connector name', disabled: false },
                { label: 'Server URL', display: mcpUrl, copyValue: mcpUrl, toastLabel: 'Server URL', disabled: false },
                { label: 'Header Name', display: 'Authorization', copyValue: 'Authorization', toastLabel: 'Header name', disabled: false },
                {
                  label: 'Header Value',
                  display: mcpToken ? `Bearer ${'•'.repeat(16)}` : busy === 'init' ? 'Generating…' : 'Tap Sync Now to generate',
                  copyValue: `Bearer ${mcpToken.trim()}`,
                  toastLabel: 'Header value',
                  disabled: !mcpToken.trim(),
                  muted: !mcpToken,
                },
              ].map(row => (
                <div key={row.label}>
                  <label style={fieldLabelStyle}>{row.label}</label>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <div style={{ ...readonlyFieldStyle, color: row.muted ? 'var(--muted)' : 'var(--text)' }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.display}</span>
                    </div>
                    <button
                      type="button"
                      className="m-pill-btn"
                      style={{ ...copyBtnStyle, gap: 5 }}
                      disabled={row.disabled}
                      onClick={() => copyText(row.copyValue, row.toastLabel)}
                    >
                      <CopyIcon size={13} />
                      <span>Copy</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label style={fieldLabelStyle}>Server URL</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div style={readonlyFieldStyle}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{mcpUrl}</span>
                  </div>
                  <button type="button" className="m-pill-btn" style={{ ...copyBtnStyle, gap: 5 }} onClick={() => copyText(mcpUrl, 'Server URL')}>
                    <CopyIcon size={13} />
                    <span>Copy</span>
                  </button>
                </div>
              </div>
              <div>
                <label style={fieldLabelStyle}>API Key (Authorization: Bearer)</label>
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
                    onClick={() => copyText(mcpToken.trim(), 'API Key')}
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

        <div className="m-settings-title" style={{ marginTop: 18 }}>Advanced</div>
        <div className="m-connect-card" style={{ padding: 16, marginBottom: 24 }}>
          <button
            type="button"
            className="m-pill-btn"
            style={{ width: '100%', justifyContent: 'space-between' }}
            onClick={() => setShowRestore(v => !v)}
          >
            <span>Custom Backend URL</span>
            <span>{showRestore ? '▲' : '▼'}</span>
          </button>

          {showRestore && (
            <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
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
