import React, { useEffect, useRef } from 'react';
import type { WhackMoleCueSettings, WhackMoleRuntimeState, WhackMoleShadow } from '@shared/types';
import { EMPTY_HOLE_VIEW, MOLE_HOLE_COUNT, moleHoleCenter, sanitizeShadows, stageHoleView } from '@shared/whackMole';
import { getSocket } from '../lib/socket';
import { moleElapsed, useMoleSecondsLeft } from '../lib/moleTracking';
import { MOLE_HOLE_ANCHOR, MOLE_HOLE_WIDTH_SHARE, MoleHole } from './MoleHole';

const BUILTIN_GRASS =
  'radial-gradient(circle at 50% 45%, rgba(255,255,255,0.22), rgba(0,0,0,0.12) 80%), repeating-linear-gradient(90deg, #6cbf4b 0 10%, #5fb042 10% 20%)';

/** 1% of the screen width on a 16:9 screen, smaller on other shapes so the holes never collide */
const u = (n: number) => `min(${n}cqw, ${(n * 16) / 9}cqh)`;

const SAMPLE_HOLES = [1, 5, 6];
/** Shadows disappear this long after the camera last saw anybody */
const SHADOW_STALE_MS = 500;

interface WhackMoleLayerProps {
  /** Already normalized (normalizeWhackMoleConfig) */
  config: WhackMoleCueSettings;
  /** Live progress (program output). null = still preview with sample moles */
  runtime: WhackMoleRuntimeState | null;
  /** Set on the Operator monitor: clicking a hole whacks it */
  onHole?: (hole: number) => void;
  className?: string;
}

/** Hole or mole under a click. Taller than the stomp area: it includes the mole sticking out. */
function clickedHole(x: number, y: number): number | null {
  for (let hole = 0; hole < MOLE_HOLE_COUNT; hole++) {
    const c = moleHoleCenter(hole);
    if (Math.abs(x - c.x) <= 0.1 && y - c.y >= -0.19 && y - c.y <= 0.075) return hole;
  }
  return null;
}

