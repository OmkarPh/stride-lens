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

  const n = track?.dist.length ?? 0;
  let lo = Infinity, hi = -Infinity;
  if (track) for (let i = 0; i < n; i++) { lo = Math.min(lo, track.ele[i]); hi = Math.max(hi, track.ele[i]); }
  const totalGain = track?.gain[n - 1] ?? 0;
  const eleDiff = track ? Math.max(hi - lo, totalGain) : 0;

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
            options={[
              { value: 'distance', label: 'Steady' },
              { value: 'time', label: 'Real pace', disabled: track ? !track.hasTime : false },
            ]} />
        </Field>
      </Section>

      <Section title="Camera & map">
        <Field label="Camera">
          <Segmented value={settings.cameraMode} onChange={v => setSettings({ cameraMode: v })}
            options={[{ value: 'cinematic', label: 'Cinematic' }, { value: 'chase', label: 'Chase' }]} />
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
              const on = layout.stats.includes(s);
              const unavailable = (s === 'heartRate' && track && !track.hasHeartRate) || (s === 'clock' && track && !track.hasTime);
              return (
                <button key={s} className={`chip ${on ? 'on' : ''}`} onClick={() => toggleStat(s)}
                  disabled={!on && layout.stats.length >= 6} title={unavailable ? 'Not in this file' : undefined}
                  data-unavailable={unavailable || undefined}>
                  {on && <span className="chip-n">{layout.stats.indexOf(s) + 1}</span>}{STAT_LABELS[s]}
                </button>
              );
            })}
          </div>
        </Field>
        <Toggle label="Elevation profile" checked={layout.profile} onChange={v => setLayout({ profile: v, profileUserOverride: true })} />
        {eleDiff >= 60 && !layout.profile && (
          <div className="meta" style={{ marginTop: -8 }}>⛰️ +{Math.round(eleDiff)} m climb available</div>
        )}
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
    </aside>
  );
}
