import React, { useEffect, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { TrackingMode } from '@shared/types';

/** Written by the camera loop every frame, read here a few times per second */
export interface DetectionSummary {
  /** Date.now() of the last processed frame, 0 = none yet */
  at: number;
  mode: TrackingMode;
  bodies: number;
  faces: number;
  facesEnabled: boolean;
  faceStatus: string;
  pointerLabels: string[];
}

export const EMPTY_DETECTION_SUMMARY: DetectionSummary = {
  at: 0,
  mode: 'mediapipe',
  bodies: 0,
  faces: 0,
  facesEnabled: false,
  faceStatus: '',
  pointerLabels: [],
};

const MODE_LABEL: Record<TrackingMode, string> = {
  ml5: 'ml5 BodyPose',
  mediapipe: 'MediaPipe Pose',
  color: 'Color Prop',
  motion: 'Motion Diff',
};

const Chip: React.FC<{ tone: 'amber' | 'rose' | 'emerald' | 'slate'; children: React.ReactNode }> = ({
  tone,
  children,
}) => {
  const tones = {
    amber: 'bg-amber-100 text-amber-900 border-amber-300',
    rose: 'bg-rose-100 text-rose-900 border-rose-300',
    emerald: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    slate: 'bg-slate-100 text-slate-500 border-slate-200',
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold ${tones[tone]}`}>
      {children}
    </span>
  );
};

/** "What is the camera detecting right now" strip under the Operator camera view. */
export const CameraDetectionSummary: React.FC<{
  summaryRef: MutableRefObject<DetectionSummary>;
  cameraActive: boolean;
}> = ({ summaryRef, cameraActive }) => {
  const [summary, setSummary] = useState<DetectionSummary>(summaryRef.current);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = summaryRef.current;
      setSummary((prev) => {
        const fresh = Date.now() - next.at < 1000;
        const prevFresh = Date.now() - prev.at < 1000;
        const same =
          fresh === prevFresh &&
          prev.mode === next.mode &&
          prev.bodies === next.bodies &&
          prev.faces === next.faces &&
          prev.facesEnabled === next.facesEnabled &&
          prev.faceStatus === next.faceStatus &&
          prev.pointerLabels.join('|') === next.pointerLabels.join('|');
        return same ? prev : { ...next };
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [summaryRef]);

  if (!cameraActive) return null;

  const fresh = Date.now() - summary.at < 1000;
  const poseMode = summary.mode === 'ml5' || summary.mode === 'mediapipe';
  const faceProblem = summary.facesEnabled && !summary.faceStatus.startsWith('Face: Ready (Offline)');

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 space-y-1.5">
      <div className="flex items-center justify-between text-[11px] font-mono font-bold text-slate-600 uppercase tracking-wider">
        <span>กำลังตรวจจับ • {MODE_LABEL[summary.mode]}</span>
        {!fresh && <span className="text-amber-700 normal-case">รอภาพจากกล้อง...</span>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {poseMode ? (
          <Chip tone={summary.bodies > 0 ? 'amber' : 'slate'}>คน: {summary.bodies}</Chip>
        ) : (
          <Chip tone="slate">คน: โหมดนี้ไม่จับคน</Chip>
        )}
        {summary.facesEnabled ? (
          <Chip tone={summary.faces > 0 ? 'rose' : 'slate'}>ใบหน้า: {summary.faces}</Chip>
        ) : (
          <Chip tone="slate">ใบหน้า: ปิดอยู่</Chip>
        )}
        <Chip tone={summary.pointerLabels.length > 0 ? 'emerald' : 'slate'}>
          จุด Tracking: {summary.pointerLabels.length > 0 ? summary.pointerLabels.join(', ') : 'ไม่พบ'}
        </Chip>
      </div>
      {faceProblem && summary.faceStatus && (
        <div
          className={`text-[11px] leading-snug ${
            summary.faceStatus.startsWith('Face Error') ? 'text-rose-800' : 'text-amber-800'
          }`}
        >
          {summary.faceStatus}
        </div>
      )}
    </div>
  );
};
