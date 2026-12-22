import React, { useEffect, useRef } from 'react';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface FloatingDie {
  x: number;
  y: number;
  z: number;
  size: number;
  phase: number;
  accent: 'cyan' | 'emerald' | 'amber';
}

const CUBE_VERTS: Vec3[] = [
  { x: -1, y: -0.45, z: -1 },
  { x: 1, y: -0.45, z: -1 },
  { x: 1, y: 0.45, z: -1 },
  { x: -1, y: 0.45, z: -1 },
  { x: -1, y: -0.45, z: 1 },
  { x: 1, y: -0.45, z: 1 },
  { x: 1, y: 0.45, z: 1 },
  { x: -1, y: 0.45, z: 1 },
];

const CUBE_EDGES: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

const DIES: FloatingDie[] = [
  { x: -340, y: -90, z: 160, size: 54, phase: 0.3, accent: 'cyan' },
  { x: 320, y: -120, z: 220, size: 64, phase: 1.7, accent: 'emerald' },
  { x: -190, y: 120, z: 320, size: 42, phase: 2.9, accent: 'cyan' },
  { x: 240, y: 95, z: 380, size: 48, phase: 4.1, accent: 'amber' },
  { x: 10, y: -175, z: 420, size: 58, phase: 5.2, accent: 'cyan' },
];

function projectPoint(
  p: Vec3,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  fov = 720
): { sx: number; sy: number; depth: number; scale: number } | null {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const x1 = p.x * cosY - p.z * sinY;
  const z1 = p.x * sinY + p.z * cosY;

  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const y2 = p.y * cosP - z1 * sinP;
  const z2 = p.y * sinP + z1 * cosP + 640;

  if (z2 <= 40) return null;
  const scale = fov / z2;
  return {
    sx: cx + x1 * scale,
    sy: cy + y2 * scale,
    depth: z2,
    scale,
  };
}

function accentColor(kind: FloatingDie['accent'], alpha: number): string {
  if (kind === 'emerald') return `rgba(52, 211, 153, ${alpha})`;
  if (kind === 'amber') return `rgba(251, 191, 36, ${alpha})`;
  return `rgba(34, 211, 238, ${alpha})`;
}

