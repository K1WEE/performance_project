import React, { useEffect, useRef } from 'react';
import type { FollowCueSettings, FollowObject, FollowPersonUpdate } from '@shared/types';
import {
  FOLLOW_PLACEHOLDER_COLORS,
  isFollowObjectInFrame,
  isFollowObjectVisible,
  shouldHideFollowWhenOutOfFrame,
} from '@shared/follow';
import { getSocket } from '../lib/socket';

/** No camera update for this long = nobody is tracked */
const PEOPLE_STALE_MS = 1000;
/** Approach rates (per second) for the exponential smoothing */
const RETURN_HOME_RATE = 3;
const FOLLOW_RATE_START = 2;
const FOLLOW_RATE_FULL = 16;
/** Time to ramp from a gentle glide (leaving the start position) to tight following */
const FOLLOW_EASE_IN_MS = 600;
/** Hysteresis margins: hide right before clipping (1%), reappear once comfortably inside (2.5%) */
const EDGE_HIDE_MARGIN = 0.01;
const EDGE_SHOW_MARGIN = 0.025;

/** The object itself: uploaded image, or a numbered placeholder until one is attached. */
export const FollowObjectVisual: React.FC<{ obj: FollowObject; index: number }> = ({ obj, index }) => {
  if (obj.src) {
    return <img src={obj.src} alt={obj.label} draggable={false} className="block w-full h-auto select-none" />;
  }
  const color = FOLLOW_PLACEHOLDER_COLORS[index % FOLLOW_PLACEHOLDER_COLORS.length];
  return (
    <div
      className="w-full aspect-square rounded-full border-solid border-white flex flex-col items-center justify-center text-white font-display font-bold shadow-lg"
      style={{
        backgroundColor: color,
        borderWidth: `${obj.widthPercent * 0.04}cqw`,
        fontSize: `${obj.widthPercent * 0.32}cqw`,
      }}
    >
      <span className="leading-none">{index + 1}</span>
      <span className="leading-tight text-[0.32em] mt-[0.15em] px-[0.4em] text-center line-clamp-2">{obj.label}</span>
    </div>
  );
};

interface FollowObjectsLayerProps {
  cueId: string;
  config: FollowCueSettings;
  visibility: Record<string, boolean>;
  /** Operator preview: also draw tracked heads */
  showPeople?: boolean;
  className?: string;
}

interface ObjectMotion {
  x: number;
  y: number;
  trackId: number | null;
  followSince: number;
  startX: number;
  startY: number;
  autoVisible: boolean;
}

/**
 * Full-size overlay that places each follow object at its start position and moves it with the
 * person assigned to it. Positions and auto-hide edge visibility are written straight to the DOM
 * every animation frame for smooth 60fps updates.
 */
