import React, { useEffect, useRef } from 'react';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface SiliconChiplet {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  phase: number;
  accent: 'cyan' | 'emerald' | 'amber';
}

const CUBE_EDGES: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

const FACES: Array<{ v: [number, number, number, number]; shade: number }> = [
  { v: [0, 1, 5, 4], shade: 1.0 },
  { v: [4, 5, 6, 7], shade: 0.85 },
  { v: [0, 1, 2, 3], shade: 0.6 },
  { v: [1, 2, 6, 5], shade: 0.78 },
  { v: [0, 3, 7, 4], shade: 0.7 },
  { v: [3, 2, 6, 7], shade: 0.48 },
];

const CHIPLETS: SiliconChiplet[] = [
  // Primary centerpiece 3D SoC processor die + stacked layers
  { x: 245, y: 12, z: -20, w: 230, h: 20, d: 230, phase: 0.2, accent: 'cyan' },
  { x: 245, y: -12, z: -20, w: 175, h: 12, d: 175, phase: 0.2, accent: 'emerald' },
  { x: 205, y: -34, z: -60, w: 66, h: 18, d: 66, phase: 0.8, accent: 'cyan' },
  { x: 288, y: -32, z: -60, w: 66, h: 16, d: 66, phase: 1.5, accent: 'emerald' },
  { x: 205, y: -32, z: 22, w: 66, h: 15, d: 66, phase: 2.3, accent: 'amber' },
  { x: 288, y: -36, z: 22, w: 66, h: 22, d: 66, phase: 3.1, accent: 'cyan' },
  // Orbiting peripheral silicon dies across the background
  { x: -340, y: -110, z: 120, w: 72, h: 24, d: 72, phase: 1.1, accent: 'cyan' },
  { x: -240, y: 155, z: 220, w: 60, h: 20, d: 60, phase: 2.7, accent: 'emerald' },
  { x: 420, y: -170, z: 240, w: 58, h: 18, d: 58, phase: 4.0, accent: 'amber' },
  { x: -420, y: 60, z: -160, w: 64, h: 22, d: 64, phase: 5.1, accent: 'emerald' },
];

function accentRgba(kind: SiliconChiplet['accent'], alpha: number): string {
  if (kind === 'emerald') return `rgba(52, 211, 153, ${alpha})`;
  if (kind === 'amber') return `rgba(251, 191, 36, ${alpha})`;
  return `rgba(34, 211, 238, ${alpha})`;
}

function projectPoint(
  p: Vec3,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  fov = 760,
): { sx: number; sy: number; z: number; scale: number } | null {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const x1 = p.x * cosY - p.z * sinY;
  const z1 = p.x * sinY + p.z * cosY;

  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const y2 = p.y * cosP - z1 * sinP;
  const z2 = p.y * sinP + z1 * cosP + 680;

  if (z2 <= 50) return null;
  const scale = fov / z2;
  return {
    sx: cx + x1 * scale,
    sy: cy + y2 * scale,
    z: z2,
    scale,
  };
}

