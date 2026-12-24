import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DamageFlashEvent } from '@shared/types';
import { BLOOD_VARIANTS, getBloodPicture } from '../lib/bloodArt';
import { getSocket } from '../lib/socket';

const DURATION_MS = 1500;

interface DamageFlashLayerProps {
  /** Width the splatter is painted at (16:9): full size on the wall, small on the Operator monitor */
  paintWidth?: number;
  className?: string;
}

/**
 * "You got hit": blood splatter and a red flash around the edge of the wall, gone after 1.5 s.
 * It plays on top of any cue and changes nothing in the game (HP stays as it is).
 */
export const DamageFlashLayer: React.FC<DamageFlashLayerProps> = ({ paintWidth = 1600, className = '' }) => {
  const [hits, setHits] = useState<number[]>([]);
  const paintHeight = Math.round((paintWidth * 9) / 16);

  // Paint the pictures ahead of time, one at a time, so the first hit shows without a delay
  useEffect(() => {
    let next = 0;
    let timer = window.setTimeout(function paint() {
      getBloodPicture(next++, paintWidth, paintHeight);
      if (next < BLOOD_VARIANTS) timer = window.setTimeout(paint, 150);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [paintWidth, paintHeight]);

  useEffect(() => {
    const socket = getSocket();
    const onDamage = ({ id }: DamageFlashEvent) => setHits((prev) => [...prev.filter((h) => h !== id), id]);
    socket.on('wall:damage', onDamage);
    return () => {
      socket.off('wall:damage', onDamage);
    };
  }, []);

  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      {hits.map((id) => (
        <DamageHit
          key={id}
          picture={getBloodPicture(id % BLOOD_VARIANTS, paintWidth, paintHeight)}
          onDone={() => setHits((prev) => prev.filter((h) => h !== id))}
        />
      ))}
    </div>
  );
};

const DamageHit: React.FC<{ picture: HTMLCanvasElement; onDone: () => void }> = ({ picture, onDone }) => {
  const flashRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const bloodRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useLayoutEffect(() => {
    bloodRef.current?.getContext('2d')?.drawImage(picture, 0, 0);
    const timing = { duration: DURATION_MS, fill: 'both' as const };
    const animations = [
      flashRef.current?.animate(
        [{ opacity: 0 }, { opacity: 1, offset: 0.04 }, { opacity: 0, offset: 0.3 }, { opacity: 0 }],
        timing
      ),
      glowRef.current?.animate(
        [{ opacity: 0 }, { opacity: 1, offset: 0.05 }, { opacity: 0.8, offset: 0.35 }, { opacity: 0 }],
        timing
      ),
      bloodRef.current?.animate(
        [
          { opacity: 0, transform: 'scale(1.07)' },
          { opacity: 1, transform: 'scale(1)', offset: 0.05 },
          { opacity: 1, transform: 'scale(1)', offset: 0.35 },
          { opacity: 0, transform: 'scale(1) translateY(0.8%)' },
        ],
        timing
      ),
    ];
    const timer = window.setTimeout(() => onDoneRef.current(), DURATION_MS);
    return () => {
      window.clearTimeout(timer);
      animations.forEach((a) => a?.cancel());
    };
  }, [picture]);

  return (
    <>
      <div ref={flashRef} className="absolute inset-0" style={{ background: 'rgba(170, 0, 8, 0.38)' }} />
      <div
        ref={glowRef}
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 75% 75% at center, rgba(190,0,12,0) 45%, rgba(190,0,12,0.3) 68%, rgba(170,0,10,0.62) 88%, rgba(120,0,6,0.85) 110%)',
        }}
      />
      <canvas ref={bloodRef} width={picture.width} height={picture.height} className="absolute inset-0 w-full h-full" />
    </>
  );
};
