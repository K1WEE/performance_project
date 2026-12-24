import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { AdBreakCueSettings, AdBreakRuntimeState, AdDrop, AdDropObject, AdScreenBody } from '@shared/types';
import {
  AD_LANDED_LINGER_MS,
  AD_PLACEHOLDER_COLORS,
  adDropPosition,
  adObjectHeightNorm,
  formatAdTime,
} from '@shared/adBreak';
import { getSocket } from '../lib/socket';

/** Built-in look when no background image is set: loud "commercial break" stripes */
const BUILTIN_AD_BG =
  'repeating-conic-gradient(from 0deg at 50% 60%, #ffd400 0deg 12deg, #ff9d00 12deg 24deg), #ffd400';

/** The object picture: uploaded image, or a coloured placeholder with its name */
export const AdObjectVisual: React.FC<{ obj: AdDropObject; index: number; className?: string }> = ({
  obj,
  index,
  className = '',
}) => {
  if (obj.src) {
    return <img src={obj.src} alt={obj.label} draggable={false} className={`block w-full h-auto select-none ${className}`} />;
  }
  const color = AD_PLACEHOLDER_COLORS[index % AD_PLACEHOLDER_COLORS.length];
  return (
    <div
      className={`w-full aspect-square rounded-[22%] border-white border-solid flex items-center justify-center text-center text-white font-display font-bold leading-tight shadow-lg ${className}`}
      style={{ backgroundColor: color, borderWidth: '0.35em', fontSize: '0.8em', padding: '0.3em' }}
    >
      {obj.label || index + 1}
    </div>
  );
};

interface LiveDrop {
  drop: AdDrop;
  /** performance.now() when it starts to fall */
  startAt: number;
  el: HTMLDivElement;
  spinEl: HTMLDivElement;
  state: 'falling' | 'landed' | 'caught';
  /** performance.now() of landing / catching */
  doneAt: number;
}

interface AdBreakLayerProps {
  /** Already normalized (normalizeAdBreakConfig) */
  config: AdBreakCueSettings;
  /** Live progress (program output). null = still preview with sample objects */
  runtime: AdBreakRuntimeState | null;
  /** Clicking a falling object counts as a catch (Operator monitor, for when the camera fails) */
  clickToCatch?: boolean;
  className?: string;
}

/**
 * Full-screen fake ad: background, objects falling from the top (sent by the server as the
 * audience taps), a yellow progress bar along the bottom that runs once, and an X at the top
 * right when it is over. Falling objects are moved straight in the DOM every animation frame.
 */
