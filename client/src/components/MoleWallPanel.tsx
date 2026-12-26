import React from 'react';
import type { WhackMoleCueSettings, WhackMoleRuntimeState } from '@shared/types';
import { useMoleSecondsLeft } from '../lib/moleTracking';

/** Countdown and score on the wall while the game itself runs on the floor */
export const MoleWallPanel: React.FC<{ config: WhackMoleCueSettings; runtime: WhackMoleRuntimeState | null }> = ({
  config,
  runtime,
}) => {
  const secondsLeft = useMoleSecondsLeft(runtime);
  const phase = runtime?.phase ?? 'prep';
  const score = runtime ? runtime.whackedByOperator + runtime.whackedByBody : 0;
  return (
    <div className="absolute z-[12] top-8 left-1/2 -translate-x-1/2 w-[500px] rounded-3xl bg-black/75 text-white text-center font-display px-8 py-5 pointer-events-none">
      <div className="text-3xl font-bold text-[#ffe14d]">{config.title}</div>
      {phase === 'ended' ? (
        <div className="text-2xl font-bold mt-2">หมดเวลา!</div>
      ) : (
        <div className="mt-1 flex items-baseline justify-center gap-3">
          <span className="text-xl">{phase === 'prep' ? 'เตรียมตัว เริ่มใน' : 'เหลือเวลา'}</span>
          <span className="font-mono text-6xl font-extrabold tabular-nums">{runtime ? secondsLeft : config.prepSec}</span>
          <span className="text-xl">วินาที</span>
        </div>
      )}
      {phase === 'prep' ? (
        <div className="text-lg mt-1">สแกน QR แล้วหยิบมือถือมาเล่นพร้อมกันได้เลย</div>
      ) : (
        <div className="text-2xl font-bold mt-1 tabular-nums">
          <span className="text-emerald-300">ทุบได้ {score}</span>
          <span className="text-white/50 mx-3">|</span>
          <span className="text-rose-300">หนีไปได้ {runtime?.missed ?? 0}</span>
        </div>
      )}
    </div>
  );
};
