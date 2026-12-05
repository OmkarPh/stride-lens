import { useEffect, useState, type ReactNode } from 'react';

export interface ExportAnimationItem {
  id: string;
  label: string;
  render: () => ReactNode;
}

/**
 * Extensible registry of export progress animations.
 * Append new entries here to add them to the export cycle automatically.
 */
export const EXPORT_ANIMATIONS: ExportAnimationItem[] = [
  {
    id: 'articulated-stickman',
    label: '2-Bone Articulated Stickman',
    render: () => (
      <svg viewBox="0 0 220 76" width="210" height="72" aria-hidden>
        <line x1="28" y1="66" x2="192" y2="66" stroke="rgba(255,255,255,0.16)" strokeWidth="2" strokeLinecap="round" />
        <g style={{ animation: 'slArtBody 0.6s infinite ease-in-out' }}>
          {/* Left Arm (back) */}
          <g style={{ transformOrigin: '0px 0px', animation: 'slArtLUArm 0.6s infinite ease-in-out' }}>
            <line x1="0" y1="0" x2="0" y2="12" stroke="rgba(255,255,255,0.55)" strokeWidth="2.5" strokeLinecap="round" />
            <g transform="translate(0,12)">
              <g style={{ transformOrigin: '0px 0px', animation: 'slArtLLArm 0.6s infinite ease-in-out' }}>
                <line x1="0" y1="0" x2="0" y2="11" stroke="rgba(255,255,255,0.55)" strokeWidth="2.5" strokeLinecap="round" />
              </g>
            </g>
          </g>
          {/* Left Leg (back) */}
          <g transform="translate(0,18)">
            <g style={{ transformOrigin: '0px 0px', animation: 'slArtLULeg 0.6s infinite ease-in-out' }}>
              <line x1="0" y1="0" x2="0" y2="13" stroke="#2ed47a" strokeWidth="2.8" strokeLinecap="round" />
              <g transform="translate(0,13)">
                <g style={{ transformOrigin: '0px 0px', animation: 'slArtLLLeg 0.6s infinite ease-in-out' }}>
                  <line x1="0" y1="0" x2="0" y2="12" stroke="#2ed47a" strokeWidth="2.6" strokeLinecap="round" />
                </g>
              </g>
            </g>
          </g>
          {/* Torso & Head */}
          <line x1="0" y1="0" x2="0" y2="18" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
          <circle cx="0" cy="-6" r="4.8" fill="#ff5a1f" />
          {/* Right Leg (front) */}
          <g transform="translate(0,18)">
            <g style={{ transformOrigin: '0px 0px', animation: 'slArtRULeg 0.6s infinite ease-in-out' }}>
              <line x1="0" y1="0" x2="0" y2="13" stroke="#2ed47a" strokeWidth="2.8" strokeLinecap="round" />
              <g transform="translate(0,13)">
                <g style={{ transformOrigin: '0px 0px', animation: 'slArtRLLeg 0.6s infinite ease-in-out' }}>
                  <line x1="0" y1="0" x2="0" y2="12" stroke="#2ed47a" strokeWidth="2.6" strokeLinecap="round" />
                </g>
              </g>
            </g>
          </g>
          {/* Right Arm (front) */}
          <g style={{ transformOrigin: '0px 0px', animation: 'slArtRUArm 0.6s infinite ease-in-out' }}>
            <line x1="0" y1="0" x2="0" y2="12" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
            <g transform="translate(0,12)">
              <g style={{ transformOrigin: '0px 0px', animation: 'slArtRLArm 0.6s infinite ease-in-out' }}>
                <line x1="0" y1="0" x2="0" y2="11" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
              </g>
            </g>
          </g>
        </g>
      </svg>
    ),
  },
  {
    id: 'retro-block-runner',
    label: 'Retro 8-Bit Block Runner',
    render: () => (
      <svg viewBox="0 0 220 76" width="210" height="72" aria-hidden>
        <line x1="30" y1="62" x2="190" y2="62" stroke="#2ed47a" strokeWidth="2" />
        <rect x="110" y="50" width="8" height="12" fill="#f59e0b" style={{ animation: 'slHurdleScroll 1.5s linear infinite' }} />
        <g style={{ animation: 'slBlockHop 1.5s ease-in-out infinite' }}>
          <rect x="86" y="34" width="12" height="12" fill="#ff5a1f" />
          <rect x="88" y="46" width="8" height="10" fill="#fff" />
          <rect x="86" y="56" width="4" height="6" fill="#2ed47a" />
          <rect x="92" y="56" width="4" height="6" fill="#2ed47a" />
        </g>
      </svg>
    ),
  },
  {
    id: 'speedometer-pace-rev',
    label: 'Speedometer Pace Rev',
    render: () => (
      <svg viewBox="0 0 220 76" width="210" height="72" aria-hidden>
        <path d="M74,56 A36,36 0 0,1 146,56" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="5" strokeLinecap="round" />
        <path d="M74,56 A36,36 0 0,1 132,26" fill="none" stroke="#2ed47a" strokeWidth="5" strokeLinecap="round" />
        <line x1="110" y1="56" x2="110" y2="26" stroke="#ff5a1f" strokeWidth="3" strokeLinecap="round" style={{ transformOrigin: '110px 56px', animation: 'slRevNeedle 2s ease-in-out infinite' }} />
        <circle cx="110" cy="56" r="4.5" fill="#fff" />
      </svg>
    ),
  },
  {
    id: '180-spm-metronome',
    label: '180 SPM Metronome',
    render: () => (
      <svg viewBox="0 0 220 76" width="210" height="72" aria-hidden>
        <polygon points="94,60 104,16 116,16 126,60" fill="#1c222e" stroke="rgba(255,255,255,0.3)" strokeWidth="2" />
        <line x1="110" y1="54" x2="110" y2="20" stroke="#ff5a1f" strokeWidth="3" strokeLinecap="round" style={{ transformOrigin: '110px 54px', animation: 'slTickArm 0.66s ease-in-out infinite' }} />
        <circle cx="110" cy="30" r="3.5" fill="#2ed47a" style={{ transformOrigin: '110px 54px', animation: 'slTickArm 0.66s ease-in-out infinite' }} />
      </svg>
    ),
  },
  {
    id: 'interval-track-splits',
    label: 'Interval Track Splits',
    render: () => (
      <svg viewBox="0 0 220 76" width="210" height="72" aria-hidden>
        <rect x="46" y="16" width="128" height="44" rx="22" fill="none" stroke="rgba(255,90,31,0.35)" strokeWidth="6" />
        <rect x="46" y="16" width="128" height="44" rx="22" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" strokeDasharray="4 4" />
        <line x1="110" y1="10" x2="110" y2="24" stroke="#2ed47a" strokeWidth="2.5" />
        <circle
          r="5"
          fill="#ff5a1f"
          stroke="#fff"
          strokeWidth="1.5"
          style={{
            offsetPath: "path('M 110,16 L 152,16 A 22,22 0 0,1 152,60 L 68,60 A 22,22 0 0,1 68,16 Z')",
            animation: 'slTrackOrbit 2.4s linear infinite',
          }}
        />
      </svg>
    ),
  },
  {
    id: 'vo2-max-lung-pulse',
    label: 'VO2 Max Lung Pulse',
    render: () => (
      <svg viewBox="0 0 220 76" width="210" height="72" aria-hidden>
        <line x1="110" y1="16" x2="110" y2="32" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
        <g style={{ transformOrigin: '110px 42px', animation: 'slLungBreathe 1.6s ease-in-out infinite' }}>
          <path d="M106,30 C92,28 84,42 86,56 C96,58 106,52 106,40 Z" fill="rgba(59,130,246,0.35)" stroke="#3b82f6" strokeWidth="2" />
          <path d="M114,30 C128,28 136,42 134,56 C124,58 114,52 114,40 Z" fill="rgba(46,212,122,0.35)" stroke="#2ed47a" strokeWidth="2" />
        </g>
        <circle cx="110" cy="24" r="3" fill="#ff5a1f" style={{ animation: 'slSparkUp 1.4s ease-out infinite' }} />
      </svg>
    ),
  },
];

