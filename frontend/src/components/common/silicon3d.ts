export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type SiliconAccent = 'cyan' | 'emerald' | 'amber';

export interface SiliconPrismSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  phase: number;
  accent: SiliconAccent;
  label?: string;
}

export interface ProjectedPoint3D {
  sx: number;
  sy: number;
  z: number;
  scale: number;
}

const PRISM_EDGES: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

const PRISM_FACES: Array<{ v: [number, number, number, number]; shade: number }> = [
  { v: [0, 1, 5, 4], shade: 1.0 },
  { v: [4, 5, 6, 7], shade: 0.86 },
  { v: [0, 1, 2, 3], shade: 0.62 },
  { v: [1, 2, 6, 5], shade: 0.78 },
  { v: [0, 3, 7, 4], shade: 0.72 },
  { v: [3, 2, 6, 7], shade: 0.5 },
];

export function accentRgba(kind: SiliconAccent, alpha: number): string {
  if (kind === 'emerald') return `rgba(52, 211, 153, ${alpha})`;
  if (kind === 'amber') return `rgba(251, 191, 36, ${alpha})`;
  return `rgba(34, 211, 238, ${alpha})`;
}

export function projectPoint3D(
  p: Vec3,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  fov = 740,
  camDist = 660,
): ProjectedPoint3D | null {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const x1 = p.x * cosY - p.z * sinY;
  const z1 = p.x * sinY + p.z * cosY;

  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const y2 = p.y * cosP - z1 * sinP;
  const z2 = p.y * sinP + z1 * cosP + camDist;

  if (z2 <= 45) return null;
  const scale = fov / z2;
  return {
    sx: cx + x1 * scale,
    sy: cy + y2 * scale,
    z: z2,
    scale,
  };
}

