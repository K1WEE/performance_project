import React, { useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { CampfireCueSettings, CampfireRuntimeState } from '@shared/types';
import {
  CAMPFIRE_STAGE_COUNT,
  biteShape,
  campfireHint,
  pileSlot,
  resolveFishStage,
} from '@shared/campfire';
import { BUILTIN_FISH_SRC, BUILTIN_WOOD_SRC } from '../lib/campfireArt';

/** One bite grows from nothing to full size over this long */
const BITE_ANIM_MS = 320;
/** Wood flying from its spot into the pile */
const WOOD_FLY = '0.85s';

const EMBERS = [
  { left: '38%', delay: '0s', drift: '-30%' },
  { left: '55%', delay: '0.5s', drift: '40%' },
  { left: '46%', delay: '1.1s', drift: '10%' },
  { left: '62%', delay: '0.8s', drift: '-20%' },
  { left: '32%', delay: '1.4s', drift: '25%' },
];

const SMOKE = [
  { left: '35%', delay: '0s', drift: '-10px' },
  { left: '55%', delay: '0.9s', drift: '14px' },
  { left: '70%', delay: '1.7s', drift: '-6px' },
];

/** The fire: an uploaded image (animated GIF/WebP works) or the built-in animated flame */
export const CampfireFlame: React.FC<{ src: string }> = ({ src }) => {
  // Unique gradient ids: several flames can be on one page (monitors, editor)
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  if (src) {
    return <img src={src} alt="" draggable={false} className="block w-full h-auto select-none cf-flicker-img" />;
  }
  return (
    <svg viewBox="0 0 100 130" className="block w-full h-auto overflow-visible" aria-hidden="true">
      <defs>
        <radialGradient id={`cf-outer-${uid}`} cx="50%" cy="80%" r="70%">
          <stop offset="0" stopColor="#ffb02e" />
          <stop offset="0.6" stopColor="#ff5a1f" />
          <stop offset="1" stopColor="#e0260b" />
        </radialGradient>
        <radialGradient id={`cf-mid-${uid}`} cx="50%" cy="85%" r="70%">
          <stop offset="0" stopColor="#fff1a8" />
          <stop offset="0.55" stopColor="#ffc93a" />
          <stop offset="1" stopColor="#ff8a1f" />
        </radialGradient>
      </defs>
      <path
        className="cf-flicker-a"
        d="M50 2 C58 26 88 48 88 84 C88 108 71 126 50 126 C29 126 12 108 12 84 C12 48 42 26 50 2 Z"
        fill={`url(#cf-outer-${uid})`}
        opacity="0.92"
      />
      <path
        className="cf-flicker-b"
        d="M50 30 C56 50 76 64 76 90 C76 108 64 120 50 120 C36 120 24 108 24 90 C24 64 44 50 50 30 Z"
        fill={`url(#cf-mid-${uid})`}
      />
      <path
        className="cf-flicker-a"
        d="M50 62 C54 76 66 84 66 100 C66 111 59 118 50 118 C41 118 34 111 34 100 C34 84 46 76 50 62 Z"
        fill="#fffbe6"
        opacity="0.95"
      />
    </svg>
  );
};

/** A wood piece: uploaded image or the built-in log */
export const CampfireWood: React.FC<{ src: string }> = ({ src }) => (
  <img src={src || BUILTIN_WOOD_SRC} alt="" draggable={false} className="block w-full h-auto select-none" />
);

/** The fish at one cooking stage, as a still image (editor thumbnails) */
export const CampfireFishStill: React.FC<{ stages: string[]; stage: number }> = ({ stages, stage }) => {
  const st = resolveFishStage(stages, stage, BUILTIN_FISH_SRC);
  return (
    <img
      src={st.src}
      alt=""
      draggable={false}
      className="block w-full h-auto select-none"
      style={st.filter === 'none' ? undefined : { filter: st.filter }}
    />
  );
};

const easeOutBack = (t: number) => {
  const c = 1.4;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

interface BittenFishProps {
  src: string;
  filter: string;
  bites: number;
  biteTotal: number;
  onReady: () => void;
}

/**
 * The cooked fish drawn on a canvas with round bites cut out of it. Each new bite grows in;
 * once every bite is taken the whole picture is gone.
 */
const BittenFish: React.FC<BittenFishProps> = ({ src, filter, bites, biteTotal, onReady }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const biteStartRef = useRef<number[]>([]);
  const rafRef = useRef(0);
  const [aspect, setAspect] = useState<number | null>(null);
  const propsRef = useRef({ filter, bites, biteTotal });
  propsRef.current = { filter, bites, biteTotal };

  const draw = () => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !img.naturalWidth) return false;
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (cw === 0 || ch === 0) return false;
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(cw * dpr);
    const ph = Math.round(ch * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const { filter: f, bites: n, biteTotal: total } = propsRef.current;

    // Same "contain" fit as the <img> stack underneath
    const scale = Math.min(cw / img.naturalWidth, ch / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    const x0 = (cw - dw) / 2;
    const y0 = (ch - dh) / 2;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, cw, ch);
    ctx.filter = f === 'none' ? 'none' : f;
    ctx.drawImage(img, x0, y0, dw, dh);
    ctx.filter = 'none';

    ctx.globalCompositeOperation = 'destination-out';
    const now = performance.now();
    let animating = false;
    for (let i = 0; i < n; i++) {
      const started = biteStartRef.current[i] ?? 0;
      const t = Math.min(1, (now - started) / BITE_ANIM_MS);
      if (t < 1) animating = true;
      const grow = Math.max(0, easeOutBack(t));
      for (const c of biteShape(i, total, dw, dh)) {
        ctx.beginPath();
        ctx.arc(x0 + c.x, y0 + c.y, c.r * grow, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    return animating;
  };

  const loop = () => {
    cancelAnimationFrame(rafRef.current);
    const step = () => {
      if (draw()) rafRef.current = requestAnimationFrame(step);
    };
    step();
  };

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setAspect(img.naturalHeight / img.naturalWidth);
      loop();
      onReady();
    };
    img.src = src;
    return () => {
      img.onload = null;
    };
  }, [src]);

  useEffect(() => {
    const starts = biteStartRef.current;
    if (bites < starts.length) starts.length = bites;
    const now = performance.now();
    for (let i = starts.length; i < bites; i++) starts.push(now);
    loop();
  }, [bites, biteTotal, filter]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => loop());
    ro.observe(canvas);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Crumbs fly off the inner edge of the newest bite (positions in % of the picture)
  const latest = bites - 1;
  let crumbAt: { x: number; y: number } | null = null;
  if (latest >= 0 && latest < biteTotal - 1 && aspect) {
    const [main] = biteShape(latest, biteTotal, 100, 100 * aspect);
    crumbAt = { x: main.x - main.r * 0.9, y: (main.y / (100 * aspect)) * 100 };
  }

  return (
    <>
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
      {crumbAt && (
        <div key={latest} className="absolute inset-0" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6].map((k) => {
            const angle = Math.PI * (0.55 + (k / 6) * 0.9);
            return (
              <span
                key={k}
                className="cf-crumb absolute rounded-full bg-amber-700"
                style={
                  {
                    left: `${Math.max(0, crumbAt!.x)}%`,
                    top: `${crumbAt!.y}%`,
                    width: `${4 + (k % 3) * 2}%`,
                    aspectRatio: '1',
                    '--cf-dx': `${Math.cos(angle) * (60 + k * 8)}%`,
                    '--cf-dy': `${Math.sin(angle) * -(50 + k * 10)}%`,
                  } as React.CSSProperties
                }
              />
            );
          })}
        </div>
      )}
    </>
  );
};

