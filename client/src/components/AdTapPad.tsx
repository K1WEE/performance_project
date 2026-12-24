import React, { useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { AdBreakCueSettings, AdBreakRuntimeState } from '@shared/types';
import { TapBucket } from '@shared/adBreak';
import { AdObjectVisual } from './AdBreakLayer';

/** Taps are collected on the phone and sent together this often */
const FLUSH_MS = 200;

interface AdTapPadProps {
  socket: Socket;
  /** Already normalized */
  config: AdBreakCueSettings;
  runtime: AdBreakRuntimeState | null;
}

/**
 * Audience phone during an ad break: all black (the room is dark), one square per object or one
 * big button. Every tap reacts instantly on the phone; taps are batched and capped before they go
 * to the server, so tapping like mad never floods the network.
 */
export const AdTapPad: React.FC<AdTapPadProps> = ({ socket, config, runtime }) => {
  const pendingRef = useRef<{ byObject: Record<string, number>; random: number }>({ byObject: {}, random: 0 });
  // Same limits as the server: anything beyond is only shown on the phone, never sent
  const bucketRef = useRef(new TapBucket(8, 6, performance.now()));
  const lastBuzzRef = useRef(0);
  const [myTaps, setMyTaps] = useState(0);
  const myTapsRef = useRef(0);

  const playing = runtime?.phase === 'playing';
  const runId = runtime?.runId;

  useEffect(() => {
    myTapsRef.current = 0;
    setMyTaps(0);
    pendingRef.current = { byObject: {}, random: 0 };
  }, [runId]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      const p = pendingRef.current;
      const hasAny = p.random > 0 || Object.keys(p.byObject).length > 0;
      if (hasAny && socket.connected) {
        socket.emit('ad:tap', p);
        pendingRef.current = { byObject: {}, random: 0 };
      }
      setMyTaps(myTapsRef.current);
    }, FLUSH_MS);
    return () => window.clearInterval(timer);
  }, [playing, socket]);

  const tap = (e: React.PointerEvent<HTMLButtonElement>, objectIndex: number | null) => {
    if (!playing) return;
    // Instant feedback where the finger landed
    const btn = e.currentTarget;
    const rect = btn.getBoundingClientRect();
    const ring = document.createElement('span');
    ring.className = 'pointer-events-none absolute rounded-full border-2 border-[#ffcc00]';
    const size = Math.min(rect.width, rect.height) * 0.45;
    ring.style.cssText += `width:${size}px;height:${size}px;left:${e.clientX - rect.left}px;top:${e.clientY - rect.top}px;animation:ad-tap-ring 0.45s ease-out forwards;`;
    btn.appendChild(ring);
    window.setTimeout(() => ring.remove(), 460);

    const now = performance.now();
    if (navigator.vibrate && now - lastBuzzRef.current > 120) {
      lastBuzzRef.current = now;
      navigator.vibrate(8);
    }
    myTapsRef.current += 1;
    if (bucketRef.current.take(1, now) < 1) return;
    const p = pendingRef.current;
    if (objectIndex === null) p.random += 1;
    else p.byObject[objectIndex] = (p.byObject[objectIndex] ?? 0) + 1;
  };

  const objects = config.objects;
  const usePick = config.audiencePicksObject && objects.length > 1;
  const cols = objects.length <= 3 ? 1 : 2;

  return (
    <div className="fixed inset-0 bg-black text-neutral-400 flex flex-col select-none" style={{ touchAction: 'manipulation' }}>
      <header className="safe-pt px-4 pt-3 pb-2 flex items-center justify-between text-[13px]">
        <span className="inline-flex items-center gap-2">
          <span className="rounded bg-[#ffcc00]/80 text-black font-bold px-1.5 py-0.5 text-[11px] leading-none">
            {config.adLabel || 'Ad'}
          </span>
          <span>{playing ? (usePick ? 'แตะของที่อยากให้หล่นลงจอ!' : 'แตะรัวๆ ให้ของหล่นลงจอ!') : 'โฆษณาจบแล้ว'}</span>
        </span>
        <span className="font-mono tabular-nums text-neutral-500">{myTaps}</span>
      </header>

      {playing ? (
        usePick ? (
          <main
            className="flex-1 min-h-0 grid gap-2 p-2 safe-pb"
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gridAutoRows: '1fr',
            }}
          >
            {objects.map((obj, i) => (
              <button
                key={obj.id}
                type="button"
                onPointerDown={(e) => tap(e, i)}
                aria-label={`ปล่อย ${obj.label}`}
                className="relative overflow-hidden rounded-xl bg-[#0b0b0b] border border-neutral-800 active:bg-[#151515] active:border-neutral-600 flex flex-col items-center justify-center gap-1 p-2 min-h-0"
              >
                <div className="w-[55%] max-w-[140px] opacity-80 pointer-events-none" style={{ fontSize: '14px' }}>
                  <AdObjectVisual obj={obj} index={i} />
                </div>
                <span className="text-[12px] text-neutral-500 truncate max-w-full pointer-events-none">{obj.label}</span>
              </button>
            ))}
          </main>
        ) : (
          <main className="flex-1 flex items-center justify-center p-6 safe-pb">
            <button
              type="button"
              onPointerDown={(e) => tap(e, null)}
              aria-label="กดให้ของหล่น"
              className="relative overflow-hidden w-[min(72vw,60vh)] aspect-square rounded-full bg-[#0b0b0b] border-2 border-[#ffcc00]/40 active:border-[#ffcc00]/80 active:bg-[#141414] flex flex-col items-center justify-center gap-2"
            >
              <span className="font-display text-5xl font-bold text-[#ffcc00]/70 pointer-events-none">กด!</span>
              <span className="text-sm text-neutral-500 pointer-events-none">ของจะสุ่มหล่นลงจอ</span>
            </button>
          </main>
        )
      ) : (
        <main className="flex-1 flex flex-col items-center justify-center gap-2 p-6 text-center safe-pb">
          <div className="text-lg text-neutral-500">{runtime ? 'ขอบคุณที่ช่วยกันกด!' : 'รอโฆษณาเริ่ม...'}</div>
          {runtime && (
            <div className="text-sm text-neutral-600 tabular-nums">
              ของหล่น {runtime.dropped} ชิ้น • รับได้ {runtime.caught} • พลาด {runtime.missed}
            </div>
          )}
        </main>
      )}
    </div>
  );
};