export function drawSortedPrisms3D(
  ctx: CanvasRenderingContext2D,
  prisms: SiliconPrismSpec[],
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  fov: number,
  camDist: number,
  t: number,
  options?: {
    fillAlpha?: number;
    edgeAlpha?: number;
    edgeWidth?: number;
    bobAmplitude?: number;
    showLabels?: boolean;
  },
): void {
  const fillAlpha = options?.fillAlpha ?? 0.09;
  const edgeAlpha = options?.edgeAlpha ?? 0.46;
  const edgeWidth = options?.edgeWidth ?? 1.25;
  const bobAmp = options?.bobAmplitude ?? 4;
  const showLabels = options?.showLabels ?? false;

  const sorted = prisms
    .map((spec) => ({
      spec,
      depth: projectPoint3D({ x: spec.x, y: spec.y, z: spec.z }, yaw, pitch, cx, cy, fov, camDist)?.z ?? 9999,
    }))
    .sort((a, b) => b.depth - a.depth);

  for (const { spec } of sorted) {
    const floatY = spec.y + (bobAmp > 0 ? Math.sin(t * 1.1 + spec.phase) * bobAmp : 0);
    const hw = spec.w / 2;
    const hh = spec.h / 2;
    const hd = spec.d / 2;

    const verts: Vec3[] = [
      { x: spec.x - hw, y: floatY - hh, z: spec.z - hd },
      { x: spec.x + hw, y: floatY - hh, z: spec.z - hd },
      { x: spec.x + hw, y: floatY + hh, z: spec.z - hd },
      { x: spec.x - hw, y: floatY + hh, z: spec.z - hd },
      { x: spec.x - hw, y: floatY - hh, z: spec.z + hd },
      { x: spec.x + hw, y: floatY - hh, z: spec.z + hd },
      { x: spec.x + hw, y: floatY + hh, z: spec.z + hd },
      { x: spec.x - hw, y: floatY + hh, z: spec.z + hd },
    ];

    const proj = verts.map((v) => projectPoint3D(v, yaw, pitch, cx, cy, fov, camDist));
    if (proj.some((p) => !p)) continue;

    const sortedFaces = PRISM_FACES.map((f) => ({
      ...f,
      avgZ: f.v.reduce((acc, idx) => acc + proj[idx]!.z, 0) / 4,
    })).sort((a, b) => b.avgZ - a.avgZ);

    for (const face of sortedFaces) {
      ctx.fillStyle = accentRgba(spec.accent, fillAlpha * face.shade);
      ctx.beginPath();
      face.v.forEach((vi, idx) => {
        const pt = proj[vi]!;
        if (idx === 0) ctx.moveTo(pt.sx, pt.sy);
        else ctx.lineTo(pt.sx, pt.sy);
      });
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = accentRgba(spec.accent, edgeAlpha);
    ctx.lineWidth = edgeWidth;
    ctx.beginPath();
    for (const [a, b] of PRISM_EDGES) {
      ctx.moveTo(proj[a]!.sx, proj[a]!.sy);
      ctx.lineTo(proj[b]!.sx, proj[b]!.sy);
    }
    ctx.stroke();

    if (showLabels && spec.label) {
      const topCenter = projectPoint3D(
        { x: spec.x, y: floatY - hh - 4, z: spec.z },
        yaw,
        pitch,
        cx,
        cy,
        fov,
        camDist,
      );
      if (topCenter) {
        ctx.fillStyle = accentRgba(spec.accent, 0.92);
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(spec.label, topCenter.sx, topCenter.sy);
      }
    }
  }
}

export function drawWaferRings3D(
  ctx: CanvasRenderingContext2D,
  center: Vec3,
  radii: number[],
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  fov: number,
  camDist: number,
  t: number,
): void {
  radii.forEach((rad, rIdx) => {
    ctx.strokeStyle = rIdx === 0 ? 'rgba(34, 211, 238, 0.34)' : 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = rIdx === 0 ? 1.5 : 1;
    ctx.beginPath();
    let started = false;
    for (let deg = 0; deg <= 360; deg += 8) {
      const a = (deg * Math.PI) / 180 + t * (rIdx % 2 === 0 ? 0.045 : -0.055);
      const pt = projectPoint3D(
        {
          x: center.x + Math.cos(a) * rad,
          y: center.y,
          z: center.z + Math.sin(a) * rad,
        },
        yaw,
        pitch,
        cx,
        cy,
        fov,
        camDist,
      );
      if (!pt) continue;
      if (!started) {
        ctx.moveTo(pt.sx, pt.sy);
        started = true;
      } else {
        ctx.lineTo(pt.sx, pt.sy);
      }
    }
    ctx.closePath();
    ctx.stroke();
  });
}

export function drawReticleGrid3D(
  ctx: CanvasRenderingContext2D,
  floorY: number,
  gridStep: number,
  gridLim: number,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  fov: number,
  camDist: number,
): void {
  ctx.lineWidth = 0.9;
  for (let i = -gridLim; i <= gridLim; i++) {
    const a1 = projectPoint3D({ x: i * gridStep, y: floorY, z: -gridLim * gridStep }, yaw, pitch, cx, cy, fov, camDist);
    const a2 = projectPoint3D({ x: i * gridStep, y: floorY, z: gridLim * gridStep }, yaw, pitch, cx, cy, fov, camDist);
    if (a1 && a2) {
      ctx.strokeStyle = i === 0 ? 'rgba(34, 211, 238, 0.24)' : 'rgba(148, 163, 184, 0.09)';
      ctx.beginPath();
      ctx.moveTo(a1.sx, a1.sy);
      ctx.lineTo(a2.sx, a2.sy);
      ctx.stroke();
    }

    const b1 = projectPoint3D({ x: -gridLim * gridStep, y: floorY, z: i * gridStep }, yaw, pitch, cx, cy, fov, camDist);
    const b2 = projectPoint3D({ x: gridLim * gridStep, y: floorY, z: i * gridStep }, yaw, pitch, cx, cy, fov, camDist);
    if (b1 && b2) {
      ctx.strokeStyle = i === 0 ? 'rgba(52, 211, 153, 0.2)' : 'rgba(148, 163, 184, 0.09)';
      ctx.beginPath();
      ctx.moveTo(b1.sx, b1.sy);
      ctx.lineTo(b2.sx, b2.sy);
      ctx.stroke();
    }
  }
}

export function drawBondLeads3D(
  ctx: CanvasRenderingContext2D,
  center: Vec3,
  innerHalf: number,
  outerHalf: number,
  leadCountEachHalf: number,
  step: number,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  fov: number,
  camDist: number,
  strokeStyle = 'rgba(251, 191, 36, 0.68)',
  lineWidth = 1.8,
): void {
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  for (let p = -leadCountEachHalf; p <= leadCountEachHalf; p++) {
    const off = p * step;
    const pairs: Array<[Vec3, Vec3]> = [
      [{ x: center.x + off, y: center.y, z: center.z + innerHalf }, { x: center.x + off, y: center.y + 3, z: center.z + outerHalf }],
      [{ x: center.x + off, y: center.y, z: center.z - innerHalf }, { x: center.x + off, y: center.y + 3, z: center.z - outerHalf }],
      [{ x: center.x + innerHalf, y: center.y, z: center.z + off }, { x: center.x + outerHalf, y: center.y + 3, z: center.z + off }],
      [{ x: center.x - innerHalf, y: center.y, z: center.z + off }, { x: center.x - outerHalf, y: center.y + 3, z: center.z + off }],
    ];
    for (const [s, e] of pairs) {
      const ps = projectPoint3D(s, yaw, pitch, cx, cy, fov, camDist);
      const pe = projectPoint3D(e, yaw, pitch, cx, cy, fov, camDist);
      if (!ps || !pe) continue;
      ctx.moveTo(ps.sx, ps.sy);
      ctx.lineTo(pe.sx, pe.sy);
    }
  }
  ctx.stroke();
}

export function drawTracePulses3D(
  ctx: CanvasRenderingContext2D,
  traces: Array<[Vec3, Vec3, string]>,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  fov: number,
  camDist: number,
  t: number,
): void {
  traces.forEach(([from, to, col], idx) => {
    const pf = projectPoint3D(from, yaw, pitch, cx, cy, fov, camDist);
    const pt = projectPoint3D(to, yaw, pitch, cx, cy, fov, camDist);
    if (!pf || !pt) return;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(pf.sx, pf.sy);
    ctx.lineTo(pt.sx, pt.sy);
    ctx.stroke();

    const prog = (t * 0.55 + idx * 0.25) % 1;
    const packet = projectPoint3D(
      {
        x: from.x + (to.x - from.x) * prog,
        y: from.y + (to.y - from.y) * prog - Math.sin(prog * Math.PI) * 26,
        z: from.z + (to.z - from.z) * prog,
      },
      yaw,
      pitch,
      cx,
      cy,
      fov,
      camDist,
    );
    if (packet) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(packet.sx, packet.sy, Math.max(2, 3.6 * packet.scale), 0, Math.PI * 2);
      ctx.fill();
    }
  });
}
