import { useState } from 'react';
import { type StoredVideoMeta, useVideoLibraryStore } from '../../state/videoLibraryStore';
import { BottomSheet } from './BottomSheet';
import { VideoPlayerSheet } from './VideoPlayerSheet';

interface Props {
  open: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}

function fmtDateShort(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function SavedVideosSheet({ open, onClose, onToast }: Props) {
  const videos = useVideoLibraryStore(s => s.videos);
  const toggleBookmark = useVideoLibraryStore(s => s.toggleBookmark);
  const deleteVideo = useVideoLibraryStore(s => s.deleteVideo);
  const clearCachedVideos = useVideoLibraryStore(s => s.clearCachedVideos);

  const [playing, setPlaying] = useState<StoredVideoMeta | null>(null);

  const savedVideos = videos.filter(v => v.bookmarked);
  const cachedVideos = videos.filter(v => !v.bookmarked);

  const renderRow = (v: StoredVideoMeta) => (
    <div
      key={v.id}
      data-testid={`video-item-${v.id}`}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        background: 'var(--panel)',
        border: '1px solid var(--line)',
        borderRadius: 12,
        padding: '10px 12px',
      }}
    >
      <button
        type="button"
        onClick={() => setPlaying(v)}
        style={{
          flex: 1,
          minWidth: 0,
          background: 'transparent',
          border: 0,
          padding: 0,
          textAlign: 'left',
          color: 'var(--text)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <span style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: 'rgba(255, 90, 31, 0.16)',
          color: '#ff5a1f',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          fontSize: 13,
          fontWeight: 800,
        }}>
          ▶
        </span>
        <div style={{ minWidth: 0 }}>
          <b style={{ fontSize: 13, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {v.activityName}
          </b>
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>
            {(v.bytes / 1e6).toFixed(1)} MB · {v.width}×{v.height} · {fmtDateShort(v.createdAt)}
          </span>
        </div>
      </button>

      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
        <button
          type="button"
          className="m-pill-btn"
          aria-label={v.bookmarked ? 'Remove bookmark' : 'Bookmark video'}
          title={v.bookmarked ? 'Remove bookmark' : 'Bookmark video'}
          onClick={async () => {
            const next = await toggleBookmark(v.id);
            onToast(next ? 'Saved permanently' : 'Moved back to recent cache');
          }}
          style={{
            width: 32,
            height: 32,
            padding: 0,
            justifyContent: 'center',
            borderColor: v.bookmarked ? 'rgba(255, 90, 31, 0.55)' : undefined,
            color: v.bookmarked ? '#ff5a1f' : undefined,
          }}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill={v.bookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
        </button>
        <button
          type="button"
          className="m-pill-btn"
          aria-label="Delete video"
          title="Delete video"
          onClick={async () => {
            await deleteVideo(v.id);
            onToast('Video deleted');
          }}
          style={{
            width: 32,
            height: 32,
            padding: 0,
            justifyContent: 'center',
            color: '#ff7a7a',
            borderColor: 'rgba(255, 122, 122, 0.35)',
          }}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          </svg>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <BottomSheet open={open} onClose={onClose} testId="saved-videos-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <b style={{ fontSize: 16 }}>🎬 Videos Library</b>
          <button type="button" className="m-pill-btn" style={{ height: 28, fontSize: 11 }} onClick={onClose}>
            Done
          </button>
        </div>

        <div data-testid="saved-videos-section" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <b style={{ fontSize: 12, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Saved ({savedVideos.length})
            </b>
            <span style={{ fontSize: 11, color: 'var(--muted)' }}>Kept permanently</span>
          </div>
          {savedVideos.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)', padding: '8px 0' }}>
              No bookmarked videos yet. Tap the bookmark icon on any generated video to keep it permanently.
            </p>
          ) : (
            savedVideos.map(renderRow)
          )}
        </div>

        <div data-testid="cached-videos-section" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <b style={{ fontSize: 12, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Cached ({cachedVideos.length}/4)
            </b>
            {cachedVideos.length > 0 && (
              <button
                type="button"
                className="m-pill-btn"
                data-testid="clear-cached-videos-btn"
                style={{ height: 26, fontSize: 11, color: '#ff7a7a', borderColor: 'rgba(255,122,122,0.35)' }}
                onClick={async () => {
                  await clearCachedVideos();
                  onToast('Cleared cached videos');
                }}
              >
                Clear Cache
              </button>
            )}
          </div>
          {cachedVideos.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)', padding: '8px 0' }}>
              No recently cached renders. The last 4 exported videos are cached here automatically.
            </p>
          ) : (
            cachedVideos.map(renderRow)
          )}
        </div>
      </BottomSheet>

      <VideoPlayerSheet
        video={playing}
        onClose={() => setPlaying(null)}
        onToast={onToast}
      />
    </>
  );
}
