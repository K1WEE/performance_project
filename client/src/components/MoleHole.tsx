import React, { useEffect, useId, useRef } from 'react';
import type { MoleHoleView } from '@shared/whackMole';

interface MoleHoleProps {
  /** Asked every animation frame what this hole looks like */
  getView: () => MoleHoleView;
  moleSrc?: string;
  moleHitSrc?: string;
  className?: string;
  style?: React.CSSProperties;
}

/** How far the mole drops to be fully hidden (viewBox units) */
const HIDE_Y = 135;
/** Center of the hole opening inside the 200 x 200 drawing, as a share of its size */
export const MOLE_HOLE_ANCHOR = { x: 0.5, y: 0.7 };
/** Width of the hole opening as a share of the drawing's width */
export const MOLE_HOLE_WIDTH_SHARE = 0.78;

/** Built-in mole wearing a Mekong farmer's hat */
const MoleDrawing: React.FC<{ hit: boolean }> = ({ hit }) => (
  <>
    <path d="M52 190 V92 Q52 44 100 44 Q148 44 148 92 V190 Z" fill="#8b5a3a" stroke="#4a2c1a" strokeWidth="4" />
    <ellipse cx="100" cy="146" rx="32" ry="38" fill="#c89468" />
    <ellipse cx="60" cy="132" rx="13" ry="9" fill="#e9b28a" stroke="#4a2c1a" strokeWidth="3" />
    <ellipse cx="140" cy="132" rx="13" ry="9" fill="#e9b28a" stroke="#4a2c1a" strokeWidth="3" />
    {hit ? (
      <g stroke="#23140b" strokeWidth="5" strokeLinecap="round">
        <path d="M72 74 l14 14 M86 74 l-14 14" />
        <path d="M114 74 l14 14 M128 74 l-14 14" />
      </g>
    ) : (
      <>
        <circle cx="79" cy="80" r="8" fill="#23140b" />
        <circle cx="121" cy="80" r="8" fill="#23140b" />
        <circle cx="82" cy="77" r="2.8" fill="#fff" />
        <circle cx="124" cy="77" r="2.8" fill="#fff" />
      </>
    )}
    <ellipse cx="100" cy="100" rx="23" ry="15" fill="#e9c3a0" />
    <ellipse cx="100" cy="93" rx="9" ry="7" fill="#f0567a" />
    {hit ? (
      <ellipse cx="100" cy="112" rx="8" ry="6" fill="#5a1f1f" />
    ) : (
      <path d="M94 107 h12 v9 h-12 z M100 107 v9" fill="#fff" stroke="#4a2c1a" strokeWidth="1.5" />
    )}
    <path d="M100 8 L160 58 Q100 72 40 58 Z" fill="#f2cf74" stroke="#8a6420" strokeWidth="4" strokeLinejoin="round" />
    <path d="M100 8 L82 63 M100 8 L118 63 M62 41 Q100 50 138 41" fill="none" stroke="#c99a3c" strokeWidth="2.5" />
  </>
);

const MoleVisual: React.FC<{ src?: string; hit: boolean }> = ({ src, hit }) =>
  src ? (
    <image href={src} x="35" y="10" width="130" height="150" preserveAspectRatio="xMidYMax meet" />
  ) : (
    <MoleDrawing hit={hit} />
  );

/**
 * One hole with its mole, time ring, hammer and hit star. Purely visual: what it shows comes from
 * `getView`, and it is moved straight in the DOM every animation frame.
 */
