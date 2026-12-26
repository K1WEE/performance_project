import React, { useEffect, useState } from 'react';
import { AlertTriangle, Eye, EyeOff, ListOrdered, ScanFace } from 'lucide-react';
import type { FollowPersonUpdate, SceneCue, TrackingMode } from '@shared/types';
import { isFollowObjectVisible, shouldHideFollowWhenOutOfFrame } from '@shared/follow';
import { getSocket } from '../lib/socket';
import { FollowObjectVisual } from './FollowObjectsLayer';

interface FollowControlPanelProps {
  cue: SceneCue;
  visibility: Record<string, boolean>;
  cameraActive: boolean;
  trackingMode: TrackingMode;
  onSetVisible: (visible: boolean, objectId?: string) => void;
  onResetOrder: () => void;
  onSwitchTrackingMode: (mode: TrackingMode) => void;
}

/** objectIds currently assigned to a person, refreshed a few times per second (not every frame). */
function useAssignedObjectIds(): Set<string> {
  const [assigned, setAssigned] = useState<Set<string>>(new Set());
  useEffect(() => {
    const socket = getSocket();
    let latest: { ids: string[]; at: number } = { ids: [], at: 0 };
    const onPeople = (payload: { people: FollowPersonUpdate[] }) => {
      latest = { ids: (payload.people ?? []).map((p) => p.objectId), at: Date.now() };
    };
    socket.on('follow:people', onPeople);
    const timer = window.setInterval(() => {
      const ids = Date.now() - latest.at < 1000 ? latest.ids : [];
      setAssigned((prev) => {
        const same = prev.size === ids.length && ids.every((id) => prev.has(id));
        return same ? prev : new Set(ids);
      });
    }, 250);
    return () => {
      socket.off('follow:people', onPeople);
      window.clearInterval(timer);
    };
  }, []);
  return assigned;
}

export const FollowControlPanel: React.FC<FollowControlPanelProps> = ({
  cue,
  visibility,
  cameraActive,
  trackingMode,
  onSetVisible,
  onResetOrder,
  onSwitchTrackingMode,
}) => {
  const assigned = useAssignedObjectIds();
  const config = cue.followConfig;
  const poseMode = trackingMode === 'mediapipe' || trackingMode === 'ml5';

  return (
    <div className="space-y-2.5 text-[11px]">
      <div className="flex items-center justify-between gap-2">
        <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-violet-300 flex items-center gap-1.5">
          <ScanFace className="w-3.5 h-3.5" aria-hidden="true" />
          <span>FOLLOW ({config?.display ?? 'wall'})</span>
          {shouldHideFollowWhenOutOfFrame(config) && (
            <span className="text-[9px] bg-violet-950/80 border border-violet-700/60 text-violet-200 px-1.5 py-0.5 rounded normal-case font-sans">
              Auto-hide ขอบเฟรม
            </span>
          )}
        </div>
        <span className="text-[10px] font-mono font-bold text-[#cfd5e3] tabular-nums">
          {assigned.size}/{config?.objects.length ?? 0} คน
        </span>
      </div>

      {!cameraActive ? (
        <div className="flex items-start gap-1.5 text-[10.5px] text-amber-200 bg-amber-950/60 border border-amber-700/60 rounded p-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
          <span>กล้องยังไม่เปิด — กด Start Camera เพื่อเริ่มจับตัวคน</span>
        </div>
      ) : (
        !poseMode && (
          <div className="text-[10.5px] text-amber-200 bg-amber-950/60 border border-amber-700/60 rounded p-2 space-y-1.5">
            <div className="flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
              <span>
                โหมด <span className="font-mono font-bold">{trackingMode}</span> จับคนไม่ได้ — ต้องใช้ ml5 หรือ MediaPipe
              </span>
            </div>
            <div className="flex gap-1.5">
              <button
                onClick={() => onSwitchTrackingMode('ml5')}
                className="obs-btn px-2 py-0.5 rounded text-[10px] font-semibold"
              >
                ใช้ ml5.js
              </button>
              <button
                onClick={() => onSwitchTrackingMode('mediapipe')}
                className="obs-btn px-2 py-0.5 rounded text-[10px] font-semibold"
              >
                ใช้ MediaPipe
              </button>
            </div>
          </div>
        )
      )}

      {!config || config.objects.length === 0 ? (
        <div className="text-[11px] text-[#98a0b3] bg-[#222631] border border-[#313646] rounded p-2.5">
          ฉากนี้ยังไม่มี Object — กด Properties เพื่อเพิ่มภาพที่จะให้ตามตัวคน
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => onSetVisible(true)}
              className="bg-violet-600 hover:bg-violet-500 text-white font-bold text-[10.5px] px-2 py-1 rounded flex items-center gap-1"
            >
              <Eye className="w-3 h-3" aria-hidden="true" /> แสดงทั้งหมด
            </button>
            <button
              onClick={() => onSetVisible(false)}
              className="obs-btn text-[10.5px] font-semibold px-2 py-1 rounded flex items-center gap-1"
            >
              <EyeOff className="w-3 h-3" aria-hidden="true" /> ซ่อนทั้งหมด
            </button>
            <button
              onClick={onResetOrder}
              title="ล้างการจับคู่ แล้วให้คนที่อยู่ในกล้องตอนนี้ได้ Object ใหม่ เรียงจากซ้ายไปขวา"
              className="obs-btn text-[10.5px] font-semibold px-2 py-1 rounded flex items-center gap-1"
            >
              <ListOrdered className="w-3 h-3" aria-hidden="true" /> รีเซ็ตลำดับ
            </button>
          </div>

          <div className="space-y-1">
            {config.objects.map((obj, idx) => {
              const visible = isFollowObjectVisible(obj, visibility);
              const tracked = assigned.has(obj.id);
              return (
                <div
                  key={obj.id}
                  className="flex items-center gap-2 bg-[#222631] border border-[#313646] rounded px-2 py-1"
                >
                  <span className="text-[9.5px] font-mono font-bold text-[#8a92a6] w-8 shrink-0">
                    #{idx + 1}
                  </span>
                  <div className="w-6 shrink-0" style={{ containerType: 'inline-size' }}>
                    <FollowObjectVisual obj={{ ...obj, widthPercent: 100 }} index={idx} />
                  </div>
                  <span className="text-[11px] font-semibold text-[#eceff6] truncate flex-1 min-w-0">
                    {obj.label}
                  </span>
                  <span
                    className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                      tracked
                        ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
                        : 'bg-[#191b22] text-[#7c8497] border-[#2d3240]'
                    }`}
                  >
                    {tracked ? 'TRACK' : 'WAIT'}
                  </span>
                  <button
                    onClick={() => onSetVisible(!visible, obj.id)}
                    aria-pressed={visible}
                    aria-label={`${visible ? 'ซ่อน' : 'แสดง'} ${obj.label}`}
                    className={`p-1 rounded border shrink-0 transition-colors ${
                      visible
                        ? 'bg-violet-600/80 hover:bg-violet-500 text-white border-violet-500'
                        : 'obs-btn text-[#8a92a6]'
                    }`}
                  >
                    {visible ? (
                      <Eye className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <EyeOff className="w-3 h-3" aria-hidden="true" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
