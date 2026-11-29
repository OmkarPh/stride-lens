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

export function Segmented<T extends string>({ value, options, onChange, disabled, onDisabledClick }: {
  value: T; options: { value: T; label: ReactNode; disabled?: boolean }[]; onChange: (v: T) => void; disabled?: boolean; onDisabledClick?: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map(o => {
        const isDisabled = Boolean(disabled || o.disabled);
        return (
          <button key={o.value} role="radio" aria-checked={o.value === value}
            aria-disabled={isDisabled || undefined}
            className={`${o.value === value ? 'on' : ''}${isDisabled ? ' disabled' : ''}`.trim()}
            onClick={() => isDisabled ? onDisabledClick?.(o.value) : onChange(o.value)}>{o.label}</button>
        );
      })}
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

export function Toggle({ checked, onChange, label, disabled, onDisabledClick }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; onDisabledClick?: () => void;
}) {
  return (
    <label
      className={`toggle${disabled ? ' disabled' : ''}`}
      aria-disabled={disabled || undefined}
      onClick={disabled ? (e) => { e.preventDefault(); onDisabledClick?.(); } : undefined}
    >
      <span>{label}</span>
      <input
        type="checkbox"
        checked={disabled ? false : checked}
        readOnly={disabled}
        onChange={e => { if (!disabled) onChange(e.target.checked); }}
      />
      <i aria-hidden />
    </label>
  );
}
