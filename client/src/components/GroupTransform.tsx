import React, { useEffect, useRef } from 'react';
import { Move, RefreshCw, Rotate3d, RotateCw } from 'lucide-react';
import type { Point, SceneMappingSurface } from '@shared/types';
import {
  MAX_GROUP_SCALE,
  MAX_TURN,
  MIN_GROUP_SCALE,
  REST_POSE,
  groupBox,
  limitPose,
  poseSurface,
  poseTransform,
  type Corners,
  type GroupPose,
} from '@shared/surfaceMapping';

interface PoseSession {
  /** The surfaces as they were at rest pose; every change is computed from these, so nothing drifts */
  base: SceneMappingSurface[];
  box: Corners;
  pose: GroupPose;
  result: Map<string, Pick<SceneMappingSurface, 'corners' | 'mask'>>;
}

export interface GroupPoseControl {
  count: number;
  pose: GroupPose;
  /** The box around the group, turned along with it */
  corners: Corners;
  center: Point;
  /** Current pose, also right after change() and before the next render */
  read: () => GroupPose;
  change: (patch: Partial<GroupPose>) => void;
  commit: () => void;
}

interface GroupPoseOptions {
  /** Surfaces to treat as one; locked ones stay where they are */
  memberIds: string[];
  /** The newest draft. Rendered state can lag behind it, which would look like an outside edit here. */
  getSurfaces: () => SceneMappingSurface[];
  onDraft: (surfaces: SceneMappingSurface[]) => void;
  onCommit: () => void;
}

/**
 * Moves, scales and turns several surfaces as one board. The pose is remembered until the group is
 * edited some other way (a corner is pulled, undo, another scene), then it starts again from zero.
 */
export function useGroupPose({ memberIds, getSurfaces, onDraft, onCommit }: GroupPoseOptions): GroupPoseControl | null {
  const sessionRef = useRef<PoseSession | null>(null);
  const members = getSurfaces().filter((surface) => memberIds.includes(surface.id) && !surface.locked);
  if (members.length === 0) {
    sessionRef.current = null;
    return null;
  }

  const known = sessionRef.current;
  const untouched =
    known?.result.size === members.length &&
    members.every((surface) => {
      const last = known.result.get(surface.id);
      return last?.corners === surface.corners && last.mask === surface.mask;
    });
  if (!untouched) {
    sessionRef.current = {
      base: members,
      box: groupBox(members),
      pose: REST_POSE,
      result: new Map(members.map((surface) => [surface.id, { corners: surface.corners, mask: surface.mask }])),
    };
  }
  const session = sessionRef.current!;
  const place = poseTransform(session.box, session.pose);
  const corners = session.box.map(place) as Corners;

  return {
    count: members.length,
    pose: session.pose,
    corners,
    center: place({ x: (session.box[0].x + session.box[2].x) / 2, y: (session.box[0].y + session.box[2].y) / 2 }),
    read: () => session.pose,
    change: (patch) => {
      session.pose = limitPose(session.box, { ...session.pose, ...patch });
      const next = poseTransform(session.box, session.pose);
      session.result = new Map(session.base.map((surface) => [surface.id, poseSurface(surface, next, session.pose.scale)]));
      onDraft(getSurfaces().map((surface) => ({ ...surface, ...session.result.get(surface.id) })));
    },
    commit: onCommit,
  };
}

type HandleKind = 'move' | 'roll' | 'scale' | 'turn';

interface GroupHandlesProps {
  control: GroupPoseControl;
  /** Converts a pointer position to wall coordinates; may be outside 0..1 */
  toPoint: (clientX: number, clientY: number) => Point | null;
}

