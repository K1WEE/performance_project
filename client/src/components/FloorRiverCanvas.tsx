import React, { useEffect, useRef } from 'react';
import type { FloorCueSettings, FloorRiverLayout, TrackingPointer } from '@shared/types';

interface FloorRiverCanvasProps {
  floorSettings: FloorCueSettings;
  layout: FloorRiverLayout;
  pointers: TrackingPointer[];
  forceCatchEvent: { x: number; y: number; timestamp: number } | null;
  onFishCaught: (payload: { x: number; y: number; source: string }) => void;
}

interface Fish {
  id: number;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  vx: number;
  vy: number;
  size: number;
  phase: number;
  hue: number;
  scaredTimer: number;
  respawnTimer: number;
}

interface Ripple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
  lineWidth: number;
}

interface SplashParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  radius: number;
  color: string;
}

interface FloatingBadge {
  x: number;
  y: number;
  text: string;
  life: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(c1: [number, number, number], c2: [number, number, number], t: number): string {
  const r = Math.round(lerp(c1[0], c2[0], t));
  const g = Math.round(lerp(c1[1], c2[1], t));
  const b = Math.round(lerp(c1[2], c2[2], t));
  return `rgb(${r},${g},${b})`;
}

export const FloorRiverCanvas: React.FC<FloorRiverCanvasProps> = ({
  floorSettings,
  layout,
  pointers,
  forceCatchEvent,
  onFishCaught,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ floorSettings, layout, pointers, onFishCaught });
  propsRef.current = { floorSettings, layout, pointers, onFishCaught };

  const fishesRef = useRef<Fish[]>([]);
  const ripplesRef = useRef<Ripple[]>([]);
  const particlesRef = useRef<SplashParticle[]>([]);
  const badgesRef = useRef<FloatingBadge[]>([]);
  const lastCatchTimeRef = useRef<number>(0);
  const lastRippleSpawnRef = useRef<Map<string, number>>(new Map());
  const nextFishIdRef = useRef(1);
  const lastHandledForceCatchRef = useRef<number>(0);

  // Spawn splash + catch effect helper
  const triggerCatchEffect = (
    fish: Fish,
    w: number,
    h: number,
    source: string
  ) => {
    const fx = fish.x * w;
    const fy = fish.y * h;

    // Expanding golden-cyan shockwave ripples
    ripplesRef.current.push(
      { x: fx, y: fy, radius: 12, maxRadius: 170, alpha: 0.95, color: '#38bdf8', lineWidth: 5 },
      { x: fx, y: fy, radius: 4, maxRadius: 115, alpha: 1, color: '#facc15', lineWidth: 3.5 }
    );

    // Water splash droplets
    for (let i = 0; i < 28; i++) {
      const ang = (Math.PI * 2 * i) / 28 + Math.random() * 0.25;
      const spd = 2.2 + Math.random() * 5.8;
      particlesRef.current.push({
        x: fx,
        y: fy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 1,
        maxLife: 0.7 + Math.random() * 0.45,
        radius: 2.5 + Math.random() * 4.5,
        color: i % 3 === 0 ? '#fde047' : '#7dd3fc',
      });
    }

    badgesRef.current.push({
      x: fx,
      y: fy,
      text: '+1 FISH!',
      life: 1.4,
    });

    // Put fish into respawn cooldown
    fish.respawnTimer = 2.6;
    propsRef.current.onFishCaught({ x: fish.x, y: fish.y, source });
  };

  // Handle manual Operator Force Catch event
  useEffect(() => {
    if (!forceCatchEvent || forceCatchEvent.timestamp === lastHandledForceCatchRef.current) return;
    lastHandledForceCatchRef.current = forceCatchEvent.timestamp;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const alive = fishesRef.current.filter((f) => f.respawnTimer <= 0);
    if (alive.length === 0) return;

    // Pick fish closest to operator click point
    let best = alive[0];
    let bestDist = Infinity;
    for (const f of alive) {
      const d = Math.hypot(f.x - forceCatchEvent.x, f.y - forceCatchEvent.y);
      if (d < bestDist) {
        bestDist = d;
        best = f;
      }
    }
    triggerCatchEffect(best, canvas.width, canvas.height, 'manual');
  }, [forceCatchEvent]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let lastTime = performance.now();
    let smoothContam = propsRef.current.floorSettings.riverContamination;

    const bubbles = Array.from({ length: 42 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 2 + Math.random() * 6,
      speed: 0.04 + Math.random() * 0.09,
      phase: Math.random() * Math.PI * 2,
    }));

