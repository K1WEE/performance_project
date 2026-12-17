import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Flame, Hand, RotateCcw, SkipForward } from 'lucide-react';
import type { CampfireGesture, CampfirePhase, CampfireRuntimeState, SceneCue, TrackingMode } from '@shared/types';
import {
  CAMPFIRE_PHASE_LABELS,
  CAMPFIRE_PHASE_ORDER,
  CAMPFIRE_STAGE_COUNT,
  CAMPFIRE_STAGE_LABELS,
  normalizeCampfireConfig,
} from '@shared/campfire';

export interface CampfireGestureLog {
  gesture: CampfireGesture;
  hand: 'left' | 'right';
  at: number;
  /** false = seen, but this step doesn't use that gesture */
  accepted: boolean;
}

interface CampfireControlPanelProps {
  cue: SceneCue;
  runtime: CampfireRuntimeState | null;
  cameraActive: boolean;
  trackingMode: TrackingMode;
  lastGesture: CampfireGestureLog | null;
  onAdvance: () => void;
  onReset: () => void;
  onSwitchTrackingMode: (mode: TrackingMode) => void;
  onSensitivityChange: (value: number) => void;
}

/** What the Operator's main button does in each step (same as the right gesture) */
const ADVANCE_LABEL: Record<CampfirePhase, string> = {
  collect: '+1 ฟืน',
  fire: 'ให้ปลาโผล่เลย',
  fish: 'ลากปลามาปิ้ง',
  grill: 'ข้ามเวลา — สุกทันที',
  cooked: 'กัด 1 คำ',
  eating: 'กัด 1 คำ',
  done: 'จบฉากแล้ว',
};

/** The gesture the performer should do now */
const GESTURE_NOW: Record<CampfirePhase, string> = {
  collect: 'กวาดแขนขึ้นเร็วๆ',
  fire: '— (รอปลาโผล่)',
  fish: 'กวาดแขน ขึ้นหรือด้านข้าง',
  grill: '— (รอนับถอยหลัง)',
  cooked: 'กวาดแขนขึ้น (กิน)',
  eating: 'กวาดแขนขึ้น (กิน)',
  done: '—',
};

const GESTURE_NAME: Record<CampfireGesture, string> = { up: 'กวาดขึ้น', side: 'กวาดด้านข้าง' };

/** Steps shown in the checklist ('done' is the end state, not a step) */
const STEPS = CAMPFIRE_PHASE_ORDER.filter((p) => p !== 'done');

