import React, { useEffect, useRef, useState } from 'react';
import type { ActiveTransitionEvent, WarpConfig } from '@shared/types';
import { computeCssMatrix3d } from '@shared/homography';

interface WarpContainerProps {
  warp: WarpConfig;
  label: string;
  blackout?: boolean;
  transition?: ActiveTransitionEvent | null;
  children: React.ReactNode;
  /** Drawn above the stage and left alone by cue transitions, which restart `children` */
  overlay?: React.ReactNode;
}

export const WarpContainer: React.FC<WarpContainerProps> = ({
  warp,
  label,
  blackout = false,
  transition = null,
  children,
  overlay,
}) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [activeFx, setActiveFx] = useState<ActiveTransitionEvent | null>(null);
  const lastSeqRef = useRef<number>(transition?.seq ?? 0);

  useEffect(() => {
    const updateSize = () => {
      if (outerRef.current) {
        setSize({
          width: outerRef.current.clientWidth || window.innerWidth,
          height: outerRef.current.clientHeight || window.innerHeight,
        });
      }
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  useEffect(() => {
    if (!transition || transition.seq === lastSeqRef.current) return;
    lastSeqRef.current = transition.seq;
    if (transition.type === 'cut' || transition.durationMs <= 0) {
      setActiveFx(null);
      return;
    }
    setActiveFx(transition);
    const timer = window.setTimeout(() => {
      setActiveFx((curr) => (curr?.seq === transition.seq ? null : curr));
    }, transition.durationMs + 40);
    return () => window.clearTimeout(timer);
  }, [transition?.seq]);

  const transform = computeCssMatrix3d(size.width, size.height, warp.corners);

  return (
    <div
      ref={outerRef}
      className="relative w-screen h-screen overflow-hidden bg-black select-none"
    >
      <div
        style={{
          width: size.width,
          height: size.height,
          transformOrigin: '0 0',
          transform,
        }}
        className="relative overflow-hidden"
      >
        <div
          key={activeFx?.type === 'fade' ? `fade-${activeFx.seq}` : 'stage-body'}
          className="w-full h-full"
          style={
            activeFx?.type === 'fade'
              ? { animation: `stageFadeIn ${activeFx.durationMs}ms ease-out forwards` }
              : undefined
          }
        >
          {children}
        </div>

        {overlay}

        {/* Synchronized Fade-to-Black Transition Veil */}
        {activeFx?.type === 'fade_to_black' && (
          <div
            key={`ftb-${activeFx.seq}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[90] bg-black"
            style={{
              animation: `stageFadeToBlack ${activeFx.durationMs}ms ease-in-out forwards`,
            }}
          />
        )}

        {/* Calibration Alignment Grid Overlay */}
        {warp.showGrid && (
          <div className="pointer-events-none absolute inset-0 z-50">
            <svg className="w-full h-full" viewBox="0 0 1000 1000" preserveAspectRatio="none">
              <defs>
                <pattern id="warpGrid" width="100" height="100" patternUnits="userSpaceOnUse">
                  <path
                    d="M 100 0 L 0 0 0 100"
                    fill="none"
                    stroke="rgba(34,211,238,0.55)"
                    strokeWidth="1.5"
                  />
                </pattern>
              </defs>
              <rect width="1000" height="1000" fill="url(#warpGrid)" />
              <rect
                x="4"
                y="4"
                width="992"
                height="992"
                fill="none"
                stroke="#22d3ee"
                strokeWidth="8"
              />
              <line x1="0" y1="0" x2="1000" y2="1000" stroke="#facc15" strokeWidth="2.5" strokeDasharray="16 10" />
              <line x1="1000" y1="0" x2="0" y2="1000" stroke="#facc15" strokeWidth="2.5" strokeDasharray="16 10" />
              <circle cx="500" cy="500" r="85" fill="none" stroke="#22d3ee" strokeWidth="3" />
            </svg>
            <div className="absolute top-3 left-3 bg-cyan-500 text-black font-bold text-sm px-2.5 py-1 rounded">
              TL (0,0)
            </div>
            <div className="absolute top-3 right-3 bg-cyan-500 text-black font-bold text-sm px-2.5 py-1 rounded">
              TR (1,0)
            </div>
            <div className="absolute bottom-3 right-3 bg-cyan-500 text-black font-bold text-sm px-2.5 py-1 rounded">
              BR (1,1)
            </div>
            <div className="absolute bottom-3 left-3 bg-cyan-500 text-black font-bold text-sm px-2.5 py-1 rounded">
              BL (0,1)
            </div>
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="bg-black/80 border-2 border-cyan-400 px-6 py-3 rounded-xl text-center">
                <div className="text-cyan-300 font-black tracking-widest text-2xl">{label}</div>
                <div className="text-xs text-slate-300 mt-1">
                  4-POINT CALIBRATION GRID ACTIVE
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Emergency Stage Blackout */}
        {blackout && (
          <div className="absolute inset-0 z-[100] bg-black transition-opacity duration-300" />
        )}
      </div>
    </div>
  );
};