    const createFish = (riverLeft: number, riverWidth: number): Fish => ({
      id: nextFishIdRef.current++,
      x: riverLeft + riverWidth * (0.15 + Math.random() * 0.7),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.03,
      vy: 0.04 + Math.random() * 0.06,
      size: 16 + Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
      hue: 185 + Math.random() * 35,
      scaredTimer: 0,
      respawnTimer: 0,
    });

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const drawRiverPath = (
      ctx2: CanvasRenderingContext2D,
      w: number,
      h: number,
      leftNorm: number,
      widthNorm: number,
      t: number
    ) => {
      const steps = 28;
      ctx2.beginPath();
      for (let i = 0; i <= steps; i++) {
        const ny = i / steps;
        const bend = Math.sin(ny * Math.PI * 1.6 + 0.5) * 0.055 + Math.sin(t * 0.4 + ny * 3) * 0.006;
        const x = (leftNorm + bend) * w;
        const y = ny * h;
        if (i === 0) ctx2.moveTo(x, y);
        else ctx2.lineTo(x, y);
      }
      for (let i = steps; i >= 0; i--) {
        const ny = i / steps;
        const bend = Math.sin(ny * Math.PI * 1.6 + 0.5) * 0.055 + Math.cos(t * 0.35 + ny * 2.5) * 0.006;
        const x = (leftNorm + widthNorm + bend) * w;
        const y = ny * h;
        ctx2.lineTo(x, y);
      }
      ctx2.closePath();
    };

    const getRiverCenterAtY = (ny: number, leftNorm: number, widthNorm: number) => {
      const bend = Math.sin(ny * Math.PI * 1.6 + 0.5) * 0.055;
      return {
        minX: leftNorm + bend + 0.03,
        maxX: leftNorm + widthNorm + bend - 0.03,
      };
    };

