import React, { useEffect, useRef } from 'react';
import type { WallBuiltinPreset } from '@shared/types';

interface WallCanvasBgProps {
  preset: WallBuiltinPreset;
  arsenicLevel: number; // 0..100
}

export const WallCanvasBg: React.FC<WallCanvasBgProps> = ({ preset, arsenicLevel }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let animId = 0;
    const startTime = performance.now();

    const particles = Array.from({ length: 58 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 1.5 + Math.random() * 3,
      speedY: 0.006 + Math.random() * 0.018,
      drift: (Math.random() - 0.5) * 0.012,
      phase: Math.random() * Math.PI * 2,
    }));

    const mistBands = Array.from({ length: 5 }, (_, i) => ({
      y: 0.42 + i * 0.05,
      speed: 0.006 + i * 0.003,
      width: 0.48 + (i % 3) * 0.16,
      offset: i * 0.25,
    }));

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const draw = (now: number) => {
      const t = prefersReducedMotion ? 0 : (now - startTime) * 0.001;
      const w = canvas.width;
      const h = canvas.height;
      const tox = Math.max(0, Math.min(1, arsenicLevel / 100));
      const horizonY = h * 0.61;

      // 1. Bright Daylight Mekong Sky Gradient
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
      if (preset === 'day1') {
        sky.addColorStop(0, '#bae6fd');
        sky.addColorStop(0.45, '#e0f2fe');
        sky.addColorStop(0.82, '#f0f9ff');
        sky.addColorStop(1, '#fef9c3');
      } else if (preset === 'day2') {
        sky.addColorStop(0, '#fde68a');
        sky.addColorStop(0.5, '#fef3c7');
        sky.addColorStop(0.85, '#fed7aa');
        sky.addColorStop(1, '#fdba74');
      } else if (preset === 'day3') {
        sky.addColorStop(0, '#fecaca');
        sky.addColorStop(0.45, '#fee2e2');
        sky.addColorStop(0.82, '#fca5a5');
        sky.addColorStop(1, '#f87171');
      } else if (preset === 'ending') {
        sky.addColorStop(0, '#e2e8f0');
        sky.addColorStop(0.5, '#f1f5f9');
        sky.addColorStop(0.85, '#fef3c7');
        sky.addColorStop(1, '#fde68a');
      } else {
        // lobby: airy Chiang Rai morning
        sky.addColorStop(0, '#93c5fd');
        sky.addColorStop(0.45, '#e0f2fe');
        sky.addColorStop(0.85, '#f0fdfa');
        sky.addColorStop(1, '#fef3c7');
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, horizonY + 2);

      // 2. Warm Sun / Hazy Sun Glow
      const glowX = w * 0.52;
      const glowY = horizonY * 0.72;
      const glow = ctx.createRadialGradient(glowX, glowY, 12, glowX, glowY, w * 0.38);
      if (preset === 'day3') {
        glow.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
        glow.addColorStop(0.35, 'rgba(248, 113, 113, 0.32)');
        glow.addColorStop(1, 'rgba(248, 113, 113, 0)');
      } else if (preset === 'day2') {
        glow.addColorStop(0, 'rgba(255, 251, 235, 0.92)');
        glow.addColorStop(0.4, 'rgba(251, 191, 36, 0.35)');
        glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
      } else {
        glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
        glow.addColorStop(0.38, 'rgba(254, 240, 138, 0.38)');
        glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      }
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, horizonY + 40);

      // 3. Three-Layer Misty Chiang Rai Mountain Ranges (Soft Daylight Atmospheric Perspective)
      const drawRidge = (
        baseY: number,
        amp: number,
        freq: number,
        color: string,
        phase: number
      ) => {
        ctx.beginPath();
        ctx.moveTo(0, horizonY + 4);
        for (let x = 0; x <= w; x += 14) {
          const nx = x / w;
          const ridge =
            Math.sin(nx * Math.PI * freq + phase) * amp +
            Math.cos(nx * Math.PI * freq * 2.3 + phase * 1.4) * (amp * 0.38) +
            Math.sin(nx * Math.PI * freq * 4.7 + phase) * (amp * 0.12);
          ctx.lineTo(x, baseY - ridge);
        }
        ctx.lineTo(w, horizonY + 4);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
      };

      if (preset === 'day3') {
        drawRidge(horizonY * 0.86, h * 0.12, 1.9, 'rgba(185, 28, 28, 0.24)', 0.5);
        drawRidge(horizonY * 0.93, h * 0.085, 2.8, 'rgba(153, 27, 27, 0.42)', 2.2);
        drawRidge(horizonY * 0.985, h * 0.045, 3.8, 'rgba(127, 29, 29, 0.65)', 4.1);
      } else if (preset === 'day2') {
        drawRidge(horizonY * 0.86, h * 0.12, 1.9, 'rgba(180, 83, 9, 0.22)', 0.5);
        drawRidge(horizonY * 0.93, h * 0.085, 2.8, 'rgba(146, 64, 14, 0.4)', 2.2);
        drawRidge(horizonY * 0.985, h * 0.045, 3.8, 'rgba(120, 53, 15, 0.62)', 4.1);
      } else {
        drawRidge(horizonY * 0.86, h * 0.12, 1.9, 'rgba(56, 132, 168, 0.28)', 0.5);
        drawRidge(horizonY * 0.93, h * 0.085, 2.8, 'rgba(30, 96, 128, 0.46)', 2.2);
        drawRidge(horizonY * 0.985, h * 0.045, 3.8, 'rgba(15, 76, 92, 0.68)', 4.1);
      }

      // 4. Drifting White Morning Valley Mist
      for (const band of mistBands) {
        const mx = (((t * band.speed + band.offset) % 1.4) - 0.2) * w;
        const my = band.y * h;
        const mw = band.width * w;
        const mg = ctx.createRadialGradient(mx, my, 10, mx, my, mw * 0.5);
        mg.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
        mg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = mg;
        ctx.fillRect(mx - mw * 0.5, my - 60, mw, 120);
      }

      // 5. Daylight Mekong River Reflection
      const waterGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      if (preset === 'day3' || tox > 0.75) {
        waterGrad.addColorStop(0, '#fca5a5');
        waterGrad.addColorStop(0.45, '#ef4444');
        waterGrad.addColorStop(1, '#991b1b');
      } else if (preset === 'day2' || tox > 0.4) {
        waterGrad.addColorStop(0, '#fde68a');
        waterGrad.addColorStop(0.45, '#d97706');
        waterGrad.addColorStop(1, '#92400e');
      } else {
        waterGrad.addColorStop(0, '#7dd3fc');
        waterGrad.addColorStop(0.45, '#38bdf8');
        waterGrad.addColorStop(1, '#0284c7');
      }
      ctx.fillStyle = waterGrad;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // Subtle Mekong Long-tail Boat Silhouette on Day 1 / Lobby
      if (preset === 'day1' || preset === 'lobby') {
        const boatX = ((w * 0.22 + t * 8) % (w * 1.15)) - w * 0.08;
        const boatY = horizonY + h * 0.045 + Math.sin(t * 1.8) * 1.5;
        ctx.save();
        ctx.translate(boatX, boatY);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.beginPath();
        ctx.moveTo(-36, 0);
        ctx.quadraticCurveTo(0, 7, 40, -1);
        ctx.lineTo(48, -7);
        ctx.lineTo(32, -2);
        ctx.lineTo(-26, -2);
        ctx.lineTo(-42, -6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // 6. Sunlit Water Shimmer Bands
      for (let i = 0; i < 34; i++) {
        const ratio = i / 34;
        const y = horizonY + 4 + ratio * ratio * (h - horizonY - 8);
        const waveX = Math.sin(t * 0.85 + i * 0.65) * (24 + ratio * 34);
        const lineW = (0.1 + ratio * 0.42) * w;
        const alpha = 0.14 + (1 - ratio) * 0.25;
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.fillRect(glowX - lineW * 0.5 + waveX, y, lineW, 1.4 + ratio * 2.4);
      }

      // 7. Sunbeams / Rising Arsenic Particles
      for (const p of particles) {
        if (!prefersReducedMotion) {
          p.y -= p.speedY * 0.016;
          p.x += Math.sin(t * 0.9 + p.phase) * 0.00025 + p.drift * 0.016;
          if (p.y < 0) {
            p.y = 1;
            p.x = Math.random();
          }
          if (p.x < 0) p.x = 1;
          if (p.x > 1) p.x = 0;
        }
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, p.r, 0, Math.PI * 2);
        if (tox > 0.55 || preset === 'day3') {
          ctx.fillStyle = `rgba(185, 28, 28, ${0.22 + tox * 0.3})`;
        } else if (tox > 0.25 || preset === 'day2') {
          ctx.fillStyle = `rgba(180, 83, 9, ${0.2 + tox * 0.25})`;
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        }
        ctx.fill();
      }

      if (!prefersReducedMotion) {
        animId = requestAnimationFrame(draw);
      }
    };

    animId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [preset, arsenicLevel]);

  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" aria-hidden="true" />;
};
