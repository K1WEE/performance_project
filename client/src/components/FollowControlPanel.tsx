import React, { useEffect, useState } from 'react';
import { AlertTriangle, Eye, EyeOff, ListOrdered, ScanFace } from 'lucide-react';
import type { FollowPersonUpdate, SceneCue, TrackingMode } from '@shared/types';
import { isFollowObjectVisible } from '@shared/follow';
import { getSocket } from '../lib/socket';
import { FollowObjectsLayer, FollowObjectVisual } from './FollowObjectsLayer';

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
    <div className="bg-white border border-violet-200 rounded-2xl p-4 space-y-3 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-display text-xs font-bold uppercase tracking-[0.14em] text-violet-700 flex items-center gap-1.5">
            <ScanFace className="w-4 h-4" aria-hidden="true" /> FOLLOW OBJECTS (ตามตัวคน)
          </div>
          <p className="text-xs text-slate-600 mt-0.5">
            คนที่เดินเข้ากล้องก่อนได้ Object ลำดับแรก • แสดงบนจอ{' '}
            <span className="font-mono font-bold uppercase text-violet-700">{config?.display ?? 'wall'}</span>
          </p>
        </div>
        <span className="text-xs font-mono font-bold text-slate-700 tabular-nums shrink-0">
          {assigned.size}/{config?.objects.length ?? 0} คน
        </span>
      </div>

      {!cameraActive ? (
        <div className="flex items-start gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span>กล้องยังไม่เปิด — เปิดกล้องในแท็บ Camera ทางขวา (Object จะอยู่ที่จุดเริ่มต้นจนกว่าจะเจอคน)</span>
        </div>
      ) : (
        !poseMode && (
          <div className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-2.5 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>
                โหมดกล้องตอนนี้คือ <span className="font-mono font-bold">{trackingMode}</span> ซึ่งจับตัวคนไม่ได้ —
                ต้องใช้ ml5 หรือ MediaPipe
              </span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => onSwitchTrackingMode('ml5')}
                className="bg-white hover:bg-amber-100 border border-amber-400 font-semibold px-2.5 py-1 rounded-md transition-colors"
              >
                ใช้ ml5.js
              </button>
              <button
                onClick={() => onSwitchTrackingMode('mediapipe')}
                className="bg-white hover:bg-amber-100 border border-amber-400 font-semibold px-2.5 py-1 rounded-md transition-colors"
              >
                ใช้ MediaPipe
              </button>
            </div>
          </div>
        )
      )}

      {!config || config.objects.length === 0 ? (
        <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3">
          ฉากนี้ยังไม่มี Object — กด “แก้ฉากนี้” เพื่อเพิ่มภาพที่จะให้ตามตัวคน
        </div>
      ) : (
        <>
          {/* Live preview of the projector output */}
          <div className="relative aspect-video rounded-xl overflow-hidden bg-slate-800 border border-slate-300">
            <div
              aria-hidden="true"
              className="absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(255,255,255,.35) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.35) 1px, transparent 1px)',
                backgroundSize: '10% 10%',
              }}
            />
            <FollowObjectsLayer cueId={cue.id} config={config} visibility={visibility} showPeople />
            <span className="absolute top-1.5 left-2 text-[10px] font-mono font-bold text-white/70 uppercase tracking-wider">
              Preview • {config.display}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onSetVisible(true)}
              className="bg-violet-600 hover:bg-violet-500 text-white font-display font-bold text-xs px-3 py-2 rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" /> แสดงทั้งหมด
            </button>
            <button
              onClick={() => onSetVisible(false)}
              className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-semibold text-xs px-3 py-2 rounded-lg flex items-center gap-1.5 transition-colors"
            >
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" /> ซ่อนทั้งหมด
            </button>
            <button
              onClick={onResetOrder}
              title="ล้างการจับคู่ แล้วให้คนที่อยู่ในกล้องตอนนี้ได้ Object ใหม่ เรียงจากซ้ายไปขวา"
              className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-semibold text-xs px-3 py-2 rounded-lg flex items-center gap-1.5 transition-colors"
            >
              <ListOrdered className="w-3.5 h-3.5" aria-hidden="true" /> รีเซ็ตลำดับคน
            </button>
          </div>

          <div className="space-y-1.5">
            {config.objects.map((obj, idx) => {
              const visible = isFollowObjectVisible(obj, visibility);
              const tracked = assigned.has(obj.id);
              return (
                <div
                  key={obj.id}
                  className="flex items-center gap-2.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
                >
                  <span className="text-[10px] font-mono font-bold text-slate-500 w-10 shrink-0">คนที่ {idx + 1}</span>
                  <div className="w-8 shrink-0" style={{ containerType: 'inline-size' }}>
                    <FollowObjectVisual obj={{ ...obj, widthPercent: 100 }} index={idx} />
                  </div>
                  <span className="text-sm font-semibold text-slate-900 truncate flex-1 min-w-0">{obj.label}</span>
                  <span
                    className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                      tracked
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : 'bg-slate-100 text-slate-500 border-slate-200'
                    }`}
                  >
                    {tracked ? 'ตามคนอยู่' : 'รอคน'}
                  </span>
                  <button
                    onClick={() => onSetVisible(!visible, obj.id)}
                    aria-pressed={visible}
                    aria-label={`${visible ? 'ซ่อน' : 'แสดง'} ${obj.label}`}
                    className={`text-xs font-bold px-2.5 py-1 rounded-md border flex items-center gap-1 shrink-0 transition-colors ${
                      visible
                        ? 'bg-violet-600 hover:bg-violet-500 text-white border-violet-600'
                        : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-300'
                    }`}
                  >
                    {visible ? (
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {visible ? 'แสดง' : 'ซ่อน'}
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
