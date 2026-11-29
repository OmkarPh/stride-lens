import { useEffect, useState } from 'react';
import { downloadVideoBlob, shareVideoBlob } from '../../core/export/videoActions';
import { type StoredVideoMeta, useVideoLibraryStore } from '../../state/videoLibraryStore';
import { BottomSheet } from './BottomSheet';

interface Props {
  video: StoredVideoMeta | null;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

export function VideoPlayerSheet({ video, onClose, onToast }: Props) {
  const loadVideoBlob = useVideoLibraryStore(s => s.loadVideoBlob);
  const toggleBookmark = useVideoLibraryStore(s => s.toggleBookmark);
  const videos = useVideoLibraryStore(s => s.videos);

  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const liveVideo = video ? (videos.find(v => v.id === video.id) ?? video) : null;

  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    if (!video) {
      setBlob(null);
      setUrl(null);
      return;
    }
    setLoading(true);
    loadVideoBlob(video.id).then(res => {
      if (!active) return;
      setLoading(false);
      if (res) {
        objUrl = URL.createObjectURL(res);
        setBlob(res);
        setUrl(objUrl);
      } else {
        setBlob(null);
        setUrl(null);
      }
    });
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [video?.id, loadVideoBlob]);

  return (
    <BottomSheet open={Boolean(video)} onClose={onClose} testId="video-player-sheet">
      {liveVideo && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <b style={{ fontSize: 15, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {liveVideo.activityName}
              </b>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                {(liveVideo.bytes / 1e6).toFixed(1)} MB · {liveVideo.width}×{liveVideo.height} · {liveVideo.durationSec.toFixed(0)}s
              </span>
            </div>
            <button
              type="button"
              className="m-pill-btn"
              data-testid="player-bookmark-btn"
              onClick={async () => {
                const next = await toggleBookmark(liveVideo.id);
                onToast?.(next ? 'Video bookmarked permanently' : 'Removed bookmark');
              }}
              style={{
                height: 32,
                padding: '0 10px',
                gap: 5,
                flexShrink: 0,
                borderColor: liveVideo.bookmarked ? 'rgba(255, 90, 31, 0.55)' : undefined,
                color: liveVideo.bookmarked ? '#ff5a1f' : undefined,
              }}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill={liveVideo.bookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
              </svg>
              <span>{liveVideo.bookmarked ? 'Bookmarked' : 'Bookmark'}</span>
            </button>
          </div>

          {loading ? (
            <div style={{ height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)', fontSize: 13 }}>
              Loading video…
            </div>
          ) : url ? (
            <video
              src={url}
              controls
              autoPlay
              loop
              playsInline
              style={{
                width: '100%',
                maxHeight: '46vh',
                borderRadius: 12,
                background: '#000',
              }}
            />
          ) : (
            <div style={{ height: 140, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ff7a7a', fontSize: 12 }}>
              Video file is no longer available in local storage.
            </div>
          )}

          {blob && (
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="m-btn-outline"
                data-testid="player-download-btn"
                style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                onClick={async () => {
                  try {
                    const res = await downloadVideoBlob(blob, liveVideo.fileName);
                    onToast?.(res === 'shared' ? 'Opened share/save sheet' : 'Downloading MP4…');
                  } catch (e) {
                    onToast?.((e as Error).message || 'Download failed');
                  }
                }}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                <span>Download</span>
              </button>
              <button
                type="button"
                className="m-btn-primary"
                data-testid="player-share-btn"
                style={{ flex: 1.3, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7 }}
                onClick={async () => {
                  try {
                    const res = await shareVideoBlob(blob, liveVideo.fileName, liveVideo.activityName);
                    onToast?.(res === 'shared' ? 'Shared video' : 'Share unavailable — downloaded MP4');
                  } catch (e) {
                    if ((e as Error).name !== 'AbortError') {
                      onToast?.((e as Error).message || 'Could not share video');
                    }
                  }
                }}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <circle cx="18" cy="5" r="3" />
                  <circle cx="6" cy="12" r="3" />
                  <circle cx="18" cy="19" r="3" />
                  <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                  <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                </svg>
                <span>Share</span>
              </button>
            </div>
          )}
        </>
      )}
    </BottomSheet>
  );
}
