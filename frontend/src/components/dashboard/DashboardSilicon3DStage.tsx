import React, { useEffect, useRef, useState } from 'react';
import { Box, Layers, RotateCcw } from 'lucide-react';
import {
  drawBondLeads3D,
  drawSortedPrisms3D,
  drawTracePulses3D,
  drawWaferRings3D,
  projectPoint3D,
  type SiliconPrismSpec,
  type Vec3,
} from '@/components/common/silicon3d';
import type { DashboardData } from '@/types';

interface DashboardSilicon3DStageProps {
  data: DashboardData | null;
}

const STAGE_TRACES: Array<[Vec3, Vec3, string]> = [
  [{ x: -50, y: -32, z: -48 }, { x: 50, y: -34, z: -48 }, 'rgba(34, 211, 238, 0.9)'],
  [{ x: 50, y: -34, z: -48 }, { x: 50, y: -36, z: 48 }, 'rgba(52, 211, 153, 0.9)'],
  [{ x: -50, y: -30, z: 48 }, { x: 50, y: -36, z: 48 }, 'rgba(251, 191, 36, 0.9)'],
  [{ x: -50, y: -32, z: -48 }, { x: -50, y: -30, z: 48 }, 'rgba(34, 211, 238, 0.9)'],
];

const TSV_COLUMNS: Array<[number, number]> = [
  [-50, -48],
  [50, -48],
  [-50, 48],
  [50, 48],
];