export const FollowObjectsLayer: React.FC<FollowObjectsLayerProps> = ({
  cueId,
  config,
  visibility,
  showPeople = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const peopleRef = useRef<{ people: FollowPersonUpdate[]; timestamp: number }>({ people: [], timestamp: 0 });
  const configRef = useRef(config);
  configRef.current = config;
  const elementsRef = useRef(new Map<string, HTMLDivElement>());
  const autoWrapRef = useRef(new Map<string, HTMLDivElement>());
  const motionRef = useRef(new Map<string, ObjectMotion>());
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const socket = getSocket();
    const onPeople = (payload: { people: FollowPersonUpdate[]; timestamp: number }) => {
      // Use local receive time so clock differences between machines don't matter
      peopleRef.current = { people: payload.people ?? [], timestamp: Date.now() };
    };
    socket.on('follow:people', onPeople);
    return () => {
      socket.off('follow:people', onPeople);
    };
  }, []);

  // A new cue starts every object fresh from its start position
  useEffect(() => {
    motionRef.current.clear();
  }, [cueId]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const applyAutoVis = (wrap: HTMLDivElement | undefined, shown: boolean) => {
      if (!wrap) return;
      wrap.style.opacity = shown ? '1' : '0';
      wrap.style.transform = shown ? 'scale(1)' : 'scale(0.75)';
    };

    const tick = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      const cfg = configRef.current;
      const autoHideEnabled = shouldHideFollowWhenOutOfFrame(cfg);
      const containerH = containerRef.current?.clientHeight || 0;
      const payload = peopleRef.current;
      const people = Date.now() - payload.timestamp < PEOPLE_STALE_MS ? payload.people : [];

      for (const obj of cfg.objects) {
        const el = elementsRef.current.get(obj.id);
        if (!el) continue;
        const wrap = autoWrapRef.current.get(obj.id);
        let m = motionRef.current.get(obj.id);
        if (!m) {
          m = {
            x: obj.homeX,
            y: obj.homeY,
            trackId: null,
            followSince: now,
            startX: 0,
            startY: 0,
            autoVisible: !autoHideEnabled,
          };
          motionRef.current.set(obj.id, m);
          applyAutoVis(wrap, m.autoVisible);
        }

        const person = people.find((p) => p.objectId === obj.id);
        let targetX = obj.homeX;
        let targetY = obj.homeY;
        let rate = RETURN_HOME_RATE;
        if (person) {
          if (m.trackId !== person.trackId) {
            m.trackId = person.trackId;
            m.followSince = now;
            m.startX = person.x;
            m.startY = person.y;
          }
          if (cfg.followStyle === 'relative') {
            targetX = obj.homeX + (person.x - m.startX);
            targetY = obj.homeY + (person.y - m.startY);
          } else {
            targetX = person.x;
            targetY = person.y + obj.offsetY;
          }
          const ease = Math.min(1, (now - m.followSince) / FOLLOW_EASE_IN_MS);
          rate = FOLLOW_RATE_START + (FOLLOW_RATE_FULL - FOLLOW_RATE_START) * ease;
        } else {
          m.trackId = null;
        }

        if (autoHideEnabled) {
          const widthNorm = obj.widthPercent / 100;
          // offsetHeight is layout height (unaffected by CSS transform scale)
          const heightNorm =
            containerH > 0 && el.offsetHeight > 0
              ? el.offsetHeight / containerH
              : widthNorm * 0.45;

          const margin = m.autoVisible ? EDGE_HIDE_MARGIN : EDGE_SHOW_MARGIN;
          const shouldShow =
            Boolean(person) &&
            isFollowObjectInFrame({
              x: targetX,
              y: targetY,
              widthNorm,
              heightNorm,
              margin,
            });

          if (shouldShow && !m.autoVisible) {
            // Re-entering frame: snap right onto the person before fading/popping in
            m.x = targetX;
            m.y = targetY;
          }
          if (shouldShow !== m.autoVisible) {
            m.autoVisible = shouldShow;
            applyAutoVis(wrap, shouldShow);
          }
        } else if (!m.autoVisible) {
          m.autoVisible = true;
          applyAutoVis(wrap, true);
        }

        const k = 1 - Math.exp((-rate * dt) / 1000);
        m.x += (targetX - m.x) * k;
        m.y += (targetY - m.y) * k;
        el.style.left = `${m.x * 100}%`;
        el.style.top = `${m.y * 100}%`;
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);
          for (const p of people) {
            const idx = cfg.objects.findIndex((o) => o.id === p.objectId);
            ctx.fillStyle = FOLLOW_PLACEHOLDER_COLORS[Math.max(0, idx) % FOLLOW_PLACEHOLDER_COLORS.length];
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(p.x * w, p.y * h, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.font = 'bold 11px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`คน ${idx + 1}`, p.x * w, p.y * h + 18);
          }
        }
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const initialAutoHide = shouldHideFollowWhenOutOfFrame(config);

  return (
    <div
      ref={containerRef}
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      style={{ containerType: 'inline-size' }}
      aria-hidden="true"
    >
      {showPeople && <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />}
      {config.objects.map((obj, index) => {
        const manualVisible = isFollowObjectVisible(obj, visibility);
        return (
          <div
            key={obj.id}
            ref={(el) => {
              if (el) elementsRef.current.set(obj.id, el);
              else elementsRef.current.delete(obj.id);
            }}
            className="absolute -translate-x-1/2 -translate-y-full"
            style={{ left: `${obj.homeX * 100}%`, top: `${obj.homeY * 100}%`, width: `${obj.widthPercent}%` }}
          >
            {/* Outer: Operator manual eye toggle */}
            <div
              className={`origin-bottom transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none ${
                manualVisible ? 'opacity-100 scale-100' : 'opacity-0 scale-75'
              }`}
            >
              {/* Inner: Auto-hide when untracked or nearing frame edge */}
              <div
                ref={(el) => {
                  if (el) autoWrapRef.current.set(obj.id, el);
                  else autoWrapRef.current.delete(obj.id);
                }}
                className="origin-bottom transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none"
                style={{
                  opacity: initialAutoHide ? 0 : 1,
                  transform: initialAutoHide ? 'scale(0.75)' : 'scale(1)',
                }}
              >
                <FollowObjectVisual obj={obj} index={index} />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
