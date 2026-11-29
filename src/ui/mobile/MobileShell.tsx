import { Component, useEffect, useState, type ReactNode } from 'react';
import type { StoredActivity } from '../../core/activity/types';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useVideoLibraryStore } from '../../state/videoLibraryStore';
import { useStore } from '../../state/store';
import { recordAction } from '../../core/diagnostics/logger';
import { ExportDialog } from '../ExportDialog';
import { FlyoverTab } from './FlyoverTab';
import { SettingsTab } from './SettingsTab';
import { SplashOverlay } from './SplashOverlay';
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

  useEffect(() => {
    restoreActivities();
    restoreVideos();
  }, [restoreActivities, restoreVideos]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast(cur => (cur === msg ? null : cur));
    }, 3000);
  };

  const handleGenerateFlyover = async (activity: StoredActivity) => {
    const streams = await loadActivityStreams(activity.id);
    if (!streams) {
      showToast('No GPS stream cached for this activity.');
      return;
    }
    setActiveActivityId(activity.id);
    setTab('flyover');
    await loadRawArrays(activity.name, streams);
  };

  return (
    <div className="m-shell" data-testid="mobile-shell">
      <SplashOverlay />
      {toast && <div key={toast} className="m-toast" role="status">{toast}</div>}

      <main className="m-viewport" key={tab}>
        <TabErrorBoundary tabKey={tab}>
          {tab === 'timeline' && (
            <TimelineTab onNavigate={setTab} onGenerateFlyover={handleGenerateFlyover} />
          )}
          {tab === 'flyover' && (
            <FlyoverTab onNavigate={setTab} onOpenExport={() => setExportOpen(true)} />
          )}
          {tab === 'upload' && (
            <UploadTab onNavigate={setTab} onToast={showToast} />
          )}
          {tab === 'settings' && (
            <SettingsTab onNavigate={setTab} onToast={showToast} />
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
          className={`m-nav-item ${tab === 'upload' ? 'active' : ''}`}
          data-testid="nav-upload"
          onClick={() => setTab('upload')}
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          <span>Upload</span>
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
    </div>
  );
}
