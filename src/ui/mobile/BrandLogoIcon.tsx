import { useEffect, useState } from 'react';

export function BrandLogoIcon({ intervalMs = 10000 }: { intervalMs?: number }) {
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    let resetTimer: ReturnType<typeof setTimeout> | null = null;
    const play = () => {
      setAnimating(true);
      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => setAnimating(false), 950);
    };
    const interval = setInterval(play, intervalMs);
    return () => {
      clearInterval(interval);
      if (resetTimer) clearTimeout(resetTimer);
    };
  }, [intervalMs]);

  return (
    <div className={`m-brand-icon${animating ? ' animate' : ''}`}>
      <svg viewBox="0 0 1024 1024" width="32" height="32" aria-hidden>
        <circle className="m-brand-dot" cx="694" cy="512" r="130" fill="#FF5A1F" />
        <g fill="none" stroke="#FF5A1F" strokeWidth="60" strokeLinecap="round">
          <path className="m-brand-line l1" d="M229 512H424" />
          <path className="m-brand-line l2" d="M304 363H471" />
          <path className="m-brand-line l3" d="M304 661H471" />
        </g>
      </svg>
    </div>
  );
}