export const AdBreakLayer: React.FC<AdBreakLayerProps> = ({ config, runtime, clickToCatch = false, className = '' }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const dropsRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const configRef = useRef(config);
  configRef.current = config;
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;
  const liveRef = useRef(new Map<string, LiveDrop>());
  const bodiesRef = useRef<{ bodies: AdScreenBody[]; at: number }>({ bodies: [], at: 0 });
  /** performance.now() at which the ad started, as best we know it */
  const anchorRef = useRef<{ runId: string; startAt: number } | null>(null);

  const runId = runtime?.runId ?? null;
  const ended = runtime?.phase === 'ended';

  // Keep the bar clock in step with the server (re-anchor on a new run or a drift > 400ms)
  useEffect(() => {
    if (!runtime) {
      anchorRef.current = null;
      return;
    }
    const startAt = performance.now() - runtime.elapsedMs;
    const a = anchorRef.current;
    if (!a || a.runId !== runtime.runId || Math.abs(a.startAt - startAt) > 400) {
      anchorRef.current = { runId: runtime.runId, startAt };
    }
  }, [runtime?.runId, runtime?.elapsedMs]);

  // A new run (or leaving the live view) clears every falling object
  useEffect(() => {
    const live = liveRef.current;
    for (const d of live.values()) d.el.remove();
    live.clear();
  }, [runId]);

  // Objects released by the server, and catches
  useEffect(() => {
    if (!runId) return;
    const socket = getSocket();

    const onDrops = (payload: { runId: string; drops: AdDrop[] }) => {
      const container = dropsRef.current;
      if (!container || payload.runId !== runId) return;
      const now = performance.now();
      for (const drop of payload.drops ?? []) {
        if (liveRef.current.has(drop.id)) continue;
        const cfg = configRef.current;
        const obj = cfg.objects[drop.objectIndex] ?? cfg.objects[0];
        if (!obj) continue;
        const el = document.createElement('div');
        el.className = 'ad-drop absolute left-0 top-0 will-change-transform';
        el.style.width = `${obj.widthPercent}%`;
        el.dataset.dropId = drop.id;
        const spinEl = document.createElement('div');
        spinEl.className = 'ad-drop-spin w-full';
        spinEl.style.fontSize = `${obj.widthPercent * 0.22}cqw`;
        if (obj.src) {
          const img = document.createElement('img');
          img.src = obj.src;
          img.alt = obj.label;
          img.draggable = false;
          img.className = 'block w-full h-auto select-none pointer-events-none';
          spinEl.appendChild(img);
        } else {
          const ph = document.createElement('div');
          ph.className =
            'w-full aspect-square rounded-[22%] border-white border-solid flex items-center justify-center text-center text-white font-display font-bold leading-tight shadow-lg pointer-events-none';
          ph.style.cssText += `background:${AD_PLACEHOLDER_COLORS[drop.objectIndex % AD_PLACEHOLDER_COLORS.length]};border-width:0.35em;padding:0.3em;`;
          ph.textContent = obj.label || String(drop.objectIndex + 1);
          spinEl.appendChild(ph);
        }
        el.appendChild(spinEl);
        el.style.transform = 'translate(-200%, -200%)';
        container.appendChild(el);
        liveRef.current.set(drop.id, {
          drop,
          startAt: now + drop.delayMs,
          el,
          spinEl,
          state: 'falling',
          doneAt: 0,
        });
      }
    };

    const onCaught = (payload: { runId: string; dropId: string }) => {
      if (payload.runId !== runId) return;
      const d = liveRef.current.get(payload.dropId);
      if (!d || d.state === 'caught') return;
      d.state = 'caught';
      d.doneAt = performance.now();
      d.el.classList.add('ad-drop-caught');
      const plus = document.createElement('div');
      plus.className = 'ad-plus';
      plus.textContent = '+1';
      d.el.appendChild(plus);
    };

    socket.on('ad:drops', onDrops);
    socket.on('ad:caught', onCaught);
    return () => {
      socket.off('ad:drops', onDrops);
      socket.off('ad:caught', onCaught);
    };
  }, [runId]);

  // Detected bodies (only sent while the outline is switched on)
  useEffect(() => {
    if (!runId || !config.showBodyOutline) return;
    const socket = getSocket();
    const onBodies = (payload: { bodies: AdScreenBody[] }) => {
      bodiesRef.current = { bodies: Array.isArray(payload.bodies) ? payload.bodies : [], at: performance.now() };
    };
    socket.on('ad:bodies', onBodies);
    return () => {
      socket.off('ad:bodies', onBodies);
    };
  }, [runId, config.showBodyOutline]);

  // Animation loop: falling objects, progress bar, timer, body outline
  useEffect(() => {
    let raf = 0;
    const tick = (now: number) => {
      const cfg = configRef.current;
      const rt = runtimeRef.current;
      const root = rootRef.current;
      const w = root?.clientWidth ?? 0;
      const h = root?.clientHeight ?? 0;

      // Bar + timer
      let progress = 0.42;
      let leftSec = cfg.durationSec * (1 - progress);
      if (rt) {
        const anchor = anchorRef.current;
        const elapsed = anchor ? now - anchor.startAt : rt.elapsedMs;
        progress = rt.phase === 'ended' ? 1 : Math.max(0, Math.min(1, elapsed / (rt.durationSec * 1000)));
        leftSec = rt.durationSec * (1 - progress);
      }
      if (barRef.current) barRef.current.style.transform = `scaleX(${progress})`;
      if (timeRef.current) {
        const text = formatAdTime(leftSec);
        if (timeRef.current.textContent !== text) timeRef.current.textContent = text;
      }

      // Falling objects
      for (const [id, d] of liveRef.current) {
        const obj = cfg.objects[d.drop.objectIndex] ?? cfg.objects[0];
        const widthPercent = obj?.widthPercent ?? 9;
        if (d.state === 'caught') {
          if (now - d.doneAt > 650) {
            d.el.remove();
            liveRef.current.delete(id);
          }
          continue;
        }
        const t = now - d.startAt;
        if (t < 0) continue;
        const pos = adDropPosition(d.drop, t, widthPercent, cfg.groundY);
        if (d.state === 'falling' && pos.landed) {
          d.state = 'landed';
          d.doneAt = now;
          d.el.classList.add('ad-drop-landed');
          const miss = document.createElement('div');
          miss.className = 'ad-miss';
          miss.textContent = 'พลาด!';
          d.el.appendChild(miss);
        }
        if (d.state === 'landed' && now - d.doneAt > AD_LANDED_LINGER_MS) {
          d.el.remove();
          liveRef.current.delete(id);
          continue;
        }
        const halfH = (adObjectHeightNorm(widthPercent) / 2) * h;
        const px = pos.x * w - ((widthPercent / 100) * w) / 2;
        const py = pos.y * h - halfH;
        d.el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
        if (d.state === 'falling') {
          d.spinEl.style.transform = `rotate(${((t / 1000) * d.drop.spinDegPerSec) % 360}deg)`;
        }
      }

      // Body outline (rehearsal aid)
      const canvas = canvasRef.current;
      if (canvas) {
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);
          const { bodies, at } = bodiesRef.current;
          if (now - at < 800) {
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.9)';
            ctx.fillStyle = 'rgba(34, 211, 238, 0.9)';
            ctx.lineWidth = Math.max(3, w * 0.004);
            ctx.lineCap = 'round';
            for (const body of bodies) {
              for (const [a, b] of body.bones ?? []) {
                ctx.beginPath();
                ctx.moveTo(a.x * w, a.y * h);
                ctx.lineTo(b.x * w, b.y * h);
                ctx.stroke();
              }
              for (const p of body.points ?? []) {
                ctx.beginPath();
                ctx.arc(p.x * w, p.y * h, Math.max(3, w * 0.004), 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }
        }
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const handleDropsClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!clickToCatch || !runId) return;
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-drop-id]');
    const dropId = target?.dataset.dropId;
    if (dropId) getSocket().emit('ad:catch', { runId, dropIds: [dropId] });
  };

  const closeAd = (e: React.MouseEvent) => {
    e.stopPropagation();
    getSocket().emit('ad:close');
  };

  // Still preview: a few sample objects frozen mid-air
  const samples = runtime
    ? []
    : config.objects.slice(0, 4).map((obj, i) => ({
        obj,
        i,
        x: 0.2 + i * 0.2,
        y: 0.18 + ((i * 37) % 50) / 100,
        rot: (i % 2 ? -1 : 1) * (10 + i * 12),
      }));

  return (
    <div
      ref={rootRef}
      className={`absolute inset-0 overflow-hidden select-none ${className}`}
      style={{ containerType: 'size' }}
    >
      {/* Background */}
      <div className="absolute inset-0" style={config.backgroundSrc ? { background: '#000' } : { background: BUILTIN_AD_BG }}>
        {config.backgroundSrc && (
          <img src={config.backgroundSrc} alt="" className="w-full h-full object-cover" draggable={false} />
        )}
      </div>

      {/* Ground line where missed objects land */}
      <div
        className="absolute inset-x-0 bottom-0 bg-gradient-to-b from-black/0 to-black/25 pointer-events-none"
        style={{ top: `${config.groundY * 100}%` }}
      />

      {config.showBodyOutline && <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none z-[2]" />}

      {/* Falling objects */}
      <div
        ref={dropsRef}
        onClick={handleDropsClick}
        className={`absolute inset-0 z-[3] ${clickToCatch ? 'cursor-crosshair' : 'pointer-events-none'}`}
      >
        {samples.map(({ obj, i, x, y, rot }) => (
          <div
            key={obj.id}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${obj.widthPercent}%`, fontSize: `${obj.widthPercent * 0.22}cqw` }}
          >
            <div style={{ transform: `rotate(${rot}deg)` }}>
              <AdObjectVisual obj={obj} index={i} />
            </div>
          </div>
        ))}
      </div>

      {/* Ad badge + time left (bottom left, like a video ad) */}
      <div className="absolute left-[1.6cqw] bottom-[3.2cqh] z-[5] flex items-center gap-[0.8cqw] pointer-events-none">
        <span className="rounded-[0.4cqw] bg-[#ffcc00] text-black font-display font-bold px-[0.8cqw] py-[0.25cqw] text-[1.5cqw] leading-tight shadow">
          {config.adLabel || 'Ad'}
        </span>
        <span className="rounded-[0.4cqw] bg-black/70 text-white font-mono font-bold px-[0.8cqw] py-[0.25cqw] text-[1.5cqw] leading-tight tabular-nums">
          <span ref={timeRef}>{formatAdTime(config.durationSec)}</span>
        </span>
      </div>

      {/* Score */}
      {config.showScore && (
        <div className="absolute left-1/2 -translate-x-1/2 top-[2.4cqh] z-[5] flex items-center gap-[1cqw] pointer-events-none font-display font-bold text-[1.7cqw] leading-tight">
          <span className="rounded-full bg-emerald-500 text-white px-[1.2cqw] py-[0.35cqw] shadow-lg border-[0.15cqw] border-white">
            รับได้ <span className="tabular-nums">{runtime?.caught ?? 0}</span>
          </span>
          <span className="rounded-full bg-rose-500 text-white px-[1.2cqw] py-[0.35cqw] shadow-lg border-[0.15cqw] border-white">
            พลาด <span className="tabular-nums">{runtime?.missed ?? 0}</span>
          </span>
        </div>
      )}

      {/* Yellow progress bar along the bottom edge, runs once */}
      <div className="absolute inset-x-0 bottom-0 z-[5] h-[1.1cqh] min-h-[4px] bg-white/35 pointer-events-none">
        <div ref={barRef} className="h-full w-full origin-left bg-[#ffcc00]" style={{ transform: 'scaleX(0)' }} />
      </div>

      {/* Close (X) once the ad is over */}
      {ended && (
        <button
          type="button"
          onClick={closeAd}
          aria-label="ปิดโฆษณา"
          className="ad-close absolute right-[1.6cqw] top-[2.4cqh] z-[6] w-[4.2cqw] h-[4.2cqw] min-w-[28px] min-h-[28px] rounded-full bg-black/75 border-[0.2cqw] border-white text-white flex items-center justify-center shadow-xl hover:bg-black"
        >
          <X className="w-[60%] h-[60%]" strokeWidth={3} aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
