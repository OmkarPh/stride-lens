import { useRef, useState } from 'react';
import { useStore, effectiveExaggeration, effectiveDistance, effectivePitch } from '../state/store';
import { ASPECTS, FONTS, STAT_TYPES, type StatType } from '../core/overlays/schema';
import { STAT_LABELS, hms } from '../core/overlays/format';
import { Field, Section, Segmented, Slider, Toggle } from './controls';

const ACCENTS = ['#FF5A1F', '#FC4C02', '#FFC800', '#2ED47A', '#22B8F0', '#8B5CF6', '#FF3D7F', '#FFFFFF'];

export function Sidebar() {
  const track = useStore(s => s.track);
  const info = useStore(s => s.loadInfo);
  const settings = useStore(s => s.settings);
  const layout = useStore(s => s.layout);
  const setSettings = useStore(s => s.setSettings);
  const setLayout = useStore(s => s.setLayout);
  const disabled = !track;
  const noEle = Boolean(track && track.elevationSource === 'none');
  const noHr = Boolean(track && !track.hasHeartRate);
  const noTime = Boolean(track && !track.hasTime);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  };

  const n = track?.dist.length ?? 0;
  let lo = Infinity, hi = -Infinity;
  if (track) for (let i = 0; i < n; i++) {
    const e = track.ele[i];
    if (Number.isFinite(e)) { lo = Math.min(lo, e); hi = Math.max(hi, e); }
  }
  const totalGain = track?.gain[n - 1] ?? 0;
  const eleDiff = track && Number.isFinite(lo) ? Math.max(hi - lo, totalGain) : 0;

  const toggleStat = (s: StatType) => {
    const has = layout.stats.includes(s);
    if (has) setLayout({ stats: layout.stats.filter(x => x !== s) });
    else if (layout.stats.length < 6) setLayout({ stats: [...layout.stats, s] });
  };

  return (
    <aside className="sidebar" aria-disabled={disabled}>
      {track && (
        <Section title="Activity">
          <div className="track-name" title={track.name}>{track.name}</div>
          <div className="kpis">
            <div><b>{(track.dist[n - 1] / 1000).toFixed(1)}</b><span>km</span></div>
            <div><b>{Math.round(track.gain[n - 1])}</b><span>m climb</span></div>
            <div><b>{hms(track.t[n - 1])}</b><span>{track.hasTime ? 'time' : 'planned'}</span></div>
          </div>
          <div className="meta">
            {Math.round(lo)}–{Math.round(hi)} m · elevation from {track.elevationSource === 'gpx' ? 'GPX' : 'terrain data'}
            {track.hasHeartRate && ' · heart rate'}
            {info && <> · {info.points.toLocaleString()} pts in {Math.round(info.ms)} ms</>}
          </div>
          {!track.hasTime && (
            <Field label="Planned pace" value={`${hms(settings.plannedPaceSecPerKm)} /km`}>
              <Slider min={180} max={900} step={15} value={settings.plannedPaceSecPerKm}
                onChange={v => setSettings({ plannedPaceSecPerKm: v })} />
            </Field>
          )}
        </Section>
      )}

      <Section title="Video">
        <Field label="Format">
          <Segmented value={layout.aspect} onChange={v => setLayout({ aspect: v })}
            options={ASPECTS.map(a => ({ value: a, label: a }))} />
        </Field>
        <Field label="Video duration" value={`${settings.durationS} s`}>
          <Slider min={10} max={90} step={1} value={settings.durationS} onChange={v => setSettings({ durationS: v })} />
        </Field>
        <Field label="Timing">
          <Segmented value={settings.mode} onChange={v => setSettings({ mode: v })}
            onDisabledClick={() => showToast('Real pace requires timestamps (this file has none)')}
            options={[
              { value: 'distance', label: 'Steady' },
              { value: 'time', label: 'Real pace', disabled: noTime },
            ]} />
        </Field>
      </Section>

      <Section title="Camera & map">
        <Field label="Camera">
          <Segmented value={settings.cameraMode} onChange={v => setSettings({ cameraMode: v })}
            options={[{ value: 'cinematic', label: 'Cinematic' }, { value: 'chase', label: 'Chase' }]} />
        </Field>
        <Field label="Intro">
          <Segmented value={settings.introStyle} onChange={v => setSettings({ introStyle: v })}
            options={[{ value: 'area', label: 'Area' }, { value: 'globe', label: 'Globe' }]} />
        </Field>
        <Field label="Map">
          <Segmented value={settings.style} onChange={v => setSettings({ style: v })}
            options={[{ value: 'satellite', label: 'Satellite' }, { value: 'vector', label: 'Outdoor' }]} />
        </Field>
        <Field label="Tilt" value={`${effectivePitch(settings)}°`}>
          <Slider min={35} max={75} step={1} value={effectivePitch(settings)}
            onChange={v => setSettings(settings.cameraMode === 'chase' ? { pitchChase: v, pitch: v } : { pitchCinematic: v, pitch: v })} />
        </Field>
        <Field label="Distance" value={`${effectiveDistance(settings).toFixed(2)}×`}>
          <Slider min={0.5} max={2} step={0.05} value={effectiveDistance(settings)}
            onChange={v => setSettings(settings.cameraMode === 'chase' ? { distanceChase: v, distanceScale: v } : { distanceCinematic: v, distanceScale: v })} />
        </Field>
        <Field label="Terrain" value={`${effectiveExaggeration(settings, track).toFixed(1)}×${settings.exaggeration === 'auto' ? ' auto' : ''}`}>
          <div className="row">
            <Slider min={1} max={3} step={0.1} value={effectiveExaggeration(settings, track)}
              onChange={v => setSettings({ exaggeration: v })} />
            <button className="btn ghost sm" disabled={settings.exaggeration === 'auto'}
              onClick={() => setSettings({ exaggeration: 'auto' })}>Auto</button>
          </div>
        </Field>
      </Section>

      <Section title="Overlay">
        <Toggle label="Title" checked={layout.title.show} onChange={v => setLayout({ title: { ...layout.title, show: v } })} />
        {layout.title.show && (
          <input className="text" placeholder={track?.name ?? 'Activity name'} value={layout.title.text}
            maxLength={80} onChange={e => setLayout({ title: { ...layout.title, text: e.target.value } })} />
        )}
        <Field label="Stats" value={`${layout.stats.length}/6`}>
          <div className="chips">
            {STAT_TYPES.map(s => {
              const unavailableReason =
                s === 'heartRate' && noHr ? "Heart rate isn't available in this file"
                : s === 'clock' && noTime ? "Time-of-day isn't available (no timestamps in this file)"
                : (s === 'elevation' || s === 'gain' || s === 'grade') && noEle ? "Elevation data isn't available for this route"
                : null;
              const unavailable = unavailableReason !== null;
              const on = !unavailable && layout.stats.includes(s);
              return (
                <button key={s} className={`chip ${on ? 'on' : ''}`}
                  onClick={() => {
                    if (unavailableReason) showToast(unavailableReason);
                    else toggleStat(s);
                  }}
                  aria-disabled={unavailable || (!on && layout.stats.length >= 6) || undefined}
                  disabled={!unavailable && !on && layout.stats.length >= 6}
                  title={unavailableReason ?? undefined}
                  data-unavailable={unavailable || undefined}>
                  {on && <span className="chip-n">{layout.stats.indexOf(s) + 1}</span>}{STAT_LABELS[s]}
                </button>
              );
            })}
          </div>
        </Field>
        <div className="ele-profile-toggle-wrap">
          <Toggle
            label="Elevation profile"
            checked={!noEle && layout.profile}
            disabled={noEle}
            onDisabledClick={() => showToast("Elevation profile isn't available (no elevation data)")}
            onChange={v => setLayout({ profile: v, profileUserOverride: true })}
          />
          {!noEle && eleDiff >= 60 && !layout.profile && (
            <div className="meta" style={{ marginTop: 4 }}>⛰️ +{Math.round(eleDiff)} m climb available</div>
          )}
        </div>
        <Field label="Units">
          <Segmented value={layout.units} onChange={v => setLayout({ units: v })}
            options={[{ value: 'metric', label: 'Metric' }, { value: 'imperial', label: 'Imperial' }]} />
        </Field>
        <Field label="Accent">
          <div className="swatches">
            {ACCENTS.map(c => (
              <button key={c} className={`swatch ${layout.accent === c ? 'on' : ''}`} style={{ background: c }}
                aria-label={`Accent ${c}`} onClick={() => setLayout({ accent: c })} />
            ))}
          </div>
        </Field>
        <Field label="Font">
          <Segmented value={layout.font} onChange={v => setLayout({ font: v })}
            options={FONTS.map(f => ({ value: f, label: <span style={{ fontFamily: f, fontWeight: 700 }}>{f}</span> }))} />
        </Field>
        <Field label="Card background" value={`${Math.round(layout.cardOpacity * 100)}%`}>
          <Slider min={0} max={0.85} step={0.01} value={layout.cardOpacity} onChange={v => setLayout({ cardOpacity: v })} />
        </Field>
      </Section>
      {toast && <div key={toast} className="sidebar-toast" role="status" aria-live="polite">{toast}</div>}
    </aside>
  );
}
