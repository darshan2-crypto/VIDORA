import React, { useState } from 'react';

interface Tilt3DCardProps {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
}

export const Tilt3DCard: React.FC<Tilt3DCardProps> = ({
  children,
  className = '',
  maxTilt = 6,
}) => {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, hovered: false });

  const reduceMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return (
    <div
      className={`relative transition-transform duration-200 ease-out will-change-transform ${className}`}
      style={{
        transform: reduceMotion
          ? undefined
          : `perspective(1000px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(${tilt.hovered ? 8 : 0}px)`,
        transformStyle: 'preserve-3d',
      }}
      onMouseMove={(e) => {
        if (reduceMotion) return;
        const rect = e.currentTarget.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = (e.clientX - rect.left) / rect.width;
        const py = (e.clientY - rect.top) / rect.height;
        setTilt({
          rx: (0.5 - py) * maxTilt * 2,
          ry: (px - 0.5) * maxTilt * 2,
          gx: px * 100,
          gy: py * 100,
          hovered: true,
        });
      }}
      onMouseLeave={() => {
        setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, hovered: false });
      }}
    >
      {tilt.hovered && !reduceMotion && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-lg transition-opacity duration-200"
          style={{
            background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(34, 211, 238, 0.14), transparent 55%)`,
          }}
        />
      )}
      {children}
    </div>
  );
};