const CampfireFish: React.FC<{ config: CampfireCueSettings; runtime: CampfireRuntimeState }> = ({
  config,
  runtime,
}) => {
  const [canvasReady, setCanvasReady] = useState(false);
  const stages = Array.from({ length: CAMPFIRE_STAGE_COUNT }, (_, k) =>
    resolveFishStage(config.fishStages, k, BUILTIN_FISH_SRC)
  );
  const cooked = stages[CAMPFIRE_STAGE_COUNT - 1];
  const eating = runtime.bites > 0;
  const onGrill = runtime.phase !== 'fish';

  useEffect(() => {
    if (!eating) setCanvasReady(false);
  }, [eating]);

  return (
    <div
      className="absolute"
      style={{
        left: `${(onGrill ? config.fishGrillX : config.fishStartX) * 100}%`,
        top: `${(onGrill ? config.fishGrillY : config.fishStartY) * 100}%`,
        width: `${config.fishWidthPercent}%`,
        transform: 'translate(-50%, -50%)',
        transition: 'left 1s cubic-bezier(0.65, 0, 0.35, 1), top 1s cubic-bezier(0.3, -0.5, 0.4, 1)',
      }}
    >
      <div className="cf-pop relative">
        {runtime.phase === 'grill' &&
          SMOKE.map((s, k) => (
            <span
              key={k}
              aria-hidden="true"
              className="cf-smoke absolute top-0 rounded-full bg-slate-200/60 blur-md"
              style={
                {
                  left: s.left,
                  width: '30%',
                  aspectRatio: '1',
                  animationDelay: s.delay,
                  '--cf-drift': s.drift,
                } as React.CSSProperties
              }
            />
          ))}
        <div className="relative">
          {stages.map((st, k) => (
            <img
              key={k}
              src={st.src}
              alt=""
              draggable={false}
              className={
                k === 0 ? 'block w-full h-auto select-none' : 'absolute inset-0 w-full h-full object-contain select-none'
              }
              style={{
                filter: st.filter === 'none' ? undefined : st.filter,
                opacity: k === runtime.cookStage && !(eating && canvasReady) ? 1 : 0,
                transition: 'opacity 1.2s ease',
              }}
            />
          ))}
          {eating && (
            <BittenFish
              src={cooked.src}
              filter={cooked.filter}
              bites={runtime.bites}
              biteTotal={runtime.biteTotal}
              onReady={() => setCanvasReady(true)}
            />
          )}
        </div>
      </div>
    </div>
  );
};

