import React, { useEffect, useRef } from 'react';
import {
  drawBondLeads3D,
  drawReticleGrid3D,
  drawSortedPrisms3D,
  drawTracePulses3D,
  drawWaferRings3D,
  type SiliconPrismSpec,
  type Vec3,
} from '@/components/common/silicon3d';

const DASHBOARD_CHIPLETS: SiliconPrismSpec[] = [
  // Primary 3D silicon chiplet cluster visible around the upper-right / margin plane
  { x: 320, y: -40, z: -20, w: 220, h: 18, d: 220, phase: 0.2, accent: 'cyan' },
  { x: 320, y: -62, z: -20, w: 165, h: 12, d: 165, phase: 0.4, accent: 'emerald' },
  { x: 282, y: -82, z: -56, w: 62, h: 16, d: 62, phase: 0.9, accent: 'cyan' },
  { x: 358, y: -80, z: -56, w: 62, h: 15, d: 62, phase: 1.7, accent: 'emerald' },
  { x: 282, y: -79, z: 18, w: 62, h: 14, d: 62, phase: 2.4, accent: 'amber' },
  { x: 358, y: -84, z: 18, w: 62, h: 20, d: 62, phase: 3.1, accent: 'cyan' },
  // Secondary peripheral silicon dies framing left and bottom edges
  { x: -370, y: -120, z: 90, w: 86, h: 24, d: 86, phase: 1.2, accent: 'cyan' },
  { x: -310, y: 125, z: 210, w: 74, h: 20, d: 74, phase: 2.6, accent: 'emerald' },
  { x: 430, y: 140, z: 220, w: 70, h: 18, d: 70, phase: 4.1, accent: 'amber' },
  { x: -450, y: 20, z: -150, w: 68, h: 22, d: 68, phase: 5.0, accent: 'emerald' },
];

const DASHBOARD_TRACES: Array<[Vec3, Vec3, string]> = [
  [{ x: -370, y: -120, z: 90 }, { x: 282, y: -82, z: -56 }, 'rgba(34, 211, 238, 0.85)'],
  [{ x: -310, y: 125, z: 210 }, { x: 282, y: -79, z: 18 }, 'rgba(52, 211, 153, 0.85)'],
  [{ x: 282, y: -82, z: -56 }, { x: 358, y: -84, z: 18 }, 'rgba(251, 191, 36, 0.85)'],
  [{ x: 358, y: -80, z: -56 }, { x: 430, y: 140, z: 220 }, 'rgba(34, 211, 238, 0.85)'],
];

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
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth || 1280;
      height = window.innerHeight || 800;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const onMouseMove = (ev: MouseEvent) => {
      if (width <= 0 || height <= 0) return;
      pointer.targetX = (ev.clientX / width - 0.5) * 0.3;
      pointer.targetY = (ev.clientY / height - 0.5) * 0.2;
    };

    const drawFrame = (timeMs: number) => {
      if (!ctx || width <= 0 || height <= 0) return;
      const t = reduceMotion ? 0 : timeMs * 0.001;

      pointer.x += (pointer.targetX - pointer.x) * 0.055;
      pointer.y += (pointer.targetY - pointer.y) * 0.055;

      const yaw = 0.36 + Math.sin(t * 0.2) * 0.16 + pointer.x;
      const pitch = 0.44 + Math.cos(t * 0.16) * 0.05 + pointer.y;
      const cx = width * 0.52;
      const cy = height * 0.52;
      const fov = Math.max(660, Math.min(width, height) * 1.08);
      const camDist = 680;

      ctx.clearRect(0, 0, width, height);

      const radialCyan = ctx.createRadialGradient(
        width * 0.78,
        height * 0.22,
        20,
        width * 0.78,
        height * 0.22,
        width * 0.55,
      );
      radialCyan.addColorStop(0, 'rgba(6, 182, 212, 0.18)');
      radialCyan.addColorStop(1, 'rgba(6, 182, 212, 0)');
      ctx.fillStyle = radialCyan;
      ctx.fillRect(0, 0, width, height);

      const radialEmerald = ctx.createRadialGradient(
        width * 0.16,
        height * 0.74,
        20,
        width * 0.16,
        height * 0.74,
        width * 0.5,
      );
      radialEmerald.addColorStop(0, 'rgba(16, 185, 129, 0.14)');
      radialEmerald.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.fillStyle = radialEmerald;
      ctx.fillRect(0, 0, width, height);

      drawWaferRings3D(ctx, { x: 320, y: 24, z: -20 }, [380, 280, 185], yaw, pitch, cx, cy, fov, camDist, t);
      drawReticleGrid3D(ctx, 175, 108, 6, yaw, pitch, cx, cy, fov, camDist);
      drawBondLeads3D(ctx, { x: 320, y: -36, z: -20 }, 110, 142, 4, 22, yaw, pitch, cx, cy, fov, camDist);
      drawSortedPrisms3D(ctx, DASHBOARD_CHIPLETS, yaw, pitch, cx, cy, fov, camDist, t, {
        fillAlpha: 0.095,
        edgeAlpha: 0.44,
        edgeWidth: 1.25,
        bobAmplitude: 4.5,
      });
      drawTracePulses3D(ctx, DASHBOARD_TRACES, yaw, pitch, cx, cy, fov, camDist, t);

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
      className="pointer-events-none select-none fixed inset-0 z-0 overflow-hidden bg-gradient-to-b from-[#050912] via-[#0a1222] to-[#060a14]"
    >
      <canvas ref={canvasRef} className="w-full h-full block opacity-95" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_38%,#050912_96%)]" />
    </div>
  );
};
