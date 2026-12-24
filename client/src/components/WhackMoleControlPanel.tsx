import React, { useRef, useState } from 'react';
import { AlertTriangle, ArrowUpFromLine, Footprints, Hammer, Play, RotateCcw, Square, Users } from 'lucide-react';
import type { SceneCue, TrackingMode, WhackMoleRuntimeState } from '@shared/types';
import { MOLE_HOLE_COUNT, normalizeWhackMoleConfig, stageHoleView } from '@shared/whackMole';
import { moleElapsed, useMoleSecondsLeft } from '../lib/moleTracking';
import { MoleHole } from './MoleHole';

interface WhackMoleControlPanelProps {
  cue: SceneCue;
  runtime: WhackMoleRuntimeState | null;
  cameraActive: boolean;
  trackingMode: TrackingMode;
  voters: number;
  onWhack: (hole: number) => void;
  onPop: (hole?: number) => void;
  onStartNow: () => void;
  onEndNow: () => void;
  onRestart: () => void;
  onToggleShadow: (on: boolean) => void;
}

const PHASE_LABEL = { prep: 'เตรียมตัว', playing: 'กำลังเล่น', ended: 'จบเกมแล้ว' } as const;

const SIDE_BTN = 'rounded px-2 py-1 flex items-center gap-1 whitespace-nowrap disabled:opacity-40';

/** Operator tab for a live whack-a-mole: the pad to whack from, timer, score and manual controls */
export const WhackMoleControlPanel: React.FC<WhackMoleControlPanelProps> = ({
  cue,
  runtime,
  cameraActive,
  trackingMode,
  voters,
  onWhack,
  onPop,
  onStartNow,
  onEndNow,
  onRestart,
  onToggleShadow,
}) => {
  const config = normalizeWhackMoleConfig(cue.whackMoleConfig);
  const secondsLeft = useMoleSecondsLeft(runtime);
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;
  const [padMode, setPadMode] = useState<'whack' | 'pop'>('whack');
  const playing = runtime?.phase === 'playing';
  const poseMode = trackingMode === 'mediapipe' || trackingMode === 'ml5';

  return (
    <div className="space-y-2 text-[11px] text-[#c9d0e0]">
      <div className="bg-[#212530] border border-[#2f4a2a] rounded px-2 py-1 flex items-center justify-between gap-2 tabular-nums">
        <span className="font-bold text-lime-300">{runtime ? PHASE_LABEL[runtime.phase] : 'ยังไม่เริ่ม'}</span>
        <span className="font-mono text-white text-sm font-bold">{secondsLeft} วิ</span>
        <span title="Operator กดทุบ">
          กดทุบ <b className="text-sky-300">{runtime?.whackedByOperator ?? 0}</b>
        </span>
        <span title="เหยียบโดนจากกล้อง">
          เหยียบ <b className="text-emerald-300">{runtime?.whackedByBody ?? 0}</b>
        </span>
        <span>
          หนี <b className="text-rose-300">{runtime?.missed ?? 0}</b>
        </span>
      </div>

      {/* The pad (same holes as the floor) with every control next to it, so nothing needs scrolling mid-game */}
      <div className="grid grid-cols-[1fr_auto] gap-1.5">
        <div className="grid grid-cols-3 gap-1">
          {Array.from({ length: MOLE_HOLE_COUNT }, (_, hole) => (
            <button
              key={hole}
              type="button"
              disabled={!playing}
              onPointerDown={() => (padMode === 'whack' ? onWhack(hole) : onPop(hole))}
              aria-label={`${padMode === 'whack' ? 'ทุบ' : 'เรียกตุ่น'}หลุมที่ ${hole + 1}`}
              className="relative h-[58px] rounded bg-[#28401f] hover:bg-[#32502a] active:ring-2 active:ring-[#ffe14d] overflow-hidden flex items-center justify-center disabled:opacity-50"
            >
              <MoleHole
                getView={() => {
                  const rt = runtimeRef.current;
                  return stageHoleView(rt, hole, rt ? moleElapsed(rt) : 0);
                }}
                moleSrc={config.moleSrc}
                moleHitSrc={config.moleHitSrc}
                className="h-full w-full"
              />
              <span className="absolute left-1 top-0.5 text-[10px] font-mono font-bold text-white/70">{hole + 1}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-1">
          <button type="button" onClick={() => setPadMode('whack')} aria-pressed={padMode === 'whack'} className={`${SIDE_BTN} ${padMode === 'whack' ? 'obs-btn-primary' : 'obs-btn'}`}>
            <Hammer className="w-3.5 h-3.5" aria-hidden="true" /> กดทุบ
          </button>
          <button type="button" onClick={() => setPadMode('pop')} aria-pressed={padMode === 'pop'} className={`${SIDE_BTN} ${padMode === 'pop' ? 'obs-btn-primary' : 'obs-btn'}`}>
            <ArrowUpFromLine className="w-3.5 h-3.5" aria-hidden="true" /> เรียกตุ่น
          </button>
          <span className="flex-1" />
          <button type="button" disabled={runtime?.phase !== 'prep'} onClick={onStartNow} className={`${SIDE_BTN} obs-btn`}>
            <Play className="w-3.5 h-3.5" aria-hidden="true" /> เริ่มเลย
          </button>
          <button type="button" disabled={!runtime || runtime.phase === 'ended'} onClick={onEndNow} className={`${SIDE_BTN} obs-btn`}>
            <Square className="w-3.5 h-3.5" aria-hidden="true" /> จบเลย
          </button>
          <button type="button" onClick={onRestart} className={`${SIDE_BTN} obs-btn`}>
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> เริ่มใหม่
          </button>
        </div>
      </div>
      <p className="text-[10px] text-[#8a92a6] leading-snug">
        คีย์ลัดทุบ: เลข 1–9 แถวบนตามหมายเลขหลุม หรือ Numpad ตามตำแหน่ง — คลิกตุ่นบนจอ Program (Floor) ก็ได้
      </p>

      <div className="flex items-center gap-1 text-[10px] text-[#8a92a6]">
        <Users className="w-3 h-3" aria-hidden="true" /> มือถือออนไลน์ {voters} เครื่อง (คะแนนแยก ไม่นับรวมที่นี่)
      </div>

      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={config.showShadow} onChange={(e) => onToggleShadow(e.target.checked)} className="accent-lime-400" />
        <span className="flex items-center gap-1">
          <Footprints className="w-3.5 h-3.5 text-lime-300" aria-hidden="true" /> แสดงเงาใต้ตัวคนบนพื้น
        </span>
      </label>

      {(!cameraActive || !poseMode) && (
        <div className="flex items-start gap-1.5 bg-amber-950/40 border border-amber-700/50 text-amber-200 rounded p-2 leading-snug">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {!cameraActive
              ? 'กล้องยังไม่เปิด — จะไม่มีเงาและเหยียบตุ่นไม่ได้ (Operator กดทุบแทนได้)'
              : 'โหมดกล้องตอนนี้ไม่เห็นเท้าคน จะใช้จุดที่จับได้จุดเดียวแทน — ถ้ากล้องเห็นเต็มตัว แนะนำ MediaPipe หรือ ml5'}
          </span>
        </div>
      )}
    </div>
  );
};