/** Box around the whole group with handles to move, scale, roll and turn it. */
export const GroupHandles: React.FC<GroupHandlesProps> = ({ control, toPoint }) => {
  const latest = useRef(control);
  latest.current = control;
  const dragRef = useRef<{ kind: HandleKind; last: Point; moved: boolean } | null>(null);
  const { corners, center } = control;

  const begin = (kind: HandleKind) => (event: React.PointerEvent) => {
    const point = toPoint(event.clientX, event.clientY);
    if (event.button !== 0 || !point) return;
    event.preventDefault();
    event.stopPropagation();
    // Otherwise a focused field in the side panel would swallow the arrow keys
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { kind, last: point, moved: false };
  };

  const move = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    const point = drag && toPoint(event.clientX, event.clientY);
    if (!drag || !point) return;
    event.stopPropagation();
    const speed = event.shiftKey ? 0.15 : 1;
    const { read, change, center: middle } = latest.current;
    const pose = read();
    const from = { x: (drag.last.x - middle.x) * 16, y: (drag.last.y - middle.y) * 9 };
    const to = { x: (point.x - middle.x) * 16, y: (point.y - middle.y) * 9 };
    if (drag.kind === 'move') {
      change({ x: pose.x + (point.x - drag.last.x) * speed, y: pose.y + (point.y - drag.last.y) * speed });
    } else if (drag.kind === 'turn') {
      // Like pushing a ball: right = face right, up = face up
      change({ yaw: pose.yaw + (point.x - drag.last.x) * 220 * speed, pitch: pose.pitch - (point.y - drag.last.y) * 150 * speed });
    } else if (drag.kind === 'roll') {
      const turned = Math.atan2(from.x * to.y - from.y * to.x, from.x * to.x + from.y * to.y);
      change({ roll: pose.roll + (turned * 180 * speed) / Math.PI });
    } else {
      const ratio = Math.hypot(to.x, to.y) / Math.max(0.05, Math.hypot(from.x, from.y));
      change({ scale: pose.scale * Math.max(0.2, ratio) ** speed });
    }
    drag.last = point;
    drag.moved = true;
  };

  const end = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    event.stopPropagation();
    dragRef.current = null;
    if (drag.moved) latest.current.commit();
  };

  const dragProps = (kind: HandleKind) => ({ onPointerDown: begin(kind), onPointerMove: move, onPointerUp: end, onPointerCancel: end });

  // Arrow keys: one projector pixel per press, Shift = 10
  useEffect(() => {
    let timer = 0;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select')) return;
      const step = event.shiftKey ? 10 : 1;
      const shift = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
      if (!shift) return;
      event.preventDefault();
      const { read, change } = latest.current;
      change({ x: read().x + shift[0] / 1920, y: read().y + shift[1] / 1080 });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        latest.current.commit();
      }, 350);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (timer) {
        window.clearTimeout(timer);
        latest.current.commit();
      }
    };
  }, []);

  // The roll handle stands off the top edge; it stays reachable when the group reaches past the canvas
  const top = { x: (corners[0].x + corners[1].x) / 2, y: (corners[0].y + corners[1].y) / 2 };
  const reach = Math.max(0.01, Math.hypot((top.x - center.x) * 16, (top.y - center.y) * 9));
  const keepIn = (value: number) => Math.max(0.015, Math.min(0.985, value));
  const roll = {
    x: keepIn(top.x + ((top.x - center.x) / reach) * 0.65),
    y: keepIn(top.y + ((top.y - center.y) / reach) * 0.65),
  };
  const at = (p: Point): React.CSSProperties => ({ left: `${p.x * 100}%`, top: `${p.y * 100}%` });
  const knob = 'absolute -translate-x-1/2 -translate-y-1/2 pointer-events-auto touch-none border-2 border-white shadow-lg cursor-grab active:cursor-grabbing';

  return (
    <div className="absolute inset-0 z-30 pointer-events-none">
      <svg className="absolute inset-0 w-full h-full overflow-visible" viewBox="0 0 1 1" preserveAspectRatio="none">
        <polygon
          data-group-box
          points={corners.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="rgba(251,146,60,0.06)"
          stroke="#fb923c"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
          className="pointer-events-auto cursor-move touch-none"
          {...dragProps('move')}
        />
        <line x1={top.x} y1={top.y} x2={roll.x} y2={roll.y} stroke="#fb923c" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      {corners.map((corner, index) => (
        <button
          key={index}
          type="button"
          aria-label={`ย่อขยายทั้งก้อน มุมที่ ${index + 1}`}
          title="ลากเพื่อย่อ/ขยายทั้งก้อน"
          className={`${knob} w-4 h-4 rounded-sm bg-orange-500`}
          style={at(corner)}
          {...dragProps('scale')}
        />
      ))}
      <button type="button" aria-label="หมุนเอียงทั้งก้อน" title="ลากวนรอบเพื่อหมุนเอียงทั้งก้อน" className={`${knob} w-7 h-7 rounded-full bg-orange-500 text-white grid place-items-center`} style={at(roll)} {...dragProps('roll')}>
        <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <button type="button" aria-label="หันมุมมองทั้งก้อน" title="ลากซ้าย/ขวา = หันข้าง • ลากขึ้น/ลง = เงย/ก้ม" className={`${knob} w-10 h-10 rounded-full bg-violet-600 text-white grid place-items-center`} style={at(center)} {...dragProps('turn')}>
        <Rotate3d className="w-5 h-5" aria-hidden="true" />
      </button>
    </div>
  );
};

