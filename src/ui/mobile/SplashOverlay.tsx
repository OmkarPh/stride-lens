import { useEffect, useState } from 'react';

export function SplashOverlay() {
  const [fading, setFading] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const t1 = setTimeout(() => setFading(true), 850);
    const t2 = setTimeout(() => setDone(true), 1150);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  if (done) return null;

  return (
    <div className={`m-splash ${fading ? 'fading' : ''}`} aria-hidden>
      <div className="m-splash-card">
        <div className="m-splash-icon">
          <svg viewBox="0 0 1024 1024" width="68" height="68">
            <rect width="1024" height="1024" fill="#FFFFFF" />
            <circle className="m-splash-dot" cx="694" cy="512" r="130" fill="#FF5A1F" />
            <g fill="none" stroke="#FF5A1F" strokeWidth="60" strokeLinecap="round">
              <path className="m-splash-line l1" d="M229 512H424" />
              <path className="m-splash-line l2" d="M304 363H471" />
              <path className="m-splash-line l3" d="M304 661H471" />
            </g>
          </svg>
        </div>
        <div className="m-splash-title">Stride Lens</div>
      </div>
    </div>
  );
}