export const CampfireControlPanel: React.FC<CampfireControlPanelProps> = ({
  cue,
  runtime,
  cameraActive,
  trackingMode,
  lastGesture,
  onAdvance,
  onReset,
  onSwitchTrackingMode,
  onSensitivityChange,
}) => {
  const config = normalizeCampfireConfig(cue.campfireConfig);
  const poseMode = trackingMode === 'mediapipe' || trackingMode === 'ml5';
  const phase = runtime?.phase ?? 'collect';
  const phaseIdx = CAMPFIRE_PHASE_ORDER.indexOf(phase);
  const [sensitivity, setSensitivity] = useState(config.swipeSensitivity);
  useEffect(() => setSensitivity(config.swipeSensitivity), [config.swipeSensitivity]);

  // Re-render a few times a second so "x วินาทีที่แล้ว" stays current
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!lastGesture) return;
    const t = window.setInterval(() => setTick((n) => n + 1), 500);
    return () => window.clearInterval(t);
  }, [lastGesture]);

  const detail = (step: CampfirePhase): string | null => {
    if (!runtime) return null;
    if (step === 'collect') return `${runtime.woodCollected}/${runtime.woodTotal} ชิ้น`;
    if (step === 'grill' && phase === 'grill')
      return `เหลือ ${runtime.remainingSec}s • ${CAMPFIRE_STAGE_LABELS[runtime.cookStage]} (${runtime.cookStage + 1}/${CAMPFIRE_STAGE_COUNT})`;
    if (step === 'grill') return `${runtime.grillSec}s`;
    if (step === 'eating') return `${runtime.bites}/${runtime.biteTotal} คำ`;
    return null;
  };

  const gestureAge = lastGesture ? (Date.now() - lastGesture.at) / 1000 : null;
  const gestureFresh = gestureAge !== null && gestureAge < 1.2;

  return (
    <div className="space-y-2.5 text-[11px]">
      <div className="flex items-center justify-between gap-2">
        <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-orange-300 flex items-center gap-1.5">
          <Flame className="w-3.5 h-3.5" aria-hidden="true" />
          <span>CAMPFIRE ({config.display})</span>
        </div>
        <span className="text-[10px] font-mono font-bold text-[#cfd5e3]">
          {phase === 'done' ? 'จบแล้ว' : `ขั้น ${Math.min(phaseIdx + 1, STEPS.length)}/${STEPS.length}`}
        </span>
      </div>

      {!cameraActive ? (
        <div className="flex items-start gap-1.5 text-[10.5px] text-amber-200 bg-amber-950/60 border border-amber-700/60 rounded p-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
          <span>กล้องยังไม่เปิด — กด Start Camera เพื่อจับท่าแขน (หรือกดปุ่มด้านล่างแทนท่า)</span>
        </div>
      ) : (
        !poseMode && (
          <div className="text-[10.5px] text-amber-200 bg-amber-950/60 border border-amber-700/60 rounded p-2 space-y-1.5">
            <div className="flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
              <span>
                โหมด <span className="font-mono font-bold">{trackingMode}</span> จับแขนไม่ได้ — ต้องใช้ ml5 หรือ MediaPipe
              </span>
            </div>
            <div className="flex gap-1.5">
              <button onClick={() => onSwitchTrackingMode('mediapipe')} className="obs-btn px-2 py-0.5 rounded text-[10px] font-semibold">
                ใช้ MediaPipe
              </button>
              <button onClick={() => onSwitchTrackingMode('ml5')} className="obs-btn px-2 py-0.5 rounded text-[10px] font-semibold">
                ใช้ ml5.js
              </button>
            </div>
          </div>
        )
      )}

      {/* Step checklist */}
      <ol className="space-y-1" aria-label="ขั้นตอนของฉาก">
        {STEPS.map((step, i) => {
          const isDone = phase === 'done' || i < phaseIdx;
          const isNow = step === phase;
          const extra = detail(step);
          return (
            <li
              key={step}
              aria-current={isNow ? 'step' : undefined}
              className={`flex items-center gap-2 rounded px-2 py-1 border ${
                isNow
                  ? 'bg-orange-950/60 border-orange-600/70 text-white'
                  : isDone
                  ? 'bg-[#1f2430] border-[#2d3240] text-[#9aa3b6]'
                  : 'bg-[#1b1e26] border-[#262a35] text-[#6f778b]'
              }`}
            >
              <span
                className={`w-4 h-4 shrink-0 rounded-full flex items-center justify-center text-[9px] font-bold ${
                  isDone ? 'bg-emerald-600 text-white' : isNow ? 'bg-orange-500 text-white' : 'bg-[#2b303d] text-[#8a92a6]'
                }`}
              >
                {isDone ? <Check className="w-2.5 h-2.5" aria-hidden="true" /> : i + 1}
              </span>
              <span className="flex-1 min-w-0 truncate font-semibold">{CAMPFIRE_PHASE_LABELS[step]}</span>
              {extra && <span className="font-mono text-[10px] tabular-nums shrink-0">{extra}</span>}
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap gap-1.5">
        <button
          onClick={onAdvance}
          disabled={!runtime || phase === 'done'}
          title="ทำแทนท่าของนักแสดง 1 ครั้ง"
          className="bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white font-bold text-[11px] px-2.5 py-1 rounded flex items-center gap-1"
        >
          <SkipForward className="w-3 h-3" aria-hidden="true" /> {ADVANCE_LABEL[phase]}
        </button>
        <button
          onClick={onReset}
          disabled={!runtime}
          className="obs-btn text-[11px] font-semibold px-2 py-1 rounded flex items-center gap-1 disabled:opacity-40"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" /> เริ่มฉากนี้ใหม่
        </button>
      </div>

      {/* Gesture monitor */}
      <div className="bg-[#222631] border border-[#313646] rounded p-2 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#98a0b3]">ท่าที่ต้องทำตอนนี้</span>
          <span className="font-semibold text-orange-200">{GESTURE_NOW[phase]}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#98a0b3] flex items-center gap-1">
            <Hand className="w-3 h-3" aria-hidden="true" /> ท่าล่าสุดที่กล้องเห็น
          </span>
          {lastGesture ? (
            <span
              className={`font-semibold tabular-nums ${
                gestureFresh ? (lastGesture.accepted ? 'text-emerald-300' : 'text-amber-300') : 'text-[#cfd5e3]'
              }`}
            >
              {GESTURE_NAME[lastGesture.gesture]} ({lastGesture.hand === 'left' ? 'มือซ้าย' : 'มือขวา'}) •{' '}
              {lastGesture.accepted ? 'นับแล้ว' : 'ขั้นนี้ไม่ใช้'} • {gestureAge!.toFixed(1)}s
            </span>
          ) : (
            <span className="text-[#6f778b]">ยังไม่มี</span>
          )}
        </div>
        <div>
          <label className="flex justify-between text-[10.5px] text-[#b8c0d4] mb-0.5">
            <span>ความไวการจับท่า</span>
            <span className="font-mono tabular-nums text-white">{sensitivity}/10</span>
          </label>
          <input
            type="range"
            min={1}
            max={10}
            value={sensitivity}
            aria-label="ความไวการจับท่ากวาดแขน"
            onChange={(e) => setSensitivity(Number(e.target.value))}
            onPointerUp={() => onSensitivityChange(sensitivity)}
            onKeyUp={() => onSensitivityChange(sensitivity)}
            className="w-full accent-orange-500"
          />
          <div className="flex justify-between text-[9.5px] text-[#7c8497]">
            <span>ต้องกวาดแรง</span>
            <span>ขยับนิดเดียวก็นับ</span>
          </div>
        </div>
      </div>
    </div>
  );
};