/** Full floor screen of the whack-a-mole game: nine holes, people's shadows, countdown and score */
export const WhackMoleLayer: React.FC<WhackMoleLayerProps> = ({ config, runtime, onHole, className = '' }) => {
  const secondsLeft = useMoleSecondsLeft(runtime);
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;
  const score = runtime ? runtime.whackedByOperator + runtime.whackedByBody : 0;
  const drawingWidth = config.holeSizePercent / MOLE_HOLE_WIDTH_SHARE;

  const viewOf = (hole: number) => {
    const rt = runtimeRef.current;
    if (rt) return stageHoleView(rt, hole, moleElapsed(rt));
    return SAMPLE_HOLES.includes(hole) ? { rise: 1, hit: hole === 6, timeLeft: hole === 6 ? 0 : 0.7, swing: null } : EMPTY_HOLE_VIEW;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onHole) return;
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const hole = clickedHole((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
    if (hole !== null) onHole(hole);
  };

  return (
    <div
      onMouseDown={handleMouseDown}
      className={`absolute inset-0 overflow-hidden select-none font-display ${onHole ? 'cursor-crosshair' : 'pointer-events-none'} ${className}`}
      style={{
        containerType: 'size',
        background: config.backgroundSrc ? `#000 url("${config.backgroundSrc}") center / cover no-repeat` : BUILTIN_GRASS,
      }}
    >
      {Array.from({ length: MOLE_HOLE_COUNT }, (_, hole) => {
        const c = moleHoleCenter(hole);
        return (
          <div
            key={hole}
            className="absolute"
            style={{
              left: `${c.x * 100}%`,
              top: `${c.y * 100}%`,
              width: u(drawingWidth),
              height: u(drawingWidth),
              transform: `translate(${-MOLE_HOLE_ANCHOR.x * 100}%, ${-MOLE_HOLE_ANCHOR.y * 100}%)`,
            }}
          >
            <MoleHole getView={() => viewOf(hole)} moleSrc={config.moleSrc} moleHitSrc={config.moleHitSrc} className="w-full h-full" />
          </div>
        );
      })}

      {config.showShadow && <ShadowCanvas live={runtime !== null} sizePercent={config.shadowSizePercent} />}

      {/* Title / time / score strip along the top */}
      <div
        className="absolute left-1/2 -translate-x-1/2 z-[3] flex items-center whitespace-nowrap rounded-full bg-black/70 text-white font-bold"
        style={{ top: '1.6cqh', gap: u(1.6), padding: `${u(0.35)} ${u(2)}`, fontSize: u(2.2) }}
      >
        <span className="text-[#ffe14d]">{config.title}</span>
        <span className="tabular-nums">
          {runtime?.phase === 'prep' ? 'เริ่มใน' : 'เหลือ'} {runtime ? secondsLeft : config.playSec} วิ
        </span>
        <span className="tabular-nums text-emerald-300">ทุบได้ {score}</span>
      </div>

      {runtime?.phase === 'prep' && (
        <div className="absolute inset-0 z-[4] flex flex-col items-center justify-center text-center text-white font-bold [text-shadow:0_0.15em_0.35em_rgba(0,0,0,0.75)]">
          <div style={{ fontSize: u(4) }}>เตรียมตัว!</div>
          <div key={secondsLeft} className="mole-count leading-none tabular-nums text-[#ffe14d]" style={{ fontSize: u(16) }}>
            {secondsLeft > 0 ? secondsLeft : 'เริ่ม!'}
          </div>
          <div style={{ fontSize: u(2.4) }}>ตุ่นโผล่หลุมไหน เดินไปเหยียบให้ทัน</div>
        </div>
      )}

      {runtime?.phase === 'ended' && (
        <div className="absolute inset-0 z-[4] flex flex-col items-center justify-center text-center text-white font-bold bg-black/55">
          <div style={{ fontSize: u(4.5) }}>หมดเวลา!</div>
          <div className="mole-count leading-none tabular-nums text-[#ffe14d]" style={{ fontSize: u(14) }}>
            {score}
          </div>
          <div style={{ fontSize: u(2.6) }}>
            ทุบได้ {score} ตัว • หนีไปได้ {runtime.missed} ตัว
          </div>
        </div>
      )}
    </div>
  );
};

/** Soft shadow on the floor under every person the camera sees */
const ShadowCanvas: React.FC<{ live: boolean; sizePercent: number }> = ({ live, sizePercent }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sizeRef = useRef(sizePercent);
  sizeRef.current = sizePercent;

  useEffect(() => {
    let target: WhackMoleShadow[] = live ? [] : [{ feet: [{ x: 0.62, y: 0.7 }, { x: 0.67, y: 0.73 }] }];
    let lastSeenAt = performance.now();
    // One eased shadow per person: x/y = middle of the feet, dx/dy = half the step between them
    let shadows: Array<{ x: number; y: number; dx: number; dy: number; alpha: number }> = [];

    const onShadows = (payload: { people?: unknown }) => {
      target = sanitizeShadows(payload?.people);
      lastSeenAt = performance.now();
    };
    const socket = getSocket();
    if (live) socket.on('mole:shadows', onShadows);

    let raf = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (live && now - lastSeenAt > SHADOW_STALE_MS) target = [];

      // Carry on the nearest existing shadow, so it glides instead of jumping between people
      const pool = shadows.slice();
      const next: typeof shadows = [];
      for (const { feet } of target) {
        const a = feet[0];
        const b = feet[1] ?? a;
        const [l, r] = a.x <= b.x ? [a, b] : [b, a];
        const goal = { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2, dx: (r.x - l.x) / 2, dy: (r.y - l.y) / 2 };
        let best = -1;
        let bestDist = 0.35;
        pool.forEach((s, i) => {
          const dist = Math.hypot(s.x - goal.x, s.y - goal.y);
          if (dist < bestDist) {
            best = i;
            bestDist = dist;
          }
        });
        const from = best >= 0 ? pool.splice(best, 1)[0] : { ...goal, alpha: 0 };
        const k = 0.35;
        next.push({
          x: from.x + (goal.x - from.x) * k,
          y: from.y + (goal.y - from.y) * k,
          dx: from.dx + (goal.dx - from.dx) * k,
          dy: from.dy + (goal.dy - from.dy) * k,
          alpha: Math.min(1, from.alpha + 0.12),
        });
      }
      for (const s of pool) if (s.alpha > 0.08) next.push({ ...s, alpha: s.alpha - 0.08 });
      shadows = next;

      ctx.clearRect(0, 0, w, h);
      const size = (sizeRef.current / 100) * w;
      for (const s of shadows) {
        const cx = s.x * w;
        const cy = s.y * h;
        const dx = s.dx * w;
        const dy = s.dy * h;
        blob(ctx, cx, cy, size / 2 + Math.hypot(dx, dy), size * 0.36, Math.atan2(dy, dx), 0.55 * s.alpha);
        for (const side of [-1, 1]) blob(ctx, cx + dx * side, cy + dy * side, size * 0.2, size * 0.26, 0, 0.6 * s.alpha);
        // Thin light edge keeps it visible on dark backgrounds
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.35 * s.alpha})`;
        ctx.lineWidth = Math.max(1, w * 0.0015);
        ctx.beginPath();
        ctx.ellipse(cx, cy, size / 2 + Math.hypot(dx, dy), size * 0.36, Math.atan2(dy, dx), 0, Math.PI * 2);
        ctx.stroke();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      socket.off('mole:shadows', onShadows);
    };
  }, [live]);

  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full z-[2] pointer-events-none" />;
};

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, angle: number, alpha: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, `rgba(0, 0, 0, ${alpha})`);
  g.addColorStop(0.6, `rgba(0, 0, 0, ${alpha * 0.75})`);
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