export const Dashboard3DBackground: React.FC = () => {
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
      const parent = canvas.parentElement;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = parent ? parent.clientWidth : window.innerWidth;
      height = parent ? Math.max(parent.clientHeight, window.innerHeight - 64) : window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const onMouseMove = (ev: MouseEvent) => {
      if (width <= 0 || height <= 0) return;
      pointer.targetX = ((ev.clientX / window.innerWidth) - 0.5) * 0.28;
      pointer.targetY = ((ev.clientY / window.innerHeight) - 0.5) * 0.18;
    };

    const drawFrame = (timeMs: number) => {
      if (!ctx || width <= 0 || height <= 0) return;
      const t = reduceMotion ? 0 : timeMs * 0.001;

      pointer.x += (pointer.targetX - pointer.x) * 0.05;
      pointer.y += (pointer.targetY - pointer.y) * 0.05;

      const yaw = Math.sin(t * 0.22) * 0.2 + pointer.x;
      const pitch = 0.42 + Math.cos(t * 0.18) * 0.05 + pointer.y;
      const cx = width * 0.54;
      const cy = height * 0.48;

      ctx.clearRect(0, 0, width, height);

      // Ambient silicon glow
      const radialCyan = ctx.createRadialGradient(width * 0.22, height * 0.15, 20, width * 0.22, height * 0.15, width * 0.55);
      radialCyan.addColorStop(0, 'rgba(6, 182, 212, 0.13)');
      radialCyan.addColorStop(1, 'rgba(6, 182, 212, 0)');
      ctx.fillStyle = radialCyan;
      ctx.fillRect(0, 0, width, height);

      const radialEmerald = ctx.createRadialGradient(width * 0.82, height * 0.72, 20, width * 0.82, height * 0.72, width * 0.5);
      radialEmerald.addColorStop(0, 'rgba(16, 185, 129, 0.11)');
      radialEmerald.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.fillStyle = radialEmerald;
      ctx.fillRect(0, 0, width, height);

      // 3D Silicon wafer perspective grid plane (y = +195)
      const gridStep = 110;
      const gridCount = 6;
      const planeY = 185;
      ctx.lineWidth = 1;

      for (let i = -gridCount; i <= gridCount; i++) {
        const pStart = projectPoint({ x: i * gridStep, y: planeY, z: -gridCount * gridStep }, yaw, pitch, cx, cy);
        const pEnd = projectPoint({ x: i * gridStep, y: planeY, z: gridCount * gridStep }, yaw, pitch, cx, cy);
        if (pStart && pEnd) {
          ctx.strokeStyle = i === 0 ? 'rgba(34, 211, 238, 0.22)' : 'rgba(56, 189, 248, 0.08)';
          ctx.beginPath();
          ctx.moveTo(pStart.sx, pStart.sy);
          ctx.lineTo(pEnd.sx, pEnd.sy);
          ctx.stroke();
        }

        const rStart = projectPoint({ x: -gridCount * gridStep, y: planeY, z: i * gridStep }, yaw, pitch, cx, cy);
        const rEnd = projectPoint({ x: gridCount * gridStep, y: planeY, z: i * gridStep }, yaw, pitch, cx, cy);
        if (rStart && rEnd) {
          ctx.strokeStyle = i === 0 ? 'rgba(52, 211, 153, 0.18)' : 'rgba(56, 189, 248, 0.08)';
          ctx.beginPath();
          ctx.moveTo(rStart.sx, rStart.sy);
          ctx.lineTo(rEnd.sx, rEnd.sy);
          ctx.stroke();
        }
      }

      // Animated pulse packets traveling across 3D trace axes
      for (let k = -2; k <= 2; k++) {
        const pulseZ = (((t * 170 + (k + 3) * 190) % 1200) - 600);
        const pulseP = projectPoint({ x: k * gridStep, y: planeY, z: pulseZ }, yaw, pitch, cx, cy);
        if (pulseP) {
          ctx.fillStyle = k % 2 === 0 ? 'rgba(34, 211, 238, 0.55)' : 'rgba(52, 211, 153, 0.5)';
          ctx.beginPath();
          ctx.arc(pulseP.sx, pulseP.sy, Math.max(1.5, 2.8 * pulseP.scale), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Floating 3D IC / FPGA logic dies
      for (const die of DIES) {
        const bobY = die.y + Math.sin(t * 1.15 + die.phase) * 14;
        const spin = t * 0.42 + die.phase;
        const cosS = Math.cos(spin);
        const sinS = Math.sin(spin);

        const projectedVerts = CUBE_VERTS.map((v) => {
          const lx = v.x * die.size;
          const ly = v.y * die.size;
          const lz = v.z * die.size;
          const rx = lx * cosS - lz * sinS;
          const rz = lx * sinS + lz * cosS;
          return projectPoint(
            { x: die.x + rx, y: bobY + ly, z: die.z + rz - 180 },
            yaw,
            pitch,
            cx,
            cy
          );
        });

        // Translucent top silicon face
        if (projectedVerts[0] && projectedVerts[1] && projectedVerts[5] && projectedVerts[4]) {
          ctx.fillStyle = accentColor(die.accent, 0.06);
          ctx.beginPath();
          ctx.moveTo(projectedVerts[0]!.sx, projectedVerts[0]!.sy);
          ctx.lineTo(projectedVerts[1]!.sx, projectedVerts[1]!.sy);
          ctx.lineTo(projectedVerts[5]!.sx, projectedVerts[5]!.sy);
          ctx.lineTo(projectedVerts[4]!.sx, projectedVerts[4]!.sy);
          ctx.closePath();
          ctx.fill();
        }

        // Package wireframe edges + via pins
        ctx.strokeStyle = accentColor(die.accent, 0.28);
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        for (const [a, b] of CUBE_EDGES) {
          const pa = projectedVerts[a];
          const pb = projectedVerts[b];
          if (!pa || !pb) continue;
          ctx.moveTo(pa.sx, pa.sy);
          ctx.lineTo(pb.sx, pb.sy);
        }
        ctx.stroke();

        // Corner via nodes
        ctx.fillStyle = accentColor(die.accent, 0.55);
        for (let i = 0; i < 4; i++) {
          const pv = projectedVerts[i];
          if (!pv) continue;
          ctx.beginPath();
          ctx.arc(pv.sx, pv.sy, Math.max(1.2, 2.1 * pv.scale), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!reduceMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    if (reduceMotion) {
      drawFrame(0);
    } else {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      data-testid="dashboard-3d-background"
      aria-hidden="true"
      className="pointer-events-none select-none fixed inset-0 z-0 overflow-hidden bg-gradient-to-b from-[#070b14] via-[#0b1120] to-[#080d18]"
    >
      <canvas ref={canvasRef} className="w-full h-full block opacity-90" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,transparent_30%,#070b14_92%)]" />
    </div>
  );
};