export const MoleHole: React.FC<MoleHoleProps> = ({ getView, moleSrc, moleHitSrc, className = '', style }) => {
  const clipId = `mole-clip-${useId().replace(/:/g, '')}`;
  const getViewRef = useRef(getView);
  getViewRef.current = getView;
  const moleRef = useRef<SVGGElement>(null);
  const normalRef = useRef<SVGGElement>(null);
  const hitRef = useRef<SVGGElement>(null);
  const ringRef = useRef<SVGEllipseElement>(null);
  const hammerRef = useRef<SVGGElement>(null);
  const starRef = useRef<SVGGElement>(null);

  useEffect(() => {
    let raf = 0;
    let last = '';
    const show = (el: SVGElement | null, on: boolean) => {
      if (el) el.style.visibility = on ? 'visible' : 'hidden';
    };
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const v = getViewRef.current();
      const key = `${v.rise.toFixed(3)}|${v.hit}|${v.timeLeft.toFixed(3)}|${v.swing?.toFixed(3) ?? '-'}`;
      if (key === last) return;
      last = key;
      const up = v.rise > 0.01;
      show(moleRef.current, up);
      show(normalRef.current, up && !v.hit);
      show(hitRef.current, up && v.hit);
      show(starRef.current, up && v.hit);
      show(ringRef.current, v.timeLeft > 0);
      show(hammerRef.current, v.swing !== null);
      moleRef.current?.setAttribute('transform', `translate(0 ${((1 - v.rise) * HIDE_Y).toFixed(1)})`);
      if (ringRef.current) {
        ringRef.current.style.strokeDashoffset = String(1 - v.timeLeft);
        ringRef.current.style.stroke = v.timeLeft < 0.3 ? '#ff3b30' : '#ffe14d';
      }
      if (v.swing !== null) {
        // Fast down, short rest, then lift off
        const angle = v.swing < 0.35 ? -75 + (v.swing / 0.35) * 95 : 20 - ((v.swing - 0.35) / 0.65) * 30;
        hammerRef.current?.setAttribute('transform', `rotate(${angle.toFixed(1)} 190 90)`);
        if (hammerRef.current) hammerRef.current.style.opacity = v.swing > 0.7 ? String((1 - v.swing) / 0.3) : '1';
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <svg viewBox="0 0 200 200" className={`block overflow-visible pointer-events-none ${className}`} style={style} aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <path d="M-20 -80 H220 V140 H178 A78 34 0 0 1 22 140 H-20 Z" />
        </clipPath>
      </defs>
      <ellipse cx="100" cy="144" rx="94" ry="46" fill="#9a6a3f" />
      <ellipse cx="100" cy="141" rx="86" ry="40" fill="#7a4f2b" />
      <ellipse cx="100" cy="140" rx="78" ry="34" fill="#1d110a" />
      {/* Under the mole, so it never crosses its face */}
      <ellipse
        ref={ringRef}
        cx="100"
        cy="143"
        rx="92"
        ry="45"
        fill="none"
        strokeWidth="7"
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray="1"
        style={{ visibility: 'hidden', stroke: '#ffe14d' }}
      />
      <g clipPath={`url(#${clipId})`}>
        <g ref={moleRef} style={{ visibility: 'hidden' }}>
          <g ref={normalRef} style={{ visibility: 'hidden' }}>
            <MoleVisual src={moleSrc} hit={false} />
          </g>
          <g ref={hitRef} style={{ visibility: 'hidden' }}>
            <g transform="translate(-10 70) scale(1.1 0.56)">
              <MoleVisual src={moleHitSrc || moleSrc} hit />
            </g>
          </g>
        </g>
      </g>
      <path d="M22 140 A78 34 0 0 0 178 140" fill="none" stroke="#b98550" strokeWidth="7" strokeLinecap="round" />
      <g ref={starRef} style={{ visibility: 'hidden' }}>
        <path
          d="M100 22 L110 50 L138 36 L128 62 L160 66 L132 78 L146 104 L116 92 L100 118 L84 92 L54 104 L68 78 L40 66 L72 62 L62 36 L90 50 Z"
          fill="#ffe14d"
          stroke="#f97316"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        <text x="100" y="84" textAnchor="middle" fontSize="36" fontWeight="800" fill="#c2410c">
          +1
        </text>
      </g>
      <g ref={hammerRef} style={{ visibility: 'hidden' }}>
        <rect x="112" y="84" width="88" height="13" rx="6" fill="#c58a4a" stroke="#5a3717" strokeWidth="3" />
        <rect x="72" y="56" width="46" height="70" rx="11" fill="#e11d48" stroke="#7f1130" strokeWidth="4" />
        <rect x="72" y="108" width="46" height="18" rx="8" fill="#ffd2dc" stroke="#7f1130" strokeWidth="4" />
      </g>
    </svg>
  );
};