/** Ring + number above the fish while it grills; "สุกแล้ว" badge once done */
const GrillTimer: React.FC<{ config: CampfireCueSettings; runtime: CampfireRuntimeState }> = ({
  config,
  runtime,
}) => {
  if (runtime.phase !== 'grill' && runtime.phase !== 'cooked') return null;
  const style: React.CSSProperties = {
    left: `${config.fishGrillX * 100}%`,
    top: `max(1cqw, calc(${config.fishGrillY * 100}% - ${config.fishWidthPercent * 0.32 + 5}cqw))`,
  };
  if (runtime.phase === 'cooked') {
    return (
      <div className="absolute -translate-x-1/2 -translate-y-1/2" style={style}>
        <div className="cf-pop flex items-center gap-[0.6cqw] rounded-full bg-emerald-600 border-[0.25cqw] border-white text-white font-display font-bold shadow-xl px-[1.6cqw] py-[0.6cqw] text-[1.8cqw] whitespace-nowrap">
          <CheckCircle2 className="w-[2cqw] h-[2cqw]" aria-hidden="true" />
          สุกแล้ว!
        </div>
      </div>
    );
  }
  const circumference = 2 * Math.PI * 34;
  const progress = runtime.grillSec > 0 ? runtime.remainingSec / runtime.grillSec : 0;
  return (
    <div className="absolute -translate-x-1/2 -translate-y-1/2 w-[7cqw]" style={style}>
      <svg viewBox="0 0 80 80" className="block w-full h-auto -rotate-90 drop-shadow-lg" aria-hidden="true">
        <circle cx="40" cy="40" r="34" fill="rgba(15,23,42,0.78)" stroke="rgba(255,255,255,0.25)" strokeWidth="6" />
        <circle
          cx="40"
          cy="40"
          r="34"
          fill="none"
          stroke={runtime.remainingSec <= 3 ? '#f87171' : '#fbbf24'}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress)}
          style={{ transition: 'stroke-dashoffset 0.9s linear' }}
        />
      </svg>
      <span
        role="timer"
        aria-label={`เหลือ ${runtime.remainingSec} วินาที`}
        className="absolute inset-0 flex items-center justify-center font-mono font-extrabold text-white tabular-nums text-[2.6cqw]"
      >
        {runtime.remainingSec}
      </span>
    </div>
  );
};

interface CampfireLayerProps {
  /** Already normalized (normalizeCampfireConfig) */
  config: CampfireCueSettings;
  /** Live progress; null = show the cue as it starts (wood waiting, nothing lit) */
  runtime: CampfireRuntimeState | null;
  className?: string;
}