const KEYFRAMES_CSS = `
@keyframes slHurdleScroll {
  0% { transform: translateX(85px); opacity: 0; }
  15% { opacity: 1; }
  85% { opacity: 1; }
  100% { transform: translateX(-95px); opacity: 0; }
}
@keyframes slBlockHop {
  0%, 100% { transform: translateY(0); }
  40%, 60% { transform: translateY(-16px); }
}
@keyframes slArtBody {
  0%, 100% { transform: translate(110px, 24px) rotate(14deg); }
  50% { transform: translate(110px, 28px) rotate(14deg); }
}
@keyframes slArtRUArm {
  0%, 100% { transform: rotate(-42deg); }
  50% { transform: rotate(48deg); }
}
@keyframes slArtRLArm {
  0%, 100% { transform: rotate(-65deg); }
  50% { transform: rotate(-22deg); }
}
@keyframes slArtLUArm {
  0%, 100% { transform: rotate(48deg); }
  50% { transform: rotate(-42deg); }
}
@keyframes slArtLLArm {
  0%, 100% { transform: rotate(-22deg); }
  50% { transform: rotate(-65deg); }
}
@keyframes slArtRULeg {
  0%, 100% { transform: rotate(52deg); }
  50% { transform: rotate(-48deg); }
}
@keyframes slArtRLLeg {
  0%, 100% { transform: rotate(10deg); }
  25% { transform: rotate(72deg); }
  50% { transform: rotate(0deg); }
  75% { transform: rotate(38deg); }
}
@keyframes slArtLULeg {
  0%, 100% { transform: rotate(-48deg); }
  50% { transform: rotate(52deg); }
}
@keyframes slArtLLLeg {
  0%, 100% { transform: rotate(0deg); }
  25% { transform: rotate(38deg); }
  50% { transform: rotate(10deg); }
  75% { transform: rotate(72deg); }
}
@keyframes slRevNeedle {
  0%, 100% { transform: rotate(-75deg); }
  55% { transform: rotate(65deg); }
}
@keyframes slTickArm {
  0%, 100% { transform: rotate(-28deg); }
  50% { transform: rotate(28deg); }
}
@keyframes slTrackOrbit {
  0% { offset-distance: 0%; }
  100% { offset-distance: 100%; }
}
@keyframes slLungBreathe {
  0%, 100% { transform: scale(0.88); }
  50% { transform: scale(1.08); }
}
@keyframes slSparkUp {
  0% { transform: translateY(8px) scale(1); opacity: 1; }
  100% { transform: translateY(-28px) scale(0.3); opacity: 0; }
}
`;

export function ExportProgressAnimation({ intervalMs = 3500 }: { intervalMs?: number }) {
  const [idx, setIdx] = useState(() => Math.floor(Math.random() * EXPORT_ANIMATIONS.length));

  useEffect(() => {
    if (EXPORT_ANIMATIONS.length <= 1) return;
    const timer = setInterval(() => {
      setIdx((prev) => {
        const offset = 1 + Math.floor(Math.random() * (EXPORT_ANIMATIONS.length - 1));
        return (prev + offset) % EXPORT_ANIMATIONS.length;
      });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  const current = EXPORT_ANIMATIONS[idx % EXPORT_ANIMATIONS.length];

  return (
    <div
      data-testid="export-progress-animation"
      data-anim-id={current.id}
      style={{
        height: 86,
        borderRadius: 12,
        background: 'radial-gradient(circle at 50% 45%, rgba(255,90,31,0.10), rgba(11,13,17,0.88))',
        border: '1px solid rgba(255,255,255,0.08)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 10,
        overflow: 'hidden',
      }}
    >
      <style>{KEYFRAMES_CSS}</style>
      {current.render()}
    </div>
  );
}
