import { useRef, useState } from 'react';
import { markDuplicates } from '../../core/activity/dedup';
import { parseUploadedFile } from '../../core/activity/parsers';
import type { ParsedActivityCandidate } from '../../core/activity/types';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useAuthStore } from '../../state/authStore';
import { useStore } from '../../state/store';
import { distUnit, eleUnit, formatDistanceValue, formatElevationValue } from '../../core/util/units';
import { BottomSheet } from './BottomSheet';
import { CloudSyncPage } from './CloudSyncPage';
import { ConnectedProvidersCard } from './ConnectedProvidersCard';
import { HeaderAccountButton } from './HeaderAccountButton';
import type { MobileTab } from './TimelineTab';

interface Props {
  onNavigate: (tab: MobileTab) => void;
  onToast: (msg: string) => void;
}

function fmtDur(sec: number): string {
  if (!sec || sec <= 0) return 'Untimed';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m} min`;
}

export function UploadTab({ onNavigate, onToast }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const existing = useActivitiesStore(s => s.activities);
  const addActivities = useActivitiesStore(s => s.addActivities);
  const setActiveActivityId = useActivitiesStore(s => s.setActiveActivityId);
  const loadRawArrays = useStore(s => s.loadRawArrays);
  const units = useStore(s => s.layout.units);

  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Multi-run archive dedup state
  const [archiveName, setArchiveName] = useState('');
  const [archiveItems, setArchiveItems] = useState<ParsedActivityCandidate[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Single-run action sheet state
  const [singleCandidate, setSingleCandidate] = useState<ParsedActivityCandidate | null>(null);
  const [cloudOpen, setCloudOpen] = useState(false);

  const triggerPicker = (accept: string) => {
    setError(null);
    if (!inputRef.current) return;
    inputRef.current.accept = accept;
    inputRef.current.value = '';
    inputRef.current.click();
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setParsing(true);
    setError(null);
    try {
      const result = await parseUploadedFile(file);
      const checked = markDuplicates(result.candidates, existing);

      if (result.kind === 'multi_archive') {
        setArchiveName(result.fileName);
        setArchiveItems(checked);
        setSelectedIds(new Set(checked.filter(c => !c.isDuplicate).map(c => c.id)));
      } else if (checked.length > 0) {
        setSingleCandidate(checked[0]);
      }
    } catch (e) {
      setError((e as Error).message || 'Could not parse this file.');
    } finally {
      setParsing(false);
    }
  };

  const toggleArchiveId = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const confirmArchiveImport = async () => {
    if (!archiveItems) return;
    const chosen = archiveItems.filter(c => selectedIds.has(c.id));
    setArchiveItems(null);
    if (chosen.length === 0) return;

    const { added } = await addActivities(chosen, { skipDuplicates: false });
    onToast(`Imported ${added.length} run${added.length === 1 ? '' : 's'} into your Timeline`);
    onNavigate('timeline');
  };

  const handleSingleAction = async (mode: 'flyover' | 'timeline') => {
    if (!singleCandidate) return;
    const cand = singleCandidate;
    setSingleCandidate(null);

    if (!cand.isDuplicate) {
      await addActivities([cand], { skipDuplicates: true });
    }

    if (mode === 'flyover') {
      if (cand.rawArrays) {
        setActiveActivityId(cand.isDuplicate && cand.duplicateOf ? cand.duplicateOf.id : cand.id);
        await loadRawArrays(cand.name, cand.rawArrays);
        onNavigate('flyover');
        if (cand.isDuplicate) {
          onToast('Loaded in Flyover Studio (already in Timeline)');
        }
      }
    } else {
      onToast(cand.isDuplicate ? 'Already in your Timeline' : 'Saved to Timeline');
      onNavigate('timeline');
    }
  };

  const newCount = archiveItems ? archiveItems.filter(c => !c.isDuplicate).length : 0;
  const dupCount = archiveItems ? archiveItems.filter(c => c.isDuplicate).length : 0;

  if (cloudOpen) {
    return (
      <CloudSyncPage
        backLabel="Import"
        onBack={() => setCloudOpen(false)}
        onToast={onToast}
      />
    );
  }

  return (
    <>
      <header className="m-header">
        <div className="m-brand-group">
          <span>Import Fitness Data</span>
        </div>
        <HeaderAccountButton />
      </header>

      <input
        ref={inputRef}
        type="file"
        data-testid="mobile-file-input"
        style={{ display: 'none' }}
        onChange={e => handleFileChange(e.target.files?.[0])}
      />

      <div className="m-scroll">
        <ConnectedProvidersCard
          title="Auto-Sync"
          onNavigate={onNavigate}
          onToast={onToast}
        />

        <div className="m-settings-title" style={{ marginTop: 4 }}>Manual File Import</div>
        <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, margin: 0 }}>
          Select your workout files from phone storage, Downloads, Google Drive, or iCloud. All parsing and deduplication runs locally on your device.
        </p>

        <button
          className="m-upload-tile"
          data-testid="upload-tile-samsung"
          disabled={parsing}
          onClick={() => triggerPicker('.zip')}
        >
          <div className="m-upload-icon" style={{ color: '#2196F3' }}>📦</div>
          <div className="m-upload-info">
            <b>Samsung Health Export ZIP</b>
            <p>Personal data archive download with full GPS</p>
          </div>
        </button>

        <button
          className="m-upload-tile"
          data-testid="upload-tile-garmin"
          disabled={parsing}
          onClick={() => triggerPicker('.fit,.zip')}
        >
          <div className="m-upload-icon" style={{ color: '#00a8ff' }}>⌚</div>
          <div className="m-upload-info">
            <b>Garmin / Wahoo .FIT or ZIP</b>
            <p>Binary workout track or Garmin Connect Export ZIP</p>
          </div>
        </button>

        <button
          className="m-upload-tile"
          data-testid="upload-tile-gpx"
          disabled={parsing}
          onClick={() => triggerPicker('.gpx')}
        >
          <div className="m-upload-icon" style={{ color: '#ff5a1f' }}>🗺️</div>
          <div className="m-upload-info">
            <b>Standard GPX Track</b>
            <p>Direct upload with instant Flyover or Timeline launch</p>
          </div>
        </button>

        <button
          className="m-btn-outline"
          disabled={parsing}
          onClick={() => triggerPicker('.gpx,.fit,.zip')}
        >
          <span>📂</span>
          <span>{parsing ? 'Parsing file...' : 'Browse Any Supported File (.gpx, .fit, .zip)'}</span>
        </button>

        {error && (
          <div style={{
            background: 'rgba(255, 122, 122, 0.12)',
            border: '1px solid rgba(255, 122, 122, 0.35)',
            color: 'var(--danger, #ff7a7a)',
            padding: '10px 12px',
            borderRadius: 12,
            fontSize: 12,
          }}>
            {error}
          </div>
        )}

        <div className="m-settings-title" style={{ marginTop: 8 }}>Cloud &amp; AI Access</div>
        <div className="m-settings-group" style={{ marginBottom: 16 }}>
          <div className="m-settings-item">
            <div className="m-settings-info">
              <b>Cloud Sync &amp; AI (MCP)</b>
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
              Open
            </button>
          </div>
        </div>
      </div>

      {/* Multi-Run Archive Deduplication Sheet */}
      <BottomSheet
        open={Boolean(archiveItems)}
        onClose={() => setArchiveItems(null)}
        testId="dedup-sheet"
      >
        {archiveItems && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div>
                <b style={{ fontSize: 15 }}>{archiveName}</b>
                <p style={{ fontSize: 11, color: 'var(--muted)', margin: '2px 0 0' }}>
                  {archiveItems.length} activities detected • {newCount} New • {dupCount} Duplicates
                </p>
              </div>
              <span style={{
                fontSize: 11, fontWeight: 700, color: '#2ed47a',
                background: 'rgba(46,212,122,0.15)', padding: '3px 8px', borderRadius: 999, flexShrink: 0,
              }}>
                Dedup Ready
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
              {archiveItems.map(item => (
                <label
                  key={item.id}
                  style={{
                    padding: '10px 12px',
                    background: item.isDuplicate ? 'transparent' : 'var(--panel)',
                    border: item.isDuplicate ? '1px dashed var(--line)' : '1px solid var(--line)',
                    borderRadius: 10,
                    display: 'flex',
                    gap: 10,
                    alignItems: 'center',
                    opacity: item.isDuplicate ? 0.65 : 1,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(item.id)}
                    onChange={() => toggleArchiveId(item.id)}
                    style={{ accentColor: 'var(--accent)' }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ fontSize: 13, display: 'block' }}>
                      {item.name}
                      {item.isDuplicate && (
                        <span style={{
                          fontSize: 9, background: 'rgba(255,122,122,0.2)', color: '#ff7a7a',
                          padding: '1px 5px', borderRadius: 4, marginLeft: 6,
                        }}>
                          Duplicate
                        </span>
                      )}
                    </b>
                    <p style={{ fontSize: 11, color: 'var(--muted)', margin: '2px 0 0' }}>
                      {formatDistanceValue(item.distanceMeters, units, 2)} {distUnit(units)} • {fmtDur(item.durationSec)}
                      {item.isDuplicate && item.duplicateOf ? ` • Already in timeline (${item.duplicateOf.source})` : ''}
                    </p>
                  </div>
                </label>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <button className="m-btn-outline" style={{ flex: 1 }} onClick={() => setArchiveItems(null)}>
                Cancel
              </button>
              <button
                className="m-btn-primary"
                style={{ flex: 1 }}
                disabled={selectedIds.size === 0}
                onClick={confirmArchiveImport}
              >
                Add {selectedIds.size} Runs ✓
              </button>
            </div>
          </>
        )}
      </BottomSheet>

      {/* Single Track Action Sheet */}
      <BottomSheet
        open={Boolean(singleCandidate)}
        onClose={() => setSingleCandidate(null)}
        testId="single-track-sheet"
      >
        {singleCandidate && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div>
                <b style={{ fontSize: 15 }}>{singleCandidate.name}</b>
                <p style={{ fontSize: 11, color: 'var(--muted)', margin: '2px 0 0' }}>
                  {formatDistanceValue(singleCandidate.distanceMeters, units, 2)} {distUnit(units)} • +{formatElevationValue(singleCandidate.elevationGainMeters, units)}{eleUnit(units)} • {fmtDur(singleCandidate.durationSec)}
                </p>
              </div>
              <span style={{
                fontSize: 11, fontWeight: 700,
                color: singleCandidate.isDuplicate ? '#ff7a7a' : 'var(--accent)',
                background: singleCandidate.isDuplicate ? 'rgba(255,122,122,0.15)' : 'rgba(255,90,31,0.15)',
                padding: '3px 8px', borderRadius: 999, flexShrink: 0,
              }}>
                {singleCandidate.isDuplicate ? 'Already in Timeline' : 'Single Track'}
              </span>
            </div>

            <div style={{
              background: 'var(--panel)', border: '1px solid var(--line)',
              borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--muted)' }}>Source Format</span>
                <b>{singleCandidate.source === 'garmin' ? 'Garmin FIT' : 'Standard GPX'}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--muted)' }}>Telemetry Found</span>
                <b style={{ color: '#2ed47a' }}>
                  GPS{singleCandidate.avgHeartRate ? `, HR (${singleCandidate.avgHeartRate} bpm)` : ''}, Elevation
                </b>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button className="m-btn-primary" onClick={() => handleSingleAction('flyover')}>
                <span>Launch 3D Flyover Studio Now</span>
                <span>🎬</span>
              </button>
              <button className="m-btn-outline" onClick={() => handleSingleAction('timeline')}>
                <span>{singleCandidate.isDuplicate ? 'Open Timeline' : 'Save to Timeline Only'}</span>
                <span>📋</span>
              </button>
            </div>
          </>
        )}
      </BottomSheet>
    </>
  );
}
