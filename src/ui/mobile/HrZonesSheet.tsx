import { useEffect, useRef, useState } from 'react';
import { buildDefaultZones, type HrZoneConfig } from '../../core/activity/zones';
import { recordAction } from '../../core/diagnostics/logger';
import { BottomSheet } from './BottomSheet';

interface Props {
  open: boolean;
  config: HrZoneConfig;
  onClose: () => void;
  onSave: (cfg: HrZoneConfig) => void;
  onToast: (msg: string) => void;
}

export function HrZonesSheet({ open, config, onClose, onSave, onToast }: Props) {
  const [draft, setDraft] = useState<HrZoneConfig>(config);
  const [ageText, setAgeText] = useState(String(config.age));
  const [maxHrText, setMaxHrText] = useState(String(config.maxHr));
  const [activeCut, setActiveCut] = useState<number | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setDraft(config);
      setAgeText(String(config.age));
      setMaxHrText(String(config.maxHr));
      setActiveCut(null);
    }
  }, [open, config]);

  const maxHr = draft.maxHr;
  const floorHr = Math.max(60, Math.round(maxHr * 0.45));
  const span = Math.max(20, maxHr - floorHr);
  // 4 boundary bpm values: end of Z1, Z2, Z3, Z4
  const cuts = [
    draft.zones[0].maxBpm,
    draft.zones[1].maxBpm,
    draft.zones[2].maxBpm,
    draft.zones[3].maxBpm,
  ];
  const pct = (bpm: number) => Math.max(0, Math.min(100, ((bpm - floorHr) / span) * 100));

  const updateCut = (idx: number, rawBpm: number) => {
    setDraft(prev => {
      const prevFloor = Math.max(60, Math.round(prev.maxHr * 0.45));
      const c = [
        prev.zones[0].maxBpm,
        prev.zones[1].maxBpm,
        prev.zones[2].maxBpm,
        prev.zones[3].maxBpm,
      ];
      const lo = idx === 0 ? prevFloor + 4 : c[idx - 1] + 4;
      const hi = idx === 3 ? prev.maxHr - 4 : c[idx + 1] - 4;
      const clamped = Math.max(lo, Math.min(hi, rawBpm));
      const nextZones = prev.zones.map((z, i) => {
        if (i === idx) return { ...z, maxBpm: clamped };
        if (i === idx + 1) return { ...z, minBpm: clamped + 1 };
        return z;
      });
      return { ...prev, zones: nextZones };
    });
  };

  const applyByAge = () => {
    const parsed = Math.round(Number(ageText));
    if (!Number.isFinite(parsed) || parsed < 10 || parsed > 100) {
      onToast('Enter a valid age (10–100).');
      return;
    }
    const next = buildDefaultZones(parsed);
    setDraft(next);
    setAgeText(String(next.age));
    setMaxHrText(String(next.maxHr));
  };

  const applyByMaxHr = () => {
    const parsed = Math.round(Number(maxHrText));
    if (!Number.isFinite(parsed) || parsed < 110 || parsed > 240) {
      onToast('Enter a valid Max HR (110–240 bpm).');
      return;
    }
    const age = Math.max(10, Math.min(100, Math.round(Number(ageText)) || draft.age));
    const next = buildDefaultZones(age, parsed);
    setDraft(next);
    setMaxHrText(String(next.maxHr));
  };

  const pts = [floorHr, ...cuts, maxHr];

  return (
    <BottomSheet open={open} onClose={onClose} disableDrag testId="edit-zones-sheet">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <b style={{ fontSize: 16 }}>❤️ Edit Running Zones</b>
      </div>
      <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.4, margin: 0 }}>
        Drag the 4 handles on the zone bar to adjust thresholds, or calculate from your Age / Max HR.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div className="m-hr-input-box">
          <span className="m-stats-label">Runner Age</span>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <input
              type="number"
              inputMode="numeric"
              data-testid="zones-age-input"
              className="m-hr-num-input"
              value={ageText}
              onChange={e => setAgeText(e.target.value)}
            />
            <button type="button" className="m-hr-reset-btn" onClick={applyByAge}>
              Apply Age
            </button>
          </div>
        </div>

        <div className="m-hr-input-box">
          <span className="m-stats-label">Max HR (bpm)</span>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <input
              type="number"
              inputMode="numeric"
              data-testid="zones-maxhr-input"
              className="m-hr-num-input"
              value={maxHrText}
              onChange={e => setMaxHrText(e.target.value)}
            />
            <button type="button" className="m-hr-reset-btn" onClick={applyByMaxHr}>
              Apply Max
            </button>
          </div>
        </div>
      </div>

      {/* Thick Spectrum Bar + 4 Draggable Pill Thumbs */}
      <div className="m-hr-multi-wrap" ref={trackRef}>
        <div className="m-hr-track-thick">
          {pts.slice(0, -1).map((a, i) => {
            const w = pct(pts[i + 1]) - pct(a);
            return (
              <div
                key={draft.zones[i].zone}
                style={{ width: `${w}%`, background: draft.zones[i].color }}
              />
            );
          })}
        </div>
        {cuts.map((c, idx) => (
          <div
            key={idx}
            role="slider"
            tabIndex={0}
            aria-label={`Zone ${idx + 1} to Zone ${idx + 2} boundary`}
            aria-valuemin={floorHr}
            aria-valuemax={maxHr}
            aria-valuenow={c}
            className={`m-hr-thumb-pill ${activeCut === idx ? 'active' : ''}`}
            style={{ left: `${pct(c)}%` }}
            onPointerDown={e => {
              e.preventDefault();
              e.stopPropagation();
              setActiveCut(idx);
              const el = e.currentTarget;
              el.setPointerCapture(e.pointerId);
              const onMove = (ev: PointerEvent) => {
                const rect = trackRef.current?.getBoundingClientRect();
                if (!rect || rect.width <= 0) return;
                const u = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
                const rawBpm = Math.round(floorHr + u * span);
                updateCut(idx, rawBpm);
              };
              const onUp = () => {
                setActiveCut(null);
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onUp);
              };
              window.addEventListener('pointermove', onMove);
              window.addEventListener('pointerup', onUp);
              window.addEventListener('pointercancel', onUp);
            }}
          >
            <span className="m-hr-thumb-tag">{c}</span>
          </div>
        ))}
      </div>

      {/* Live 5-Zone Summary */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {draft.zones.map(z => (
          <div className="m-hr-zone-row" key={z.zone}>
            <span>
              <span
                style={{
                  display: 'inline-block',
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  background: z.color,
                  marginRight: 7,
                }}
              />
              <b>Z{z.zone}</b>{' '}
              <span style={{ color: 'var(--muted)', fontWeight: 500 }}>{z.name}</span>
            </span>
            <b>
              {z.minBpm}–{z.maxBpm} bpm
            </b>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
        <button className="m-btn-outline" style={{ flex: 1 }} onClick={onClose}>
          Cancel
        </button>
        <button
          className="m-btn-primary"
          style={{ flex: 1 }}
          data-testid="save-zones-btn"
          onClick={() => {
            onSave(draft);
            recordAction('settings:save_hr_zones', { age: draft.age, maxHr: draft.maxHr });
            onClose();
            onToast(`Saved HR zones (Max ${draft.maxHr} bpm)`);
          }}
        >
          Save Zones
        </button>
      </div>
    </BottomSheet>
  );
}