export const SemiconductorSilicon3DBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;
    const pointer = { targetX: 0, targetY: 0, x: 0, y: 0 };
    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth || 1280;
      height = window.innerHeight || 800;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const onMouseMove = (ev: MouseEvent) => {
      if (width <= 0 || height <= 0) return;
      pointer.targetX = (ev.clientX / width - 0.5) * 0.34;
      pointer.targetY = (ev.clientY / height - 0.5) * 0.22;
    };

    const drawBox = (c: SiliconChiplet, yaw: number, pitch: number, cx: number, cy: number, fov: number, t: number) => {
      const floatY = c.y + Math.sin(t * 1.1 + c.phase) * 5;
      const hw = c.w / 2;
      const hh = c.h / 2;
      const hd = c.d / 2;
      const rawVerts: Vec3[] = [
        { x: c.x - hw, y: floatY - hh, z: c.z - hd },
        { x: c.x + hw, y: floatY - hh, z: c.z - hd },
        { x: c.x + hw, y: floatY + hh, z: c.z - hd },
        { x: c.x - hw, y: floatY + hh, z: c.z - hd },
        { x: c.x - hw, y: floatY - hh, z: c.z + hd },
        { x: c.x + hw, y: floatY - hh, z: c.z + hd },
        { x: c.x + hw, y: floatY + hh, z: c.z + hd },
        { x: c.x - hw, y: floatY + hh, z: c.z + hd },
      ];
      const proj = rawVerts.map((v) => projectPoint(v, yaw, pitch, cx, cy, fov));
      if (proj.some((p) => !p)) return;

      const sortedFaces = FACES.map((f) => ({
        ...f,
        avgZ: f.v.reduce((s, idx) => s + proj[idx]!.z, 0) / 4,
      })).sort((a, b) => b.avgZ - a.avgZ);

      for (const face of sortedFaces) {
        ctx!.fillStyle = accentRgba(c.accent, 0.085 * face.shade);
        ctx!.beginPath();
        face.v.forEach((vi, idx) => {
          const pt = proj[vi]!;
          if (idx === 0) ctx!.moveTo(pt.sx, pt.sy);
          else ctx!.lineTo(pt.sx, pt.sy);
        });
        ctx!.closePath();
        ctx!.fill();
      }

      ctx!.strokeStyle = accentRgba(c.accent, 0.42);
      ctx!.lineWidth = 1.25;
      ctx!.beginPath();
      for (const [a, b] of CUBE_EDGES) {
        ctx!.moveTo(proj[a]!.sx, proj[a]!.sy);
        ctx!.lineTo(proj[b]!.sx, proj[b]!.sy);
      }
      ctx!.stroke();
    };

    const draw = (timeMs: number) => {
      if (!ctx || width <= 0 || height <= 0) return;
      const t = reduceMotion ? 0 : timeMs * 0.001;

      pointer.x += (pointer.targetX - pointer.x) * 0.06;
      pointer.y += (pointer.targetY - pointer.y) * 0.06;

      const yaw = 0.42 + Math.sin(t * 0.22) * 0.16 + pointer.x;
      const pitch = 0.46 + Math.cos(t * 0.17) * 0.05 + pointer.y;
      const cx = width * 0.52;
      const cy = height * 0.52;
      const fov = Math.max(640, Math.min(width, height) * 1.1);

      ctx.clearRect(0, 0, width, height);

      // Ambient semiconductor lithography glows
      const glowCyan = ctx.createRadialGradient(width * 0.72, height * 0.42, 20, width * 0.72, height * 0.42, width * 0.55);
      glowCyan.addColorStop(0, 'rgba(6, 182, 212, 0.17)');
      glowCyan.addColorStop(1, 'rgba(6, 182, 212, 0)');
      ctx.fillStyle = glowCyan;
      ctx.fillRect(0, 0, width, height);

      const glowEmerald = ctx.createRadialGradient(width * 0.2, height * 0.75, 20, width * 0.2, height * 0.75, width * 0.5);
      glowEmerald.addColorStop(0, 'rgba(16, 185, 129, 0.12)');
      glowEmerald.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.fillStyle = glowEmerald;
      ctx.fillRect(0, 0, width, height);

      // Full-page 3D Circular Silicon Wafer Disc & Concentric Reticle Rings (y = +85 plane)
      const waferCenterX = 245;
      const waferY = 85;
      const waferCenterZ = -20;
      const waferRadii = [430, 320, 210];
      waferRadii.forEach((rad, rIdx) => {
        ctx!.strokeStyle = rIdx === 0 ? 'rgba(34, 211, 238, 0.28)' : 'rgba(56, 189, 248, 0.12)';
        ctx!.lineWidth = rIdx === 0 ? 1.5 : 1;
        ctx!.beginPath();
        let started = false;
        for (let deg = 0; deg <= 360; deg += 8) {
          const a = (deg * Math.PI) / 180 + t * (rIdx === 0 ? 0.04 : -0.05);
          const pt = projectPoint(
            {
              x: waferCenterX + Math.cos(a) * rad,
              y: waferY,
              z: waferCenterZ + Math.sin(a) * rad,
            },
            yaw,
            pitch,
            cx,
            cy,
            fov,
          );
          if (!pt) continue;
          if (!started) {
            ctx!.moveTo(pt.sx, pt.sy);
            started = true;
          } else {
            ctx!.lineTo(pt.sx, pt.sy);
          }
        }
        ctx!.closePath();
        ctx!.stroke();
      });

      // Photolithography wafer reticle grid across the full viewport floor
      const gridStep = 105;
      const gridLim = 6;
      const floorY = 170;
      ctx.lineWidth = 0.9;
      for (let i = -gridLim; i <= gridLim; i++) {
        const a1 = projectPoint({ x: i * gridStep, y: floorY, z: -gridLim * gridStep }, yaw, pitch, cx, cy, fov);
        const a2 = projectPoint({ x: i * gridStep, y: floorY, z: gridLim * gridStep }, yaw, pitch, cx, cy, fov);
        if (a1 && a2) {
          ctx.strokeStyle = i === 0 ? 'rgba(34, 211, 238, 0.2)' : 'rgba(148, 163, 184, 0.08)';
          ctx.beginPath();
          ctx.moveTo(a1.sx, a1.sy);
          ctx.lineTo(a2.sx, a2.sy);
          ctx.stroke();
        }
        const b1 = projectPoint({ x: -gridLim * gridStep, y: floorY, z: i * gridStep }, yaw, pitch, cx, cy, fov);
        const b2 = projectPoint({ x: gridLim * gridStep, y: floorY, z: i * gridStep }, yaw, pitch, cx, cy, fov);
        if (b1 && b2) {
          ctx.strokeStyle = i === 0 ? 'rgba(52, 211, 153, 0.16)' : 'rgba(148, 163, 184, 0.08)';
          ctx.beginPath();
          ctx.moveTo(b1.sx, b1.sy);
          ctx.lineTo(b2.sx, b2.sy);
          ctx.stroke();
        }
      }

      // Gold IC bond leads extending around the main silicon SoC package
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let p = -4; p <= 4; p++) {
        const off = p * 24;
        const leadPairs: Array<[Vec3, Vec3]> = [
          [{ x: 245 + off, y: 16, z: -20 + 115 }, { x: 245 + off, y: 18, z: -20 + 148 }],
          [{ x: 245 + off, y: 16, z: -20 - 115 }, { x: 245 + off, y: 18, z: -20 - 148 }],
          [{ x: 245 + 115, y: 16, z: -20 + off }, { x: 245 + 148, y: 18, z: -20 + off }],
          [{ x: 245 - 115, y: 16, z: -20 + off }, { x: 245 - 148, y: 18, z: -20 + off }],
        ];
        for (const [s, e] of leadPairs) {
          const ps = projectPoint(s, yaw, pitch, cx, cy, fov);
          const pe = projectPoint(e, yaw, pitch, cx, cy, fov);
          if (!ps || !pe) continue;
          ctx.moveTo(ps.sx, ps.sy);
          ctx.lineTo(pe.sx, pe.sy);
        }
      }
      ctx.stroke();

      // Painter depth-sort and draw all 3D semiconductor chiplets
      const sorted = CHIPLETS.map((c) => ({
        c,
        depth: projectPoint({ x: c.x, y: c.y, z: c.z }, yaw, pitch, cx, cy, fov)?.z ?? 9999,
      })).sort((a, b) => b.depth - a.depth);
      for (const item of sorted) {
        drawBox(item.c, yaw, pitch, cx, cy, fov, t);
      }

      // High-speed signal packets traveling along 3D silicon bus traces
      const traces: Array<[Vec3, Vec3, string]> = [
        [{ x: -340, y: -110, z: 120 }, { x: 205, y: -34, z: -60 }, 'rgba(34, 211, 238, 0.85)'],
        [{ x: -240, y: 155, z: 220 }, { x: 205, y: -32, z: 22 }, 'rgba(52, 211, 153, 0.85)'],
        [{ x: 205, y: -34, z: -60 }, { x: 288, y: -36, z: 22 }, 'rgba(251, 191, 36, 0.85)'],
        [{ x: 288, y: -32, z: -60 }, { x: 420, y: -170, z: 240 }, 'rgba(34, 211, 238, 0.85)'],
      ];

      traces.forEach(([from, to, col], idx) => {
        const pf = projectPoint(from, yaw, pitch, cx, cy, fov);
        const pt = projectPoint(to, yaw, pitch, cx, cy, fov);
        if (!pf || !pt) return;
        ctx!.strokeStyle = 'rgba(56, 189, 248, 0.22)';
        ctx!.lineWidth = 1.1;
        ctx!.beginPath();
        ctx!.moveTo(pf.sx, pf.sy);
        ctx!.lineTo(pt.sx, pt.sy);
        ctx!.stroke();

        const prog = (t * 0.52 + idx * 0.25) % 1;
        const packet = projectPoint(
          {
            x: from.x + (to.x - from.x) * prog,
            y: from.y + (to.y - from.y) * prog - Math.sin(prog * Math.PI) * 28,
            z: from.z + (to.z - from.z) * prog,
          },
          yaw,
          pitch,
          cx,
          cy,
          fov,
        );
        if (packet) {
          ctx!.fillStyle = col;
          ctx!.beginPath();
          ctx!.arc(packet.sx, packet.sy, Math.max(2, 3.6 * packet.scale), 0, Math.PI * 2);
          ctx!.fill();
        }
      });

      if (!reduceMotion) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    if (reduceMotion) {
      draw(0);
    } else {
      rafId = window.requestAnimationFrame(draw);
    }

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      data-testid="landing-3d-silicon-background"
      aria-hidden="true"
      className="pointer-events-none select-none fixed inset-0 z-0 overflow-hidden bg-gradient-to-b from-[#050912] via-[#0a1222] to-[#060a14]"
    >
      <canvas ref={canvasRef} className="w-full h-full block opacity-95" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_25%,#050912_94%)]" />
    </div>
  );
};