/**
 * Full-size overlay for a campfire cue: wood waiting at the edges flies into the pile as it is
 * collected, the pile catches fire, the fish pops up, slides onto the fire, cooks through 5
 * stages under a countdown, is bitten away, and then everything fades out.
 */
export const CampfireLayer: React.FC<CampfireLayerProps> = ({ config, runtime, className = '' }) => {
  const phase = runtime?.phase ?? 'collect';
  const lit = phase !== 'collect';
  const fishOut = phase !== 'collect' && phase !== 'fire';
  const done = phase === 'done';
  const hint = runtime && config.showHints ? campfireHint(runtime) : null;

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      style={{
        containerType: 'inline-size',
        opacity: done ? 0 : 1,
        transition: done ? 'opacity 1.6s ease 0.8s' : 'none',
      }}
      aria-hidden="true"
    >
      {/* Warm light on the ground once the fire is lit */}
      {lit && (
        <div
          className="cf-glow absolute rounded-full"
          style={{
            left: `${config.fireX * 100}%`,
            top: `${config.fireY * 100}%`,
            width: `${config.fireWidthPercent * 3}%`,
            aspectRatio: '1.6',
            background: 'radial-gradient(closest-side, rgba(255,150,40,0.55), rgba(255,90,20,0.18) 60%, transparent)',
          }}
        />
      )}

      {/* Wood: waiting at its spot, or in the pile */}
      {config.woodPositions.map((pos, i) => {
        const collected = Boolean(runtime) && (lit || i < (runtime?.woodCollected ?? 0));
        const slot = pileSlot(i);
        return (
          <div
            key={i}
            className="absolute"
            style={{
              left: `${(collected ? config.pileX : pos.x) * 100}%`,
              top: `${(collected ? config.pileY : pos.y) * 100}%`,
              width: `${collected ? config.pileWidthPercent : config.woodWidthPercent}%`,
              zIndex: collected ? 1 : 3,
              transform: collected
                ? `translate(-50%, -50%) translate(${slot.dx * 100}%, ${slot.dy * 100}%) rotate(${slot.rotateDeg}deg)`
                : 'translate(-50%, -50%)',
              transition: `left ${WOOD_FLY} cubic-bezier(0.45, 0, 0.3, 1), top ${WOOD_FLY} cubic-bezier(0.3, -0.7, 0.45, 1), width ${WOOD_FLY} ease, transform ${WOOD_FLY} ease`,
            }}
          >
            <div className={collected ? '' : 'cf-bob'}>
              <CampfireWood src={config.woodSrc} />
            </div>
          </div>
        );
      })}

      {/* Fire */}
      {lit && (
        <div
          className="absolute z-[2]"
          style={{
            left: `${config.fireX * 100}%`,
            top: `${config.fireY * 100}%`,
            width: `${config.fireWidthPercent}%`,
            transform: 'translate(-50%, -50%)',
          }}
        >
          {/* Lights just as the last piece of wood lands */}
          <div className="cf-ignite relative" style={{ animationDelay: '0.55s' }}>
            <CampfireFlame src={config.fireSrc} />
            {EMBERS.map((e, k) => (
              <span
                key={k}
                className="cf-ember absolute bottom-[30%] rounded-full bg-amber-300 shadow-[0_0_6px_#fbbf24]"
                style={
                  {
                    left: e.left,
                    width: '4%',
                    aspectRatio: '1',
                    animationDelay: e.delay,
                    '--cf-drift': e.drift,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>
        </div>
      )}

      {/* Fish */}
      {runtime && fishOut && (
        <div className="absolute inset-0 z-[4]">
          <CampfireFish key={runtime.cueId} config={config} runtime={runtime} />
        </div>
      )}

      {runtime && (
        <div className="absolute inset-0 z-[5]">
          <GrillTimer config={config} runtime={runtime} />
        </div>
      )}

      {hint && (
        <div
          key={`${runtime?.phase}`}
          className="cf-hint absolute left-1/2 top-[3%] z-[6] max-w-[70%] text-center rounded-full bg-slate-900/80 border-[0.15cqw] border-amber-300/70 text-amber-50 font-display font-bold shadow-xl px-[2cqw] py-[0.7cqw] text-[1.7cqw] leading-snug"
        >
          {hint}
        </div>
      )}
    </div>
  );
};
