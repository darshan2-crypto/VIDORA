import React, { useEffect, useRef, useState } from 'react';
import { Layers, RotateCcw, Sparkles } from 'lucide-react';

type ChipViewMode = 'package' | 'cores' | 'mesh';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Box3D {
  cx: number;
  cy: number;
  cz: number;
  w: number;
  h: number;
  d: number;
  accent: 'cyan' | 'emerald' | 'amber' | 'slate';
  label?: string;
}

const BOX_FACES: Array<{ verts: [number, number, number, number]; shade: number }> = [
  { verts: [4, 5, 6, 7], shade: 0.9 }, // front
  { verts: [0, 1, 2, 3], shade: 0.6 }, // back
  { verts: [0, 1, 5, 4], shade: 1.0 }, // top
  { verts: [3, 2, 6, 7], shade: 0.5 }, // bottom
  { verts: [1, 2, 6, 5], shade: 0.8 }, // right
  { verts: [0, 3, 7, 4], shade: 0.72 }, // left
];

const BOX_EDGES: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

function boxVertices(b: Box3D): Vec3[] {
  const hw = b.w / 2;
  const hh = b.h / 2;
  const hd = b.d / 2;
  return [
    { x: b.cx - hw, y: b.cy - hh, z: b.cz - hd },
    { x: b.cx + hw, y: b.cy - hh, z: b.cz - hd },
    { x: b.cx + hw, y: b.cy + hh, z: b.cz - hd },
    { x: b.cx - hw, y: b.cy + hh, z: b.cz - hd },
    { x: b.cx - hw, y: b.cy - hh, z: b.cz + hd },
    { x: b.cx + hw, y: b.cy - hh, z: b.cz + hd },
    { x: b.cx + hw, y: b.cy + hh, z: b.cz + hd },
    { x: b.cx - hw, y: b.cy + hh, z: b.cz + hd },
  ];
}

function projectIso(
  v: Vec3,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  fov = 560,
): { sx: number; sy: number; z: number; scale: number } {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const x1 = v.x * cosY - v.z * sinY;
  const z1 = v.x * sinY + v.z * cosY;

  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const y2 = v.y * cosP - z1 * sinP;
  const z2 = v.y * sinP + z1 * cosP + 460;

  const safeZ = Math.max(80, z2);
  const scale = fov / safeZ;
  return {
    sx: cx + x1 * scale,
    sy: cy + y2 * scale,
    z: safeZ,
    scale,
  };
}

function palette(accent: Box3D['accent'], alpha: number): string {
  if (accent === 'emerald') return `rgba(52, 211, 153, ${alpha})`;
  if (accent === 'amber') return `rgba(251, 191, 36, ${alpha})`;
  if (accent === 'slate') return `rgba(148, 163, 184, ${alpha})`;
  return `rgba(34, 211, 238, ${alpha})`;
}

