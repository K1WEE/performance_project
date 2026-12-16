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
    amber: 'bg-amber-950/70 text-amber-300 border-amber-700/60',
    rose: 'bg-rose-950/70 text-rose-300 border-rose-700/60',
    emerald: 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60',
    slate: 'bg-[#191b22] text-[#8a92a6] border-[#2e3342]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  );
};

/** "What is the camera detecting right now" strip under the Operator camera controls. */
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
    <div className="bg-[#222631] border border-[#313646] rounded px-2 py-1.5 space-y-1">
      <div className="flex items-center justify-between text-[10px] font-mono font-bold text-[#98a0b3] uppercase">
        <span>{MODE_LABEL[summary.mode]}</span>
        {!fresh && <span className="text-amber-400 normal-case">รอภาพ...</span>}
      </div>
      <div className="flex flex-wrap gap-1">
        {poseMode ? (
          <Chip tone={summary.bodies > 0 ? 'amber' : 'slate'}>คน: {summary.bodies}</Chip>
        ) : (
          <Chip tone="slate">คน: ปิด</Chip>
        )}
        {summary.facesEnabled ? (
          <Chip tone={summary.faces > 0 ? 'rose' : 'slate'}>หน้า: {summary.faces}</Chip>
        ) : (
          <Chip tone="slate">หน้า: ปิด</Chip>
        )}
        <Chip tone={summary.pointerLabels.length > 0 ? 'emerald' : 'slate'}>
          จุด: {summary.pointerLabels.length > 0 ? summary.pointerLabels.join(', ') : '0'}
        </Chip>
      </div>
      {faceProblem && summary.faceStatus && (
        <div
          className={`text-[10px] leading-snug ${
            summary.faceStatus.startsWith('Face Error') ? 'text-rose-300' : 'text-amber-300'
          }`}
        >
          {summary.faceStatus}
        </div>
      )}
    </div>
  );
};
