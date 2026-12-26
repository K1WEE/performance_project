import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownToLine, Hand, RotateCcw, Square, Users, X } from 'lucide-react';
import type { AdBreakRuntimeState, SceneCue, TrackingMode } from '@shared/types';
import { formatAdTime, normalizeAdBreakConfig } from '@shared/adBreak';

interface AdBreakControlPanelProps {
  cue: SceneCue;
  runtime: AdBreakRuntimeState | null;
  cameraActive: boolean;
  trackingMode: TrackingMode;
  voters: number;
  onForceDrop: (count: number, objectIndex?: number) => void;
  onEndNow: () => void;
  onRestart: () => void;
  onClose: () => void;
  onToggleOutline: (on: boolean) => void;
}

/** Operator tab for a live ad break: timer, score, test drops and manual controls */
export const AdBreakControlPanel: React.FC<AdBreakControlPanelProps> = ({
  cue,
  runtime,
  cameraActive,
  trackingMode,
  voters,
  onForceDrop,
  onEndNow,
  onRestart,
  onClose,
  onToggleOutline,
}) => {
  const config = normalizeAdBreakConfig(cue.adBreakConfig);
  const [receivedAt, setReceivedAt] = useState(() => performance.now());
  const [now, setNow] = useState(() => performance.now());

  useEffect(() => setReceivedAt(performance.now()), [runtime?.elapsedMs, runtime?.runId]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(t);
  }, []);

  const playing = runtime?.phase === 'playing';
  const elapsedSec = runtime ? (playing ? (runtime.elapsedMs + now - receivedAt) / 1000 : runtime.durationSec) : 0;
  const leftSec = runtime ? Math.max(0, runtime.durationSec - elapsedSec) : config.durationSec;
  const pct = runtime ? Math.min(100, (elapsedSec / runtime.durationSec) * 100) : 0;
  const poseMode = trackingMode === 'mediapipe' || trackingMode === 'ml5';

  return (
    <div className="space-y-2 text-[11px] text-[#c9d0e0]">
      <div className="bg-[#212530] border border-[#3d3a26] rounded p-2 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-bold text-[#facc15]">
            {runtime ? (playing ? 'โฆษณากำลังเล่น' : 'โฆษณาจบแล้ว — ปุ่ม X ขึ้นแล้ว') : 'ยังไม่เริ่ม'}
          </span>
          <span className="font-mono tabular-nums text-white">{formatAdTime(leftSec)}</span>
        </div>
        <div className="h-1.5 bg-[#3a3f4f] rounded overflow-hidden">
          <div className="h-full bg-[#ffcc00]" style={{ width: `${pct}%` }} />
        </div>
        <div className="grid grid-cols-4 gap-1 text-center font-mono tabular-nums">
          {[
            ['กด', runtime?.taps ?? 0, 'text-sky-300'],
            ['หล่น', runtime?.dropped ?? 0, 'text-white'],
            ['รับได้', runtime?.caught ?? 0, 'text-emerald-300'],
            ['พลาด', runtime?.missed ?? 0, 'text-rose-300'],
          ].map(([label, value, color]) => (
            <div key={label as string} className="bg-[#1a1d24] rounded py-1">
              <div className={`text-sm font-bold ${color}`}>{value}</div>
              <div className="text-[9.5px] text-[#8a92a6] font-sans">{label}</div>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-1 text-[10px] text-[#8a92a6]">
          <Users className="w-3 h-3" aria-hidden="true" /> ผู้ชมออนไลน์ {voters} คน
        </div>
      </div>

      {(!cameraActive || !poseMode) && (
        <div className="flex items-start gap-1.5 bg-amber-950/40 border border-amber-700/50 text-amber-200 rounded p-2 leading-snug">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {!cameraActive
              ? 'กล้องยังไม่เปิด — ระบบจะไม่รู้ว่านักแสดงรับของได้ (คลิกของบนจอ Program แทนได้)'
              : 'โหมดกล้องตอนนี้จับโครงร่างตัวคนไม่ได้ — เปลี่ยนเป็น MediaPipe หรือ ml5 ในแท็บ Camera'}
          </span>
        </div>
      )}

      <div className="space-y-1">
        <div className="text-[10px] text-[#8a92a6] font-semibold">ทดสอบปล่อยของ (แทนคนดู)</div>
        <div className="grid grid-cols-2 gap-1">
          <button type="button" disabled={!playing} onClick={() => onForceDrop(1)} className="obs-btn rounded px-2 py-1.5 flex items-center justify-center gap-1 disabled:opacity-40">
            <ArrowDownToLine className="w-3.5 h-3.5" aria-hidden="true" /> สุ่ม 1 ชิ้น
          </button>
          <button type="button" disabled={!playing} onClick={() => onForceDrop(5)} className="obs-btn rounded px-2 py-1.5 flex items-center justify-center gap-1 disabled:opacity-40">
            <ArrowDownToLine className="w-3.5 h-3.5" aria-hidden="true" /> สุ่ม 5 ชิ้น
          </button>
        </div>
        <div className="flex flex-wrap gap-1">
          {config.objects.map((obj, i) => (
            <button
              key={obj.id}
              type="button"
              disabled={!playing}
              onClick={() => onForceDrop(1, i)}
              title={obj.label}
              className="obs-btn rounded p-1 w-9 h-9 flex items-center justify-center disabled:opacity-40"
            >
              {obj.src ? <img src={obj.src} alt={obj.label} className="max-w-full max-h-full object-contain" /> : <span>{i + 1}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1">
        <button type="button" onClick={onRestart} className="obs-btn rounded px-2 py-1.5 flex items-center justify-center gap-1">
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> เริ่มใหม่
        </button>
        <button type="button" disabled={!playing} onClick={onEndNow} className="obs-btn rounded px-2 py-1.5 flex items-center justify-center gap-1 disabled:opacity-40">
          <Square className="w-3.5 h-3.5" aria-hidden="true" /> จบเลย
        </button>
        <button type="button" onClick={onClose} className="obs-btn rounded px-2 py-1.5 flex items-center justify-center gap-1">
          <X className="w-3.5 h-3.5" aria-hidden="true" /> กด X
        </button>
      </div>

      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={config.showBodyOutline}
          onChange={(e) => onToggleOutline(e.target.checked)}
          className="accent-cyan-400"
        />
        <span className="flex items-center gap-1">
          <Hand className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" /> โชว์โครงร่างตัวคนบนจอ (ตอนซ้อม)
        </span>
      </label>
    </div>
  );
};