export const DashboardSilicon3DStage: React.FC<DashboardSilicon3DStageProps> = ({ data }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [exploded, setExploded] = useState(false);
  const [showWaferMesh, setShowWaferMesh] = useState(true);

  const explodeRef = useRef(0);
  const targetExplodeRef = useRef(0);
  const showMeshRef = useRef(true);
  const orbitRef = useRef({
    yaw: 0.56,
    pitch: 0.48,
    targetYaw: 0.56,
    targetPitch: 0.48,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    targetExplodeRef.current = exploded ? 1 : 0;
  }, [exploded]);

  useEffect(() => {
    showMeshRef.current = showWaferMesh;
  }, [showWaferMesh]);

  const resetOrbit = () => {
    orbitRef.current.targetYaw = 0.56;
    orbitRef.current.targetPitch = 0.48;
  };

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
    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      const parent = canvas.parentElement;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = parent ? Math.max(240, parent.clientWidth) : 420;
      height = parent ? Math.max(160, parent.clientHeight) : 200;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (timeMs: number) => {
      if (!ctx || width <= 0 || height <= 0) return;
      const t = reduceMotion ? 0 : timeMs * 0.001;

      const orb = orbitRef.current;
      if (!orb.dragging && !reduceMotion) {
        orb.targetYaw += 0.0038;
      }
      orb.yaw += (orb.targetYaw - orb.yaw) * 0.12;
      orb.pitch += (orb.targetPitch - orb.pitch) * 0.12;
      explodeRef.current += (targetExplodeRef.current - explodeRef.current) * 0.14;

      const exp = explodeRef.current;
      const cx = width * 0.5;
      const cy = height * 0.54;
      const fov = Math.min(width, height) * 2.1;
      const camDist = 470;

      ctx.clearRect(0, 0, width, height);

      // Ambient 3D silicon halo
      const halo = ctx.createRadialGradient(cx, cy, 8, cx, cy, Math.max(width, height) * 0.62);
      halo.addColorStop(0, 'rgba(34, 211, 238, 0.22)');
      halo.addColorStop(0.55, 'rgba(16, 185, 129, 0.08)');
      halo.addColorStop(1, 'rgba(6, 10, 20, 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, width, height);

      const substrateY = 26 + exp * 28;
      const interposerY = 4 - exp * 2;
      const chipletY = -24 - exp * 34;

      if (showMeshRef.current) {
        drawWaferRings3D(ctx, { x: 0, y: substrateY + 14, z: 0 }, [165, 125], orb.yaw, orb.pitch, cx, cy, fov, camDist, t);
      }

      drawBondLeads3D(ctx, { x: 0, y: substrateY, z: 0 }, 98, 128, 4, 18, orb.yaw, orb.pitch, cx, cy, fov, camDist);

      // Draw vertical TSV interconnects when exploded or mesh enabled
      if (exp > 0.05 || showMeshRef.current) {
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.42)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        for (const [tx, tz] of TSV_COLUMNS) {
          const pBot = projectPoint3D({ x: tx, y: substrateY, z: tz }, orb.yaw, orb.pitch, cx, cy, fov, camDist);
          const pTop = projectPoint3D({ x: tx, y: chipletY, z: tz }, orb.yaw, orb.pitch, cx, cy, fov, camDist);
          if (!pBot || !pTop) continue;
          ctx.moveTo(pBot.sx, pBot.sy);
          ctx.lineTo(pTop.sx, pTop.sy);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const stackPrisms: SiliconPrismSpec[] = [
        { x: 0, y: substrateY, z: 0, w: 196, h: 16, d: 196, phase: 0.1, accent: 'cyan' },
        { x: 0, y: interposerY, z: 0, w: 152, h: 12, d: 152, phase: 0.4, accent: 'emerald' },
        { x: -50, y: chipletY, z: -48, w: 66, h: 18, d: 64, phase: 0.8, accent: 'cyan', label: 'RTL CORE' },
        { x: 50, y: chipletY - 2, z: -48, w: 66, h: 16, d: 64, phase: 1.5, accent: 'emerald', label: 'VVP SIM' },
        { x: -50, y: chipletY + 1, z: 48, w: 66, h: 15, d: 64, phase: 2.3, accent: 'amber', label: 'FSM LUT' },
        { x: 50, y: chipletY - 4, z: 48, w: 66, h: 20, d: 64, phase: 3.1, accent: 'cyan', label: 'VCD FIFO' },
      ];

      drawSortedPrisms3D(ctx, stackPrisms, orb.yaw, orb.pitch, cx, cy, fov, camDist, t, {
        fillAlpha: 0.16,
        edgeAlpha: 0.65,
        edgeWidth: 1.35,
        bobAmplitude: reduceMotion ? 0 : 2.2,
        showLabels: true,
      });

      const animatedTraces: Array<[Vec3, Vec3, string]> = STAGE_TRACES.map(([a, b, col]) => [
        { ...a, y: chipletY - 8 },
        { ...b, y: chipletY - 8 },
        col,
      ]);
      drawTracePulses3D(ctx, animatedTraces, orb.yaw, orb.pitch, cx, cy, fov, camDist, t);

      if (!reduceMotion) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    resize();
    window.addEventListener('resize', resize);
    if (reduceMotion) {
      draw(0);
    } else {
      rafId = window.requestAnimationFrame(draw);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      data-testid="dashboard-3d-chip-stage"
      className="relative rounded-xl border border-cyan-500/30 bg-[#0b1324]/75 backdrop-blur-md shadow-2xl shadow-cyan-950/30 overflow-hidden select-none"
    >
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-[#263042]/80 bg-[#0d1629]/80">
        <div className="flex items-center gap-2 text-[11px] font-mono text-cyan-300">
          <Box className="w-3.5 h-3.5" />
          <span>Interactive 3D SoC Package</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setExploded((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
              exploded
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-[#161b22]/80 border-[#263042] text-slate-300 hover:border-cyan-500/40'
            }`}
          >
            <Layers className="w-3 h-3" />
            {exploded ? 'Compact Stack' : 'Explode 3D'}
          </button>
          <button
            type="button"
            onClick={() => setShowWaferMesh((v) => !v)}
            className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
              showWaferMesh
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                : 'bg-[#161b22]/80 border-[#263042] text-slate-400 hover:text-slate-200'
            }`}
          >
            Wafer Mesh
          </button>
          <button
            type="button"
            onClick={resetOrbit}
            title="Reset 3D camera"
            className="p-1 rounded border border-[#263042] bg-[#161b22]/80 text-slate-300 hover:text-cyan-300"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div
        className="relative h-48 sm:h-52 cursor-grab active:cursor-grabbing touch-none"
        onPointerDown={(e) => {
          orbitRef.current.dragging = true;
          orbitRef.current.lastX = e.clientX;
          orbitRef.current.lastY = e.clientY;
        }}
        onPointerMove={(e) => {
          if (!orbitRef.current.dragging) return;
          const dx = e.clientX - orbitRef.current.lastX;
          const dy = e.clientY - orbitRef.current.lastY;
          orbitRef.current.lastX = e.clientX;
          orbitRef.current.lastY = e.clientY;
          orbitRef.current.targetYaw += dx * 0.011;
          orbitRef.current.targetPitch = Math.max(0.14, Math.min(1.15, orbitRef.current.targetPitch + dy * 0.008));
        }}
        onPointerUp={() => {
          orbitRef.current.dragging = false;
        }}
        onPointerLeave={() => {
          orbitRef.current.dragging = false;
        }}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
        <div className="pointer-events-none absolute inset-x-3 bottom-2 flex items-center justify-between text-[10px] font-mono text-slate-400">
          <span className="px-2 py-0.5 rounded bg-[#070b14]/75 border border-[#263042]/80">
            Drag to orbit 3D die
          </span>
          <span className="px-2 py-0.5 rounded bg-[#070b14]/75 border border-cyan-500/25 text-cyan-200">
            {data
              ? `${data.recentProjects.length} projects • ${data.recentSimulations.length} sims`
              : '3D Silicon View'}
          </span>
        </div>
      </div>
    </div>
  );
};