export const SiliconChip3DStage: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewMode, setViewMode] = useState<ChipViewMode>('package');
  const viewModeRef = useRef<ChipViewMode>('package');
  const orbitRef = useRef({ yawOffset: 0, pitchOffset: 0, dragging: false, lastX: 0, lastY: 0 });

  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);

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
      width = parent ? parent.clientWidth : 480;
      height = parent ? parent.clientHeight : 280;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawBox = (b: Box3D, yaw: number, pitch: number, cx: number, cy: number, fov: number) => {
      const verts = boxVertices(b).map((v) => projectIso(v, yaw, pitch, cx, cy, fov));
      const facesSorted = BOX_FACES.map((f) => {
        const avgZ = f.verts.reduce((acc, idx) => acc + verts[idx].z, 0) / 4;
        return { ...f, avgZ };
      }).sort((a, bFace) => bFace.avgZ - a.avgZ);

      for (const face of facesSorted) {
        ctx!.fillStyle = palette(b.accent, (b.accent === 'slate' ? 0.12 : 0.16) * face.shade);
        ctx!.beginPath();
        face.verts.forEach((vIdx, idx) => {
          const p = verts[vIdx];
          if (idx === 0) ctx!.moveTo(p.sx, p.sy);
          else ctx!.lineTo(p.sx, p.sy);
        });
        ctx!.closePath();
        ctx!.fill();
      }

      ctx!.strokeStyle = palette(b.accent, b.accent === 'slate' ? 0.42 : 0.78);
      ctx!.lineWidth = b.accent === 'slate' ? 1 : 1.3;
      ctx!.beginPath();
      for (const [a, c] of BOX_EDGES) {
        ctx!.moveTo(verts[a].sx, verts[a].sy);
        ctx!.lineTo(verts[c].sx, verts[c].sy);
      }
      ctx!.stroke();

      if (b.label) {
        const topCenter = projectIso({ x: b.cx, y: b.cy - b.h / 2 - 4, z: b.cz }, yaw, pitch, cx, cy, fov);
        ctx!.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx!.textAlign = 'center';
        ctx!.fillStyle = palette(b.accent, 0.95);
        ctx!.fillText(b.label, topCenter.sx, topCenter.sy);
      }
    };

    const draw = (timeMs: number) => {
      if (!ctx || width <= 0 || height <= 0) return;
      const t = reduceMotion ? 0 : timeMs * 0.001;
      const orb = orbitRef.current;
      const mode = viewModeRef.current;

      const yaw = (reduceMotion ? 0.62 : 0.62 + t * 0.28) + orb.yawOffset;
      const pitch = Math.max(0.18, Math.min(1.05, 0.48 + Math.sin(t * 0.4) * 0.04 + orb.pitchOffset));
      const cx = width * 0.5;
      const cy = height * 0.54;
      const fov = Math.min(width, height) * 1.48;

      ctx.clearRect(0, 0, width, height);

      // Soft depth halo behind silicon die
      const glow = ctx.createRadialGradient(cx, cy, 12, cx, cy, Math.max(width, height) * 0.52);
      glow.addColorStop(0, 'rgba(34, 211, 238, 0.18)');
      glow.addColorStop(0.55, 'rgba(16, 185, 129, 0.07)');
      glow.addColorStop(1, 'rgba(13, 17, 23, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // Base perspective carrier grid
      const gridLim = 155;
      const step = 31;
      ctx.lineWidth = 0.8;
      for (let g = -gridLim; g <= gridLim; g += step) {
        const a1 = projectIso({ x: g, y: 42, z: -gridLim }, yaw, pitch, cx, cy, fov);
        const a2 = projectIso({ x: g, y: 42, z: gridLim }, yaw, pitch, cx, cy, fov);
        ctx.strokeStyle = g === 0 ? 'rgba(34, 211, 238, 0.25)' : 'rgba(148, 163, 184, 0.12)';
        ctx.beginPath();
        ctx.moveTo(a1.sx, a1.sy);
        ctx.lineTo(a2.sx, a2.sy);
        ctx.stroke();

        const b1 = projectIso({ x: -gridLim, y: 42, z: g }, yaw, pitch, cx, cy, fov);
        const b2 = projectIso({ x: gridLim, y: 42, z: g }, yaw, pitch, cx, cy, fov);
        ctx.beginPath();
        ctx.moveTo(b1.sx, b1.sy);
        ctx.lineTo(b2.sx, b2.sy);
        ctx.stroke();
      }

      // Gold QFN lead pins around substrate perimeter
      for (let i = -3; i <= 3; i++) {
        const offset = i * 24;
        const pinCoords: Array<[Vec3, Vec3]> = [
          [{ x: offset, y: 18, z: 98 }, { x: offset, y: 20, z: 122 }],
          [{ x: offset, y: 18, z: -98 }, { x: offset, y: 20, z: -122 }],
          [{ x: 98, y: 18, z: offset }, { x: 122, y: 20, z: offset }],
          [{ x: -98, y: 18, z: offset }, { x: -122, y: 20, z: offset }],
        ];
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (const [p1, p2] of pinCoords) {
          const s1 = projectIso(p1, yaw, pitch, cx, cy, fov);
          const s2 = projectIso(p2, yaw, pitch, cx, cy, fov);
          ctx.moveTo(s1.sx, s1.sy);
          ctx.lineTo(s2.sx, s2.sy);
        }
        ctx.stroke();
      }

      // Build exploded / layered 3D silicon boxes depending on active mode
      const lift = mode === 'cores' ? 18 : mode === 'mesh' ? 28 : 0;
      const blocks: Box3D[] = [
        { cx: 0, cy: 16, cz: 0, w: 196, h: 14, d: 196, accent: 'slate' },
        { cx: 0, cy: 4 - lift * 0.25, cz: 0, w: 158, h: 8, d: 158, accent: 'cyan' },
        { cx: -40, cy: -16 - lift + Math.sin(t * 1.8) * 2, cz: -38, w: 54, h: 18, d: 54, accent: 'cyan', label: 'RTL CORE' },
        { cx: 42, cy: -14 - lift + Math.cos(t * 1.6) * 2, cz: -38, w: 54, h: 14, d: 54, accent: 'emerald', label: 'IVVP SIM' },
        { cx: -40, cy: -14 - lift + Math.cos(t * 1.9) * 2, cz: 40, w: 54, h: 14, d: 54, accent: 'amber', label: 'FSM LUT' },
        { cx: 42, cy: -18 - lift + Math.sin(t * 1.5) * 2, cz: 40, w: 54, h: 20, d: 54, accent: 'cyan', label: 'VCD FIFO' },
      ];

      // Depth-sort blocks back-to-front using projected center depth
      const sortedBlocks = blocks
        .map((blk) => ({ blk, depth: projectIso({ x: blk.cx, y: blk.cy, z: blk.cz }, yaw, pitch, cx, cy, fov).z }))
        .sort((a, b) => b.depth - a.depth);

      for (const { blk } of sortedBlocks) {
        drawBox(blk, yaw, pitch, cx, cy, fov);
      }

      // Animated high-speed clock & signal pulses arcing between 3D blocks
      const links: Array<[Vec3, Vec3, string]> = [
        [{ x: -40, y: -25 - lift, z: -38 }, { x: 42, y: -21 - lift, z: -38 }, 'rgba(52, 211, 153, 0.95)'],
        [{ x: 42, y: -21 - lift, z: -38 }, { x: 42, y: -28 - lift, z: 40 }, 'rgba(34, 211, 238, 0.95)'],
        [{ x: -40, y: -25 - lift, z: -38 }, { x: -40, y: -21 - lift, z: 40 }, 'rgba(251, 191, 36, 0.95)'],
        [{ x: -40, y: -21 - lift, z: 40 }, { x: 42, y: -28 - lift, z: 40 }, 'rgba(34, 211, 238, 0.95)'],
      ];

      links.forEach(([from, to, color], idx) => {
        const sFrom = projectIso(from, yaw, pitch, cx, cy, fov);
        const sTo = projectIso(to, yaw, pitch, cx, cy, fov);
        ctx!.strokeStyle = mode === 'mesh' ? color : 'rgba(56, 189, 248, 0.45)';
        ctx!.lineWidth = mode === 'mesh' ? 1.8 : 1.1;
        ctx!.beginPath();
        ctx!.moveTo(sFrom.sx, sFrom.sy);
        ctx!.lineTo(sTo.sx, sTo.sy);
        ctx!.stroke();

        const prog = (t * 0.75 + idx * 0.25) % 1;
        const pulsePt = projectIso(
          {
            x: from.x + (to.x - from.x) * prog,
            y: from.y + (to.y - from.y) * prog - Math.sin(prog * Math.PI) * 14,
            z: from.z + (to.z - from.z) * prog,
          },
          yaw,
          pitch,
          cx,
          cy,
          fov,
        );
        ctx!.fillStyle = color;
        ctx!.beginPath();
        ctx!.arc(pulsePt.sx, pulsePt.sy, 3.2, 0, Math.PI * 2);
        ctx!.fill();
      });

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
      data-testid="landing-3d-chip-stage"
      className="rounded-lg border border-cyan-500/35 bg-[#090e17] overflow-hidden shadow-2xl shadow-cyan-950/30"
    >
      <div className="px-3 py-2 border-b border-[#263042] bg-[#111827]/95 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <span className="inline-flex items-center gap-1.5 text-cyan-300 font-semibold">
          <Sparkles className="w-3.5 h-3.5" /> Interactive 3D VLSI Silicon Stage
        </span>
        <div className="flex items-center gap-1">
          {([
            ['package', '3D Package'],
            ['cores', 'Explode Cores'],
            ['mesh', 'Signal Mesh'],
          ] as Array<[ChipViewMode, string]>).map(([modeKey, label]) => (
            <button
              key={modeKey}
              type="button"
              onClick={() => setViewMode(modeKey)}
              className={`px-2 py-0.5 rounded border transition-colors ${
                viewMode === modeKey
                  ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                  : 'border-[#263042] bg-[#0d1117] text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            title="Reset 3D camera orbit"
            onClick={() => {
              orbitRef.current.yawOffset = 0;
              orbitRef.current.pitchOffset = 0;
              setViewMode('package');
            }}
            className="p-1 rounded border border-[#263042] bg-[#0d1117] text-slate-400 hover:text-cyan-300"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div
        className="relative h-64 sm:h-72 cursor-grab active:cursor-grabbing select-none"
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
          orbitRef.current.yawOffset += dx * 0.01;
          orbitRef.current.pitchOffset = Math.max(-0.3, Math.min(0.45, orbitRef.current.pitchOffset + dy * 0.008));
        }}
        onPointerUp={() => {
          orbitRef.current.dragging = false;
        }}
        onPointerLeave={() => {
          orbitRef.current.dragging = false;
        }}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
        <div className="pointer-events-none absolute bottom-2 left-3 right-3 flex items-center justify-between text-[10px] font-mono text-slate-400">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0d1117]/80 border border-[#263042]">
            <Layers className="w-3 h-3 text-emerald-400" /> Drag chip to orbit in 3D
          </span>
          <span className="px-2 py-0.5 rounded bg-[#0d1117]/80 border border-[#263042] text-emerald-300">
            100 MHz Bus Trace Active
          </span>
        </div>
      </div>
    </div>
  );
};