    const drawFish = (ctx2: CanvasRenderingContext2D, f: Fish, w: number, h: number, t: number, tox: number) => {
      const px = f.x * w;
      const py = f.y * h;
      const angle = Math.atan2(f.vy, f.vx);
      const wiggle = Math.sin(t * (f.scaredTimer > 0 ? 18 : 8) + f.phase) * 0.25;

      ctx2.save();
      ctx2.translate(px, py);
      ctx2.rotate(angle);

      const s = f.size;

      // Underwater shadow
      ctx2.save();
      ctx2.translate(6, 9);
      ctx2.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx2.beginPath();
      ctx2.ellipse(0, 0, s * 1.15, s * 0.42, 0, 0, Math.PI * 2);
      ctx2.fill();
      ctx2.restore();

      // Tail fin
      ctx2.save();
      ctx2.translate(-s * 0.95, 0);
      ctx2.rotate(wiggle * 1.8);
      ctx2.fillStyle = tox > 0.7 ? 'rgba(248, 113, 113, 0.75)' : 'rgba(125, 211, 252, 0.8)';
      ctx2.beginPath();
      ctx2.moveTo(0, 0);
      ctx2.lineTo(-s * 0.75, -s * 0.45);
      ctx2.lineTo(-s * 0.55, 0);
      ctx2.lineTo(-s * 0.75, s * 0.45);
      ctx2.closePath();
      ctx2.fill();
      ctx2.restore();

      // Side fins
      ctx2.fillStyle = tox > 0.7 ? 'rgba(252, 165, 165, 0.55)' : 'rgba(186, 230, 253, 0.55)';
      ctx2.beginPath();
      ctx2.ellipse(s * 0.1, -s * 0.42, s * 0.38, s * 0.16, -0.5 + wiggle, 0, Math.PI * 2);
      ctx2.fill();
      ctx2.beginPath();
      ctx2.ellipse(s * 0.1, s * 0.42, s * 0.38, s * 0.16, 0.5 - wiggle, 0, Math.PI * 2);
      ctx2.fill();

      // Fish body gradient
      const bodyGrad = ctx2.createLinearGradient(-s, 0, s, 0);
      if (tox > 0.7) {
        bodyGrad.addColorStop(0, '#991b1b');
        bodyGrad.addColorStop(0.5, '#ef4444');
        bodyGrad.addColorStop(1, '#fecaca');
      } else if (tox > 0.4) {
        bodyGrad.addColorStop(0, '#854d0e');
        bodyGrad.addColorStop(0.5, '#eab308');
        bodyGrad.addColorStop(1, '#fef08a');
      } else {
        bodyGrad.addColorStop(0, `hsl(${f.hue}, 78%, 35%)`);
        bodyGrad.addColorStop(0.55, `hsl(${f.hue}, 88%, 62%)`);
        bodyGrad.addColorStop(1, '#f0f9ff');
      }

      ctx2.fillStyle = bodyGrad;
      ctx2.beginPath();
      ctx2.ellipse(0, 0, s * 1.15, s * 0.44, 0, 0, Math.PI * 2);
      ctx2.fill();

      // Glowing outline during active fishing mode so performer sees targets clearly on stage
      if (propsRef.current.floorSettings.fishingActive) {
        ctx2.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        ctx2.lineWidth = 2;
        ctx2.stroke();
      }

      // Eyes
      ctx2.fillStyle = '#020617';
      ctx2.beginPath();
      ctx2.arc(s * 0.65, -s * 0.16, s * 0.09, 0, Math.PI * 2);
      ctx2.arc(s * 0.65, s * 0.16, s * 0.09, 0, Math.PI * 2);
      ctx2.fill();

      ctx2.restore();
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) * 0.001);
      lastTime = now;
      const t = now * 0.001;

      const { floorSettings: cfg, layout: lay, pointers: ptrs } = propsRef.current;
      const w = canvas.width;
      const h = canvas.height;

      // Smoothly transition contamination level
      smoothContam += (cfg.riverContamination - smoothContam) * Math.min(1, dt * 1.8);
      const tox = Math.max(0, Math.min(1, smoothContam / 100));

      const leftNorm = lay.leftPercent / 100;
      const widthNorm = lay.widthPercent / 100;

      // Sync fish count
      while (fishesRef.current.length < cfg.fishCount) {
        fishesRef.current.push(createFish(leftNorm, widthNorm));
      }
      if (fishesRef.current.length > cfg.fishCount) {
        fishesRef.current.length = cfg.fishCount;
      }

      // 1. Bright Daylight Sandy/Limestone Riverbank (where performer stands on the right)
      const bankGrad = ctx.createLinearGradient(0, 0, w, 0);
      bankGrad.addColorStop(0, '#e2e8f0');
      bankGrad.addColorStop(0.55, '#eef2f6');
      bankGrad.addColorStop(1, '#f8fafc');
      ctx.fillStyle = bankGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle bank pebble texture
      ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
      for (let i = 0; i < 24; i++) {
        const bx = ((i * 197) % w);
        const by = ((i * 313) % h);
        ctx.beginPath();
        ctx.arc(bx, by, 18 + (i % 4) * 10, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. River Body & Clipped Water Effects
      ctx.save();
      drawRiverPath(ctx, w, h, leftNorm, widthNorm, t);

      // Outer shoreline glow
      ctx.shadowColor =
        tox > 0.65
          ? 'rgba(220, 38, 38, 0.38)'
          : tox > 0.35
          ? 'rgba(217, 119, 6, 0.32)'
          : 'rgba(2, 132, 199, 0.35)';
      ctx.shadowBlur = 28;

      // Bright Daylight Water Colors: Clean Sky-Teal -> Murky Amber -> Toxic Crimson
      let deepColor: string;
      let midColor: string;
      let foamColor: string;
      if (tox < 0.5) {
        const k = tox * 2;
        deepColor = lerpColor([14, 116, 144], [146, 64, 14], k);
        midColor = lerpColor([56, 189, 248], [217, 119, 6], k);
        foamColor = lerpColor([255, 255, 255], [254, 240, 138], k);
      } else {
        const k = (tox - 0.5) * 2;
        deepColor = lerpColor([146, 64, 14], [127, 29, 29], k);
        midColor = lerpColor([217, 119, 6], [220, 38, 38], k);
        foamColor = lerpColor([254, 240, 138], [254, 202, 202], k);
      }

      const riverGrad = ctx.createLinearGradient(leftNorm * w, 0, (leftNorm + widthNorm) * w, 0);
      riverGrad.addColorStop(0, deepColor);
      riverGrad.addColorStop(0.5, midColor);
      riverGrad.addColorStop(1, deepColor);
      ctx.fillStyle = riverGrad;
      ctx.fill();
      ctx.shadowBlur = 0;

      // Clip interior of river
      ctx.clip();

      // Flowing water current streaks
      ctx.strokeStyle = foamColor;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 18; i++) {
        const lane = (i + 0.5) / 18;
        const speed = (0.14 + (i % 5) * 0.04) * lay.flowSpeed;
        const offsetY = ((t * speed + i * 0.29) % 1.3) - 0.15;
        const bounds = getRiverCenterAtY(Math.max(0, Math.min(1, offsetY)), leftNorm, widthNorm);
        const x = lerp(bounds.minX, bounds.maxX, lane) * w;
        const y = offsetY * h;
        const len = 55 + (i % 4) * 35;

        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + Math.sin(t * 2 + i) * 14, y + len * 0.5, x, y + len);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Toxic arsenic bubbles (appear prominently when contamination > 25%)
      if (tox > 0.2) {
        for (const b of bubbles) {
          b.y += b.speed * lay.flowSpeed * dt;
          if (b.y > 1.05) {
            b.y = -0.05;
            b.x = Math.random();
          }
          const bounds = getRiverCenterAtY(Math.max(0, Math.min(1, b.y)), leftNorm, widthNorm);
          const bx = lerp(bounds.minX, bounds.maxX, b.x) * w;
          const by = b.y * h;
          const pulse = 0.75 + Math.sin(t * 4 + b.phase) * 0.25;

          ctx.beginPath();
          ctx.arc(bx, by, b.r * pulse * (0.6 + tox * 0.9), 0, Math.PI * 2);
          ctx.strokeStyle =
            tox > 0.65
              ? `rgba(252, 165, 165, ${0.25 + tox * 0.4})`
              : `rgba(253, 224, 71, ${0.2 + tox * 0.35})`;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }

      // 3. Update & Draw Swimming Fish
      for (const f of fishesRef.current) {
        if (f.respawnTimer > 0) {
          f.respawnTimer -= dt;
          if (f.respawnTimer <= 0) {
            const bounds = getRiverCenterAtY(0.05, leftNorm, widthNorm);
            f.x = lerp(bounds.minX, bounds.maxX, Math.random());
            f.y = -0.06;
            f.vy = 0.05 + Math.random() * 0.05;
          }
          continue;
        }

        if (f.scaredTimer > 0) f.scaredTimer -= dt;

        // Gentle wandering + river flow
        f.vx += (Math.sin(t * 1.4 + f.phase) * 0.035 - f.vx) * dt * 1.5;
        const targetVy = (0.045 + (f.id % 4) * 0.014) * lay.flowSpeed;
        f.vy += (targetVy - f.vy) * dt * 1.4;

        // Check interaction with tracking pointers
        for (const ptr of ptrs) {
          const dist = Math.hypot(f.x - ptr.x, f.y - ptr.y);
          if (cfg.fishingActive && dist < lay.fishHitRadius) {
            if (now - lastCatchTimeRef.current > 550) {
              lastCatchTimeRef.current = now;
              triggerCatchEffect(f, w, h, ptr.source);
              break;
            }
          } else if (dist < 0.16 && dist > 0.001) {
            // Subtle scatter reaction when water is disturbed nearby
            const push = (0.16 - dist) * 0.9;
            f.vx += ((f.x - ptr.x) / dist) * push * dt * 2.2;
            f.vy += ((f.y - ptr.y) / dist) * push * dt * 2.2;
            f.scaredTimer = 0.6;
          }
        }

        if (f.respawnTimer > 0) continue;

        f.x += f.vx * dt;
        f.y += f.vy * dt;

        // Wrap vertically
        if (f.y > 1.08) {
          f.y = -0.08;
        } else if (f.y < -0.1) {
          f.y = 1.05;
        }

        // Keep inside river banks
        const bounds = getRiverCenterAtY(Math.max(0, Math.min(1, f.y)), leftNorm, widthNorm);
        if (f.x < bounds.minX) {
          f.x = bounds.minX;
          f.vx = Math.abs(f.vx) + 0.02;
        } else if (f.x > bounds.maxX) {
          f.x = bounds.maxX;
          f.vx = -Math.abs(f.vx) - 0.02;
        }

        drawFish(ctx, f, w, h, t, tox);
      }

      ctx.restore(); // unclip river

      // Draw crisp shoreline highlight edge
      ctx.save();
      drawRiverPath(ctx, w, h, leftNorm, widthNorm, t);
      ctx.strokeStyle =
        tox > 0.65
          ? 'rgba(248, 113, 113, 0.5)'
          : tox > 0.35
          ? 'rgba(250, 204, 21, 0.42)'
          : 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();

      // 4. Spawn & Draw Ripples from Active Tracking Pointers
      for (const ptr of ptrs) {
        const lastSpawn = lastRippleSpawnRef.current.get(ptr.id) ?? 0;
        if (now - lastSpawn > 140) {
          lastRippleSpawnRef.current.set(ptr.id, now);
          ripplesRef.current.push({
            x: ptr.x * w,
            y: ptr.y * h,
            radius: 10,
            maxRadius: cfg.fishingActive ? 95 : 75,
            alpha: 0.8,
            color: cfg.fishingActive ? '#facc15' : '#38bdf8',
            lineWidth: cfg.fishingActive ? 3 : 2,
          });
        }

        // Glowing target indicator on stage floor
        const px = ptr.x * w;
        const py = ptr.y * h;
        const glow = ctx.createRadialGradient(px, py, 2, px, py, cfg.fishingActive ? 48 : 34);
        if (cfg.fishingActive) {
          glow.addColorStop(0, 'rgba(250, 204, 21, 0.72)');
          glow.addColorStop(0.5, 'rgba(56, 189, 248, 0.32)');
          glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
        } else {
          glow.addColorStop(0, 'rgba(125, 211, 252, 0.55)');
          glow.addColorStop(1, 'rgba(125, 211, 252, 0)');
        }
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, cfg.fishingActive ? 48 : 34, 0, Math.PI * 2);
        ctx.fill();

        if (cfg.fishingActive) {
          // Subtle targeting reticle ring during fishing mini-game
          ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, 24 + Math.sin(t * 8) * 3, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Update ripples
      for (let i = ripplesRef.current.length - 1; i >= 0; i--) {
        const r = ripplesRef.current[i];
        r.radius += 115 * dt;
        r.alpha -= 1.05 * dt;
        if (r.alpha <= 0 || r.radius >= r.maxRadius) {
          ripplesRef.current.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.max(0, r.alpha);
        ctx.strokeStyle = r.color;
        ctx.lineWidth = r.lineWidth;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Update splash particles
      for (let i = particlesRef.current.length - 1; i >= 0; i--) {
        const p = particlesRef.current[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.94;
        p.vy *= 0.94;
        p.life -= dt / p.maxLife;
        if (p.life <= 0) {
          particlesRef.current.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * p.life, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Update floating catch badges
      for (let i = badgesRef.current.length - 1; i >= 0; i--) {
        const b = badgesRef.current[i];
        b.y -= 42 * dt;
        b.life -= dt;
        if (b.life <= 0) {
          badgesRef.current.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.min(1, b.life);
        ctx.font = '900 32px "Noto Sans Thai", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fde047';
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 10;
        ctx.fillText(b.text, b.x, b.y);
        ctx.restore();
      }

      // Subtle sunlit performer standing ring on the right riverbank
      const spotX = Math.min(0.86, leftNorm + widthNorm + 0.18) * w;
      const spotY = h * 0.52;
      const spot = ctx.createRadialGradient(spotX, spotY, 10, spotX, spotY, Math.min(w, h) * 0.22);
      spot.addColorStop(0, 'rgba(14, 165, 233, 0.2)');
      spot.addColorStop(0.7, 'rgba(14, 165, 233, 0.06)');
      spot.addColorStop(1, 'rgba(14, 165, 233, 0)');
      ctx.fillStyle = spot;
      ctx.beginPath();
      ctx.arc(spotX, spotY, Math.min(w, h) * 0.22, 0, Math.PI * 2);
      ctx.fill();

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />;
};
