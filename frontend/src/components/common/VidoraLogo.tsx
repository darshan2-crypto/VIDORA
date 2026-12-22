import React, { useId } from 'react';

interface VidoraMarkProps {
  className?: string;
}

/** Transparent geometric V emblem with integrated semiconductor circuit traces and via nodes. */
export const VidoraMark: React.FC<VidoraMarkProps> = ({ className = 'w-7 h-7' }) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `vidora-emblem-grad-${uid}`;
  const traceGradId = `vidora-trace-grad-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`${className} shrink-0 block`}
    >
      <defs>
        <linearGradient id={gradId} x1="8" y1="10" x2="56" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22D3EE" />
          <stop offset="55%" stopColor="#06B6D4" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
        <linearGradient id={traceGradId} x1="12" y1="14" x2="52" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67E8F9" />
          <stop offset="100%" stopColor="#34D399" />
        </linearGradient>
      </defs>

      {/* Outer geometric V semiconductor frame (pure transparent interior) */}
      <path
        d="M8 10H22.5L32 29.5L41.5 10H56L37.5 53H26.5L8 10Z"
        stroke={`url(#${gradId})`}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Left arm circuit traces & via nodes */}
      <path
        d="M16 17.5L25.5 36.5L23.5 39"
        stroke={`url(#${traceGradId})`}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M20.2 13.5L28.5 29.5"
        stroke={`url(#${traceGradId})`}
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle cx="15" cy="15.5" r="2.1" fill="#0B1120" stroke="#22D3EE" strokeWidth="1.6" />
      <circle cx="22.8" cy="40.2" r="1.7" fill="#0B1120" stroke="#22D3EE" strokeWidth="1.5" />
      <circle cx="29.5" cy="31.2" r="1.8" fill="#0B1120" stroke="#22D3EE" strokeWidth="1.5" />

      {/* Right arm overlapping trace spine & via nodes */}
      <path
        d="M32.4 45.6L40.6 29.2"
        stroke={`url(#${traceGradId})`}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M42.4 25.8L47.5 16.8"
        stroke={`url(#${traceGradId})`}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M37.5 35.5H41.5M44 23H47.5"
        stroke={`url(#${gradId})`}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="31.5" cy="47.5" r="2.1" fill="#0B1120" stroke="#34D399" strokeWidth="1.6" />
      <circle cx="41.5" cy="27.5" r="1.8" fill="#0B1120" stroke="#34D399" strokeWidth="1.5" />
      <circle cx="48.5" cy="15" r="2.1" fill="#0B1120" stroke="#10B981" strokeWidth="1.6" />
    </svg>
  );
};

interface VidoraLogoProps {
  markSizeClass?: string;
  wordmarkClassName?: string;
  showWordmark?: boolean;
  subtitle?: string;
  subtitleClassName?: string;
}

export const VidoraLogo: React.FC<VidoraLogoProps> = ({
  markSizeClass = 'w-7 h-7',
  wordmarkClassName = 'text-sm sm:text-base',
  showWordmark = true,
  subtitle,
  subtitleClassName = 'hidden md:inline ml-2 text-xs text-slate-400 font-mono',
}) => {
  return (
    <span className="inline-flex items-center gap-2 shrink-0 select-none">
      <VidoraMark className={markSizeClass} />
      {showWordmark && (
        <span className="inline-flex items-baseline">
          <span
            className={`font-bold tracking-[0.06em] bg-gradient-to-r from-cyan-300 via-cyan-400 to-emerald-400 bg-clip-text text-transparent ${wordmarkClassName}`}
          >
            VIDORA
          </span>
          {subtitle && <span className={subtitleClassName}>{subtitle}</span>}
        </span>
      )}
    </span>
  );
};
