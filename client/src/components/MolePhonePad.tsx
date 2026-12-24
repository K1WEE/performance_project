import React, { useEffect, useRef, useState } from 'react';
import type { WhackMoleCueSettings, WhackMoleRuntimeState } from '@shared/types';
import { EMPTY_HOLE_VIEW, MOLE_HOLE_COUNT, MOLE_SWING_MS, moleIsUp, moleView, type MoleHoleView } from '@shared/whackMole';
import { moleElapsed, useMoleSecondsLeft } from '../lib/moleTracking';
import { MoleHole } from './MoleHole';

interface MolePhonePadProps {
  /** Already normalized */
  config: WhackMoleCueSettings;
  runtime: WhackMoleRuntimeState | null;
  connected: boolean;
}

/**
 * Audience phone during whack-a-mole: the same moles as on the floor, with a score of its own.
 * Everything stays on the phone: nothing is sent, so it cannot affect the performer or Operator.
 */
export const MolePhonePad: React.FC<MolePhonePadProps> = ({ config, runtime, connected }) => {
  const secondsLeft = useMoleSecondsLeft(runtime);
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;
  /** Mole id → when this phone hit it (ms into the game) */
  const hitsRef = useRef(new Map<string, number>());
  /** Hole → when it was last tapped (ms into the game) */
  const swingsRef = useRef(new Map<number, number>());
  const seenRef = useRef(new Set<string>());
  const [score, setScore] = useState(0);

  const runId = runtime?.runId;
  useEffect(() => {
    hitsRef.current.clear();
    swingsRef.current.clear();
    seenRef.current.clear();
    setScore(0);
  }, [runId]);
  useEffect(() => {
    for (const mole of runtime?.moles ?? []) seenRef.current.add(mole.id);
  }, [runtime]);

  const playing = runtime?.phase === 'playing';

  const viewOf = (hole: number): MoleHoleView => {
    const rt = runtimeRef.current;
    if (rt?.phase !== 'playing') return EMPTY_HOLE_VIEW;
    const elapsed = moleElapsed(rt);
    let view: MoleHoleView = EMPTY_HOLE_VIEW;
    for (const mole of rt.moles) {
      if (mole.hole !== hole) continue;
      const v = moleView(mole, elapsed, hitsRef.current.get(mole.id) ?? null);
      if (v.rise > view.rise) view = { ...v, swing: null };
    }
    const swungAt = swingsRef.current.get(hole);
    const swing = swungAt === undefined ? 1 : (elapsed - swungAt) / MOLE_SWING_MS;
    return swing < 1 ? { ...view, swing } : view;
  };

  const tap = (hole: number) => {
    const rt = runtimeRef.current;
    if (rt?.phase !== 'playing') return;
    const elapsed = moleElapsed(rt);
    swingsRef.current.set(hole, elapsed);
    const mole = rt.moles.find((m) => m.hole === hole && !hitsRef.current.has(m.id) && moleIsUp(m, elapsed));
    if (!mole) return;
    hitsRef.current.set(mole.id, elapsed);
    setScore(hitsRef.current.size);
    navigator.vibrate?.(25);
  };

  return (
    <div
      className="fixed inset-0 bg-black text-neutral-300 flex flex-col select-none"
      style={{ touchAction: 'manipulation', WebkitTouchCallout: 'none' }}
    >
      <header className="safe-pt px-4 pt-3 pb-2 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-display text-lg font-bold text-[#ffe14d] truncate">{config.title}</div>
          <div className="text-xs text-neutral-400">
            {!connected
              ? 'กำลังเชื่อมต่อใหม่...'
              : playing
              ? `เหลือเวลา ${secondsLeft} วินาที`
              : runtime?.phase === 'prep'
              ? 'เตรียมตัวให้พร้อม'
              : runtime
              ? 'หมดเวลาแล้ว'
              : 'รอเกมเริ่ม...'}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-mono text-3xl font-extrabold tabular-nums text-emerald-400 leading-none">{score}</div>
          <div className="text-[11px] text-neutral-400 mt-0.5">คะแนนของคุณ</div>
        </div>
      </header>

      <main className="relative flex-1 min-h-0 flex items-center justify-center p-3 safe-pb">
        <div className="grid grid-cols-3 gap-2 w-[min(100%,72vh)]">
          {Array.from({ length: MOLE_HOLE_COUNT }, (_, hole) => (
            <button
              key={hole}
              type="button"
              disabled={!playing}
              onPointerDown={() => tap(hole)}
              aria-label={`ทุบหลุมที่ ${hole + 1}`}
              className="aspect-square rounded-2xl bg-[#16240f] border border-[#2c4420] active:border-[#ffe14d]/70 overflow-hidden p-1"
            >
              <MoleHole getView={() => viewOf(hole)} moleSrc={config.moleSrc} moleHitSrc={config.moleHitSrc} className="w-full h-full" />
            </button>
          ))}
        </div>

        {!playing && (
          <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center gap-2 p-6 text-center">
            {runtime?.phase === 'ended' ? (
              <>
                <div className="font-display text-2xl font-bold text-white">หมดเวลา!</div>
                <div className="font-mono text-7xl font-extrabold tabular-nums text-[#ffe14d]">{score}</div>
                <div className="text-base text-neutral-300 tabular-nums">
                  คุณทุบได้ {score} จาก {seenRef.current.size} ตัว
                </div>
              </>
            ) : (
              <>
                <div className="font-display text-2xl font-bold text-white">เตรียมตัว!</div>
                {runtime && (
                  <div className="font-mono text-8xl font-extrabold tabular-nums text-[#ffe14d]">{secondsLeft}</div>
                )}
                <div className="text-base text-neutral-300">ตุ่นโผล่หลุมไหน แตะให้ทันก่อนมันหนี</div>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