const POSE_SLIDERS: Array<{ key: 'roll' | 'yaw' | 'pitch' | 'scale'; label: string; min: number; max: number; step: number }> = [
  { key: 'roll', label: 'หมุนเอียง', min: -180, max: 180, step: 0.5 },
  { key: 'yaw', label: 'หันซ้าย ↔ หันขวา', min: -MAX_TURN, max: MAX_TURN, step: 0.5 },
  { key: 'pitch', label: 'ก้ม ↔ เงย', min: -MAX_TURN, max: MAX_TURN, step: 0.5 },
  { key: 'scale', label: 'ขนาด', min: MIN_GROUP_SCALE, max: MAX_GROUP_SCALE, step: 0.01 },
];

/** Exact values for the group pose, in the side panel. */
export const GroupPosePanel: React.FC<{
  control: GroupPoseControl | null;
  lockedCount: number;
  /** Containers of this group that are not on a surface yet, so they would be left behind */
  looseCount: number;
  onIncludeLoose: () => void;
  /** Set when the scene has more surfaces than the box holds */
  onSelectAll?: () => void;
}> = ({ control, lockedCount, looseCount, onIncludeLoose, onSelectAll }) => (
  <div className="space-y-2.5 bg-[#2a211a] border border-orange-700/60 rounded p-3">
    <div className="text-[11px] font-bold text-orange-200 flex items-center gap-1.5">
      <Move className="w-3.5 h-3.5" aria-hidden="true" /> ปรับทั้งก้อน {control && `(${control.count} ชิ้น)`}
    </div>
    {onSelectAll && (
      <button type="button" onClick={onSelectAll} className="w-full rounded py-1.5 px-2 text-[10px] bg-orange-950/60 border border-orange-700/60 text-orange-100">
        ครอบทุกชิ้นในฉากนี้
      </button>
    )}
    {control ? (
      <>
        {POSE_SLIDERS.map(({ key, label, min, max, step }) => (
          <label key={key} className="block text-[10px] text-[#c9bfb4]">
            {label}
            <span className="float-right font-mono text-orange-200 tabular-nums">
              {key === 'scale' ? `${Math.round(control.pose.scale * 100)}%` : `${control.pose[key].toFixed(1)}°`}
            </span>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={control.pose[key]}
              onChange={(event) => {
                control.change({ [key]: Number(event.target.value) });
                control.commit();
              }}
              className="w-full mt-1 accent-orange-400"
            />
          </label>
        ))}
        <button
          type="button"
          onClick={() => {
            control.change(REST_POSE);
            control.commit();
          }}
          className="obs-btn w-full rounded py-1.5 text-[10px] flex items-center justify-center gap-1"
        >
          <RefreshCw className="w-3 h-3" aria-hidden="true" /> กลับไปก่อนหมุน
        </button>
        <div className="text-[9.5px] leading-relaxed text-orange-100/80">
          บนผืนฉาก: ลากในกรอบ = ย้าย • มุมส้ม = ย่อขยาย • ปุ่มส้มด้านบน = หมุนเอียง • ปุ่มม่วงตรงกลาง = หันมุมมอง • Shift = ละเอียด
        </div>
      </>
    ) : (
      <div className="text-[10px] text-[#c9bfb4]">เลือก Surface ที่อยู่ใน Group หรือติ๊กในรายการอย่างน้อย 2 ชิ้น</div>
    )}
    {lockedCount > 0 && <div className="text-[10px] text-amber-200">ล็อกอยู่ {lockedCount} ชิ้น — จะไม่ขยับตามก้อน</div>}
    {looseCount > 0 && (
      <button type="button" onClick={onIncludeLoose} className="w-full rounded py-1.5 px-2 text-[10px] bg-amber-950/60 border border-amber-700/60 text-amber-100">
        ยังมี Container อีก {looseCount} ชิ้นใน Group นี้ — กดเพื่อรวมเข้าก้อน
      </button>
    )}
  </div>
);
