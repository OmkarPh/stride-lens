import { useEffect, useRef, useState } from 'react';
import type { StoredActivity } from '../../core/activity/types';
import type { RawArrays } from '../../core/track/pipeline';
import {
  RUN_CARD_TEMPLATES,
  canvasToPngBlob,
  renderRunCardToCanvas,
  saveRunCardBlob,
  shareRunCardBlob,
  type RunCardAspect,
  type RunCardBackground,
  type RunCardInk,
  type RunCardTemplate,
} from '../../core/export/runCard';
import { BottomSheet } from './BottomSheet';

interface Props {
  open: boolean;
  activity: StoredActivity;
  streams: RawArrays | null;
  units: 'metric' | 'imperial';
  prLabel?: string | null;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const BACKGROUNDS: Array<{ id: RunCardBackground; label: string }> = [
  { id: 'transparent', label: 'Transparent' },
  { id: 'dark', label: 'Dark Slate' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'photo', label: 'Photo' },
];

export function RunCardSheet({ open, activity, streams, units, prLabel, onClose, onToast }: Props) {
  const [template, setTemplate] = useState<RunCardTemplate>('sticker');
  const [background, setBackground] = useState<RunCardBackground>('transparent');
  const [aspect, setAspect] = useState<RunCardAspect>('9:16');
  const [ink, setInk] = useState<RunCardInk>('white');
  const [photoImg, setPhotoImg] = useState<HTMLImageElement | null>(null);
  const [busy, setBusy] = useState<'share' | 'save' | null>(null);
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const attachCanvas = (node: HTMLCanvasElement | null) => {
    canvasRef.current = node;
    if (node !== canvasEl) setCanvasEl(node);
  };

  useEffect(() => {
    if (!open || !canvasEl) return;
    renderRunCardToCanvas(canvasEl, {
      activity,
      streams,
      template,
      background,
      aspect,
      ink,
      units,
      prLabel,
      photoImage: photoImg,
    });
  }, [open, canvasEl, activity, streams, template, background, aspect, ink, units, prLabel, photoImg]);

  const fileName = `${(activity.name || 'run')
    .replace(/[^\w\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase() || 'run'}-${template}.png`;

  const handleShare = async () => {
    if (!canvasRef.current || busy) return;
    setBusy('share');
    try {
      const blob = await canvasToPngBlob(canvasRef.current);
      const res = await shareRunCardBlob(blob, fileName, activity.name || 'Stride Lens Run');
      if (res === 'downloaded') onToast('PNG downloaded (sharing unavailable here)');
    } catch (err) {
      onToast((err as Error).message || 'Could not share run card');
    } finally {
      setBusy(null);
    }
  };

  const handleSave = async () => {
    if (!canvasRef.current || busy) return;
    setBusy('save');
    try {
      const blob = await canvasToPngBlob(canvasRef.current);
      const savedPath = await saveRunCardBlob(blob, fileName);
      onToast(`Saved ${savedPath}`);
    } catch (err) {
      onToast((err as Error).message || 'Could not save run card');
    } finally {
      setBusy(null);
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} disableDrag testId="run-card-sheet">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <b style={{ fontSize: 16 }}>Share Run Card</b>
        <button type="button" className="m-icon-btn" onClick={onClose} aria-label="Close">✕</button>
      </div>

      <div className="m-runcard-layout">
        <div className={`m-runcard-preview ${aspect === '1:1' ? 'square' : ''}`}>
          <canvas ref={attachCanvas} />
        </div>

        <div className="m-runcard-scroll-opts">
          <div className="m-runcard-lbl">Template</div>
          <div className="m-runcard-tpl-strip">
            {RUN_CARD_TEMPLATES.map(t => (
              <button
                key={t.id}
                type="button"
                className={`m-runcard-tpl-chip ${template === t.id ? 'active' : ''}`}
                onClick={() => setTemplate(t.id)}
              >
                <b>{t.name}</b>
                <span>{t.desc}</span>
              </button>
            ))}
          </div>

          <div className="m-runcard-lbl">Background</div>
          <div className="m-runcard-pills">
            {BACKGROUNDS.map(bg => (
              <button
                key={bg.id}
                type="button"
                className={`m-runcard-pill ${background === bg.id ? 'active' : ''}`}
                onClick={() => setBackground(bg.id)}
              >
                {bg.label}
              </button>
            ))}
            <label className="m-runcard-pill" style={{ cursor: 'pointer' }}>
              📷 Pick Photo
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const img = new Image();
                  const url = URL.createObjectURL(f);
                  img.onload = () => {
                    setPhotoImg(img);
                    setBackground('photo');
                    URL.revokeObjectURL(url);
                  };
                  img.src = url;
                }}
              />
            </label>
          </div>

          <div className="m-runcard-lbl">Format &amp; Ink</div>
          <div className="m-runcard-pills">
            <button
              type="button"
              className={`m-runcard-pill ${aspect === '9:16' ? 'active' : ''}`}
              onClick={() => setAspect('9:16')}
            >
              9:16 Story
            </button>
            <button
              type="button"
              className={`m-runcard-pill ${aspect === '1:1' ? 'active' : ''}`}
              onClick={() => setAspect('1:1')}
            >
              1:1 Square
            </button>
            <button
              type="button"
              className={`m-runcard-pill ${ink === 'white' ? 'active' : ''}`}
              onClick={() => setInk('white')}
            >
              White Text
            </button>
            <button
              type="button"
              className={`m-runcard-pill ${ink === 'black' ? 'active' : ''}`}
              onClick={() => setInk('black')}
            >
              Black Text
            </button>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        <button
          type="button"
          className="m-btn-primary"
          style={{ flex: 1, width: 'auto', minWidth: 0 }}
          disabled={busy !== null}
          data-testid="run-card-share-btn"
          onClick={() => void handleShare()}
        >
          {busy === 'share' ? 'Preparing…' : 'Share PNG'}
        </button>
        <button
          type="button"
          className="m-btn-outline"
          style={{ width: 'auto', flexShrink: 0, padding: '0 16px', height: 44 }}
          disabled={busy !== null}
          data-testid="run-card-save-btn"
          onClick={() => void handleSave()}
        >
          {busy === 'save' ? 'Saving…' : '⬇ Save'}
        </button>
      </div>
    </BottomSheet>
  );
}
