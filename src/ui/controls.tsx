import type { ReactNode } from 'react';

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="section">
      <header><h3>{title}</h3>{aside}</header>
      {children}
    </section>
  );
}

export function Field({ label, value, children }: { label: string; value?: ReactNode; children: ReactNode }) {
  return (
    <div className="field">
      <div className="field-head"><span>{label}</span>{value != null && <span className="field-value">{value}</span>}</div>
      {children}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, disabled }: {
  value: T; options: { value: T; label: ReactNode; disabled?: boolean }[]; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map(o => (
        <button key={o.value} role="radio" aria-checked={o.value === value}
          className={o.value === value ? 'on' : ''} disabled={disabled || o.disabled}
          onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Slider({ value, min, max, step, onChange }: {
  value: number; min: number; max: number; step: number; onChange: (v: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <input type="range" className="slider" min={min} max={max} step={step} value={value}
      style={{ '--pct': `${pct}%` } as React.CSSProperties}
      onChange={e => onChange(Number(e.target.value))} />
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      <i aria-hidden />
    </label>
  );
}
