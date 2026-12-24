import React, { useEffect, useMemo, useRef } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Circle,
  Copy,
  Eye,
  EyeOff,
  Grid3x3,
  Lock,
  Move,
  Plus,
  RefreshCw,
  Rotate3d,
  Scissors,
  Square,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import type { MediaAsset, Point, SceneContainer, SceneMappingSurface } from '@shared/types';
import {
  MAX_MESH_CELLS,
  createMesh,
  isEmptyFrame,
  limitMove,
  maskPreset,
  meshCornerIndex,
  meshHandlePoints,
  moveSurfaceHandle,
  surfaceProjector,
  translateSurface,
  type SurfaceHandle,
} from '@shared/surfaceMapping';

/** 'group' = move, scale and turn several surfaces as one (see GroupTransform) */
export type MapTool = 'corner' | 'mesh' | 'mask' | 'group';

const CORNER_NAMES = ['TL', 'TR', 'BR', 'BL'];
const toSvg = (points: Point[]) => points.map((p) => `${p.x},${p.y}`).join(' ');

/** Outline of a surface following its mesh. */
function outlinePoints(surface: SceneMappingSurface): Point[] {
  if (!surface.mesh) return surface.corners;
  const project = surfaceProjector(surface);
  const steps = 24;
  const along = (at: (t: number) => Point) => Array.from({ length: steps }, (_, i) => at(i / steps));
  return [
    ...along((t) => project(t, 0)),
    ...along((t) => project(1, t)),
    ...along((t) => project(1 - t, 1)),
    ...along((t) => project(0, 1 - t)),
  ];
}

function meshLines(surface: SceneMappingSurface): Point[][] {
  const { mesh } = surface;
  if (!mesh) return [];
  const project = surfaceProjector(surface);
  const steps = 32;
  const line = (at: (t: number) => Point) => Array.from({ length: steps + 1 }, (_, i) => at(i / steps));
  return [
    ...Array.from({ length: mesh.cols - 1 }, (_, i) => line((t) => project((i + 1) / mesh.cols, t))),
    ...Array.from({ length: mesh.rows - 1 }, (_, i) => line((t) => project(t, (i + 1) / mesh.rows))),
  ];
}

/** Outlines, mesh and mask lines. Used in the Builder and projected on the real object in Align mode. */
export const SurfaceGuides: React.FC<{
  surfaces: SceneMappingSurface[];
  selectedId: string | null;
  strokePx?: number;
}> = ({ surfaces, selectedId, strokePx = 1.5 }) => (
  <svg
    className="absolute inset-0 z-[9] w-full h-full pointer-events-none overflow-visible"
    viewBox="0 0 1 1"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    {surfaces
      .filter((surface) => surface.visible !== false)
      .map((surface) => {
        const selected = surface.id === selectedId;
        const common = { fill: 'none', vectorEffect: 'non-scaling-stroke' as const };
        return (
          <g key={surface.id}>
            <polygon
              points={toSvg(outlinePoints(surface))}
              stroke={selected ? '#38bdf8' : 'rgba(226,232,240,.7)'}
              strokeWidth={selected ? strokePx * 1.6 : strokePx}
              strokeDasharray={selected ? undefined : `${strokePx * 5} ${strokePx * 4}`}
              {...common}
            />
            {selected &&
              meshLines(surface).map((points, i) => (
                <polyline key={i} points={toSvg(points)} stroke="#c4b5fd" strokeWidth={strokePx} {...common} />
              ))}
            {selected && surface.mask && surface.mask.points.length > 1 && (
              <polygon points={toSvg(surface.mask.points)} stroke="#fbbf24" strokeWidth={strokePx * 1.3} {...common} />
            )}
          </g>
        );
      })}
  </svg>
);

interface DragSession {
  handle: SurfaceHandle;
  surfaceId: string;
  origin: SceneMappingSurface[];
  last: Point;
  delta: Point;
  moved: boolean;
}

interface MappingHandlesProps {
  surfaces: SceneMappingSurface[];
  selectedId: string | null;
  tool: MapTool;
  handle: SurfaceHandle;
  maskDrawing: boolean;
  moveGroup: boolean;
  /** Converts a pointer position to wall coordinates; may be outside 0..1 */
  toPoint: (clientX: number, clientY: number) => Point | null;
  onSelect: (surfaceId: string | null) => void;
  onHandle: (handle: SurfaceHandle) => void;
  /** false = close the outline and store it */
  onMaskDrawing: (drawing: boolean) => void;
  /** Live change while dragging */
  onDraft: (surfaces: SceneMappingSurface[]) => void;
  /** Store the current draft */
  onCommit: () => void;
}

/** Interactive layer of Map mode: pick and move surfaces, drag corner / mesh / mask points. */
export const MappingHandles: React.FC<MappingHandlesProps> = (props) => {
  const { surfaces, selectedId, tool, handle, maskDrawing, moveGroup, toPoint, onSelect, onHandle, onMaskDrawing, onDraft, onCommit } = props;
  const latest = useRef(props);
  latest.current = props;
  const dragRef = useRef<DragSession | null>(null);
  const selected = surfaces.find((surface) => surface.id === selectedId && surface.visible !== false) ?? null;

  const replace = (next: SceneMappingSurface) =>
    onDraft(surfaces.map((surface) => (surface.id === next.id ? next : surface)));

  const begin = (event: React.PointerEvent, surface: SceneMappingSurface, nextHandle: SurfaceHandle) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    // preventDefault keeps focus on a field in the side panel, which would then swallow the arrow keys.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    onSelect(surface.id);
    onHandle(nextHandle);
    const point = toPoint(event.clientX, event.clientY);
    if (surface.locked || !point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      handle: nextHandle,
      surfaceId: surface.id,
      origin: surfaces,
      last: point,
      delta: { x: 0, y: 0 },
      moved: false,
    };
  };

  const move = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    const point = drag && toPoint(event.clientX, event.clientY);
    if (!drag || !point) return;
    const speed = event.shiftKey ? 0.15 : 1;
    drag.delta = {
      x: drag.delta.x + (point.x - drag.last.x) * speed,
      y: drag.delta.y + (point.y - drag.last.y) * speed,
    };
    drag.last = point;
    const origin = drag.origin.find((surface) => surface.id === drag.surfaceId);
    if (!origin) return;

    const instanceId = !drag.handle && moveGroup ? origin.group?.instanceId : undefined;
    if (instanceId) {
      const inGroup = (surface: SceneMappingSurface) => surface.group?.instanceId === instanceId && !surface.locked;
      const delta = limitMove(drag.origin.filter(inGroup), drag.delta);
      onDraft(drag.origin.map((surface) => (inGroup(surface) ? translateSurface(surface, delta) : surface)));
    } else {
      const next = moveSurfaceHandle(origin, drag.handle, drag.delta);
      if (!next) return;
      onDraft(drag.origin.map((surface) => (surface.id === next.id ? next : surface)));
    }
    drag.moved = true;
  };

  const end = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.moved) onCommit();
  };

  const addMaskPoint = (event: React.PointerEvent) => {
    if (!selected || selected.locked) return;
    const point = toPoint(event.clientX, event.clientY);
    if (!point) return;
    event.stopPropagation();
    const mask = selected.mask ?? { points: [], feather: 0, invert: false };
    replace({ ...selected, mask: { ...mask, points: [...mask.points, point] } });
  };

  const removeMaskPoint = (index: number) => {
    if (!selected?.mask || selected.locked || selected.mask.points.length <= 3) return;
    replace({ ...selected, mask: { ...selected.mask, points: selected.mask.points.filter((_, i) => i !== index) } });
    onHandle(null);
    onCommit();
  };

  // Arrow keys: one projector pixel per press, Shift = 10
  useEffect(() => {
    let timer = 0;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select')) return;
      const current = latest.current;
      const surface = current.surfaces.find((candidate) => candidate.id === current.selectedId);
      // With the group tool the arrow keys move the whole group (GroupHandles)
      if (!surface || surface.locked || current.maskDrawing || current.tool === 'group') return;
      const direction = {
        ArrowLeft: { x: -1, y: 0 },
        ArrowRight: { x: 1, y: 0 },
        ArrowUp: { x: 0, y: -1 },
        ArrowDown: { x: 0, y: 1 },
      }[event.key];
      if (!direction) return;
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      const next = moveSurfaceHandle(surface, current.handle, {
        x: (direction.x * step) / 1920,
        y: (direction.y * step) / 1080,
      });
      if (!next) return;
      current.onDraft(current.surfaces.map((candidate) => (candidate.id === next.id ? next : candidate)));
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        latest.current.onCommit();
      }, 350);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (timer) {
        window.clearTimeout(timer);
        latest.current.onCommit();
      }
    };
  }, []);

  const dot = (
    key: string,
    surface: SceneMappingSurface,
    point: Point,
    target: NonNullable<SurfaceHandle>,
    className: string,
    label: string,
    extra: React.HTMLAttributes<HTMLButtonElement> = {}
  ) => {
    const active = handle?.kind === target.kind && handle.index === target.index;
    return (
      <button
        key={key}
        type="button"
        aria-label={`${surface.label} ${label}`}
        title={label}
        onPointerDown={(event) => begin(event, surface, target)}
        className={`absolute z-30 -translate-x-1/2 -translate-y-1/2 border-2 shadow touch-none ${className} ${active ? 'ring-4 ring-white/60 border-white' : 'border-white/90'} ${surface.locked ? 'cursor-not-allowed opacity-60' : 'cursor-grab active:cursor-grabbing'}`}
        style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
        {...extra}
      />
    );
  };

  return (
    <div
      className={`absolute inset-0 z-20 ${maskDrawing ? 'cursor-crosshair' : ''}`}
      onPointerDown={(event) => {
        if (maskDrawing) addMaskPoint(event);
        else {
          onSelect(null);
          onHandle(null);
        }
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <svg className="absolute inset-0 w-full h-full overflow-visible" viewBox="0 0 1 1" preserveAspectRatio="none">
        {!maskDrawing &&
          surfaces
            .filter((surface) => surface.visible !== false)
            .map((surface) => (
              <polygon
                key={surface.id}
                data-surface={surface.label}
                points={toSvg(outlinePoints(surface))}
                fill="transparent"
                className={surface.locked ? 'cursor-not-allowed' : 'cursor-move'}
                onPointerDown={(event) => begin(event, surface, null)}
              />
            ))}
      </svg>
      <SurfaceGuides surfaces={surfaces} selectedId={selectedId} />

      {selected && tool === 'corner' &&
        selected.corners.map((corner, index) =>
          dot(`c${index}`, selected, corner, { kind: 'corner', index }, 'w-4 h-4 rounded-full bg-sky-500', CORNER_NAMES[index])
        )}
      {selected && tool === 'mesh' && selected.mesh &&
        meshHandlePoints(selected).map((point, index) => {
          const isCorner = meshCornerIndex(selected.mesh!, index) >= 0;
          return dot(
            `m${index}`,
            selected,
            point,
            { kind: 'mesh', index },
            isCorner ? 'w-4 h-4 rounded-full bg-sky-500' : 'w-3 h-3 rounded-full bg-violet-500',
            `จุด Mesh ${index + 1}`
          );
        })}
      {selected?.mask && tool === 'mask' && (
        <>
          {!maskDrawing && !selected.locked && selected.mask.points.length >= 3 &&
            selected.mask.points.map((point, index) => {
              const points = selected.mask!.points;
              const following = points[(index + 1) % points.length];
              const middle = { x: (point.x + following.x) / 2, y: (point.y + following.y) / 2 };
              return (
                <button
                  key={`add${index}`}
                  type="button"
                  aria-label={`เพิ่มจุด Mask หลังจุดที่ ${index + 1}`}
                  title="เพิ่มจุดตรงนี้"
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    replace({ ...selected, mask: { ...selected.mask!, points: [...points.slice(0, index + 1), middle, ...points.slice(index + 1)] } });
                    onHandle({ kind: 'mask', index: index + 1 });
                    onCommit();
                  }}
                  className="absolute z-20 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-black/70 border border-amber-300/80 text-amber-200 text-[10px] leading-none grid place-items-center opacity-60 hover:opacity-100"
                  style={{ left: `${middle.x * 100}%`, top: `${middle.y * 100}%` }}
                >
                  +
                </button>
              );
            })}
          {selected.mask.points.map((point, index) =>
            dot(
              `k${index}`,
              selected,
              point,
              { kind: 'mask', index },
              'w-3.5 h-3.5 rounded-sm bg-amber-500',
              `จุด Mask ${index + 1}`,
              maskDrawing
                ? {
                    onPointerDown: (event) => {
                      event.stopPropagation();
                      if (index === 0 && selected.mask!.points.length >= 3) onMaskDrawing(false);
                    },
                  }
                : { onDoubleClick: () => removeMaskPoint(index) }
            )
          )}
        </>
      )}
      {selected && (
        <div
          className="absolute z-20 -translate-x-1/2 -translate-y-[170%] px-1.5 py-0.5 bg-slate-950/90 border border-sky-400/70 rounded text-[9px] font-mono text-sky-100 whitespace-nowrap pointer-events-none"
          style={{
            left: `${((selected.corners[0].x + selected.corners[1].x) / 2) * 100}%`,
            top: `${Math.min(selected.corners[0].y, selected.corners[1].y) * 100}%`,
          }}
        >
          {selected.label}
        </div>
      )}
    </div>
  );
};

const Slider: React.FC<{ label: string; value: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }> = ({
  label,
  value,
  max,
  step,
  format,
  onChange,
}) => (
  <label className="block text-[10px] text-[#98a0b3]">
    {label}
    <span className="float-right font-mono text-sky-300">{format(value)}</span>
    <input type="range" min={0} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className="w-full mt-1 accent-[#4e7cf5]" />
  </label>
);

const percent = (value: number) => `${Math.round(value * 100)}%`;

export interface MappingInspectorProps {
  surfaces: SceneMappingSurface[];
  containers: SceneContainer[];
  media: MediaAsset[];
  selected: SceneMappingSurface | null;
  checkedIds: string[];
  tool: MapTool;
  maskDrawing: boolean;
  moveGroup: boolean;
  groupName: (folderId: string) => string;
  onChecked: (ids: string[]) => void;
  onSelect: (id: string) => void;
  onTool: (tool: MapTool) => void;
  onMaskDrawing: (drawing: boolean) => void;
  onMoveGroup: (value: boolean) => void;
  onImport: (files: File[]) => void;
  onReplaceUpload: (file: File) => void;
  onAddFrame: () => void;
  onAddFromContainer: () => void;
  onChange: (patch: Partial<SceneMappingSurface>) => void;
  onSetContainer: (containerId: string, included: boolean) => void;
  onResetCorners: () => void;
  onReorder: (direction: 1 | -1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** How many surfaces the group tool would move together */
  groupCount: number;
  /** Controls shown while the group tool is on */
  groupPanel: React.ReactNode;
}

export const MappingInspector: React.FC<MappingInspectorProps> = ({
  surfaces,
  containers,
  media,
  selected,
  checkedIds,
  tool,
  maskDrawing,
  moveGroup,
  groupName,
  onChecked,
  onSelect,
  onTool,
  onMaskDrawing,
  onMoveGroup,
  onImport,
  onReplaceUpload,
  onAddFrame,
  onAddFromContainer,
  onChange,
  onSetContainer,
  onResetCorners,
  onReorder,
  onDuplicate,
  onDelete,
  groupCount,
  groupPanel,
}) => {
  // Topmost first, like the layer list of any graphics program
  const listed = useMemo(() => [...surfaces].reverse(), [surfaces]);
  const mesh = selected?.mesh;
  const mask = selected?.mask;
  const empty = Boolean(selected && isEmptyFrame(selected));
  const canMesh = Boolean(selected && (selected.src || empty));

  return (
    <div className="space-y-3">
      <label className="obs-btn-primary w-full rounded py-2 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer">
        <Upload className="w-3.5 h-3.5" /> นำไฟล์เข้ามา Mapping
        <input
          type="file"
          multiple
          accept="image/*,video/*"
          className="hidden"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = '';
            if (files.length) onImport(files);
          }}
        />
      </label>
      <button onClick={onAddFrame} className="obs-btn w-full rounded py-1.5 text-[10px] flex items-center justify-center gap-1.5">
        <Grid3x3 className="w-3 h-3" /> สร้างกรอบเปล่า (ใส่รูปทีหลัง)
      </button>
      <button onClick={onAddFromContainer} disabled={containers.length === 0} className="obs-btn w-full rounded py-1.5 text-[10px] flex items-center justify-center gap-1.5 disabled:opacity-40">
        <Plus className="w-3 h-3" /> สร้าง Surface จาก Container
      </button>

      {surfaces.length === 0 ? (
        <div className="text-[11px] leading-relaxed text-[#98a0b3] border border-dashed border-[#3d4353] rounded p-3">
          ยังไม่มี Surface — นำไฟล์ภาพ/วิดีโอเข้ามา ลากไฟล์มาวางบนผืนฉาก หรือคลิกสื่อใน Media library
        </div>
      ) : (
        <div className="space-y-1 max-h-52 overflow-y-auto">
          {listed.map((surface) => (
            <div key={surface.id} className={`rounded border flex items-center gap-1.5 pl-2 text-[10px] ${surface.id === selected?.id ? 'bg-[#283f76] border-[#4e7cf5] text-white' : 'border-[#363b49] bg-[#191c23] text-[#c7cddb]'}`}>
              <input
                type="checkbox"
                aria-label={`เลือก ${surface.label} เพื่อเก็บเป็น Group หรือหมุนพร้อมกัน`}
                title="ติ๊กเพื่อเก็บเป็น Group หรือหมุนพร้อมกัน"
                checked={checkedIds.includes(surface.id)}
                onChange={(event) => onChecked(event.target.checked ? [...checkedIds, surface.id] : checkedIds.filter((id) => id !== surface.id))}
                className="accent-[#4e7cf5]"
              />
              <button onClick={() => onSelect(surface.id)} className="min-w-0 flex-1 text-left py-1.5 pr-2">
                <span className={`block truncate ${surface.visible === false ? 'opacity-50 line-through' : ''}`}>{surface.label}</span>
                <span className="block truncate text-[9px] text-[#98a0b3]">
                  {isEmptyFrame(surface) ? 'กรอบเปล่า' : surface.src ? (surface.mediaKind === 'video' ? 'วิดีโอ' : 'ภาพ') : `${surface.containerIds.length} containers`}
                  {surface.mesh && ' • mesh'}
                  {surface.mask && ' • mask'}
                  {surface.locked && ' • ล็อก'}
                  {surface.group && ` • ${groupName(surface.group.folderId)}`}
                </span>
              </button>
            </div>
          ))}
        </div>
      )}

      {(groupCount > 0 || tool === 'group') && (
        <button
          onClick={() => onTool(tool === 'group' ? 'corner' : 'group')}
          aria-pressed={tool === 'group'}
          title="ครอบกรอบเดียวรอบทุกชิ้น แล้วย้าย ย่อขยาย หมุน หรือหันมุมมองพร้อมกัน"
          className={`w-full rounded py-2 text-[11px] font-bold flex items-center justify-center gap-1.5 border ${tool === 'group' ? 'bg-orange-500 border-orange-300 text-black' : 'bg-orange-950/50 border-orange-700/60 text-orange-100 hover:bg-orange-900/60'}`}
        >
          <Rotate3d className="w-3.5 h-3.5" />
          {tool === 'group' ? 'เสร็จแล้ว • กลับไปปรับทีละชิ้น' : groupCount > 1 ? `หมุน / หันทั้งก้อน (${groupCount} ชิ้น)` : 'หมุน / หันภาพนี้'}
        </button>
      )}
      {tool === 'group' && groupPanel}

      {selected && (
        <div className="space-y-3 bg-[#191c23] border border-[#363b49] rounded p-3">
          <label className="block text-[10px] text-[#98a0b3]">
            ชื่อ Surface
            <input value={selected.label} onChange={(event) => onChange({ label: event.target.value })} className="obs-input mt-1 w-full rounded px-2 py-1.5 text-[11px]" />
          </label>

          {empty && <div className="text-[10px] text-amber-200 bg-amber-950/40 border border-amber-800/50 rounded px-2 py-1.5">กรอบนี้ยังไม่มีรูป — เลือกจากรายการ อัปโหลด หรือคลิกรูปใน Media library รูปจะเข้ามุมที่ดึงไว้</div>}
          {(selected.src || empty) && (
            <div className="flex gap-1">
              <select
                aria-label="เปลี่ยนไฟล์ใน Surface นี้"
                value={selected.src ?? ''}
                onChange={(event) => {
                  const asset = media.find((candidate) => candidate.url === event.target.value);
                  if (asset && asset.kind !== 'audio') onChange({ src: asset.url, mediaKind: asset.kind });
                }}
                className="obs-input min-w-0 flex-1 rounded px-2 py-1.5 text-[10px]"
              >
                {!media.some((asset) => asset.url === selected.src) && <option value={selected.src ?? ''}>{empty ? '-- เลือกรูป/วิดีโอ --' : '(ไม่พบไฟล์เดิม)'}</option>}
                {media.filter((asset) => asset.kind !== 'audio').map((asset) => <option key={asset.url} value={asset.url}>{asset.filename}</option>)}
              </select>
              <label className="obs-btn rounded px-2 grid place-items-center cursor-pointer" title="อัปโหลดไฟล์ใหม่มาแทน (มุมที่ปรับไว้คงเดิม)">
                <Upload className="w-3.5 h-3.5" />
                <input type="file" accept="image/*,video/*" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onReplaceUpload(file); }} />
              </label>
            </div>
          )}

          <div className="grid grid-cols-3 gap-1">
            {([
              ['corner', Move, '4 มุม'],
              ['mesh', Grid3x3, 'Mesh'],
              ['mask', Scissors, 'Mask'],
            ] as Array<[MapTool, React.ElementType, string]>).map(([id, Icon, label]) => (
              <button
                key={id}
                onClick={() => onTool(id)}
                disabled={id === 'mesh' && !canMesh}
                title={id === 'mesh' && !canMesh ? 'ในโหมด Compose เลือกรูป แล้วกด “ปรับมุมรูปนี้” เพื่อใช้ Mesh กับรูปนั้น' : undefined}
                className={`rounded py-1.5 text-[10px] flex items-center justify-center gap-1 border disabled:opacity-35 ${tool === id ? 'bg-[#2f5cd4] border-[#4e7cf5] text-white' : 'obs-btn'}`}
              >
                <Icon className="w-3 h-3" /> {label}
              </button>
            ))}
          </div>

          {tool === 'corner' && (
            <button onClick={onResetCorners} disabled={selected.locked} className="obs-btn w-full rounded py-1.5 text-[10px] flex items-center justify-center gap-1 disabled:opacity-40">
              <RefreshCw className="w-3 h-3" /> คืนเป็นสี่เหลี่ยมตรง
            </button>
          )}

          {tool === 'mesh' && mesh && (
            <fieldset disabled={selected.locked} className="space-y-2 disabled:opacity-50">
              <div className="grid grid-cols-2 gap-1.5">
                {(['cols', 'rows'] as const).map((axis) => (
                  <label key={axis} className="text-[10px] text-[#98a0b3]">
                    {axis === 'cols' ? 'ช่องแนวนอน' : 'ช่องแนวตั้ง'}
                    <select
                      value={mesh[axis]}
                      onChange={(event) => {
                        const count = Number(event.target.value);
                        onChange({ mesh: createMesh(axis === 'cols' ? count : mesh.cols, axis === 'rows' ? count : mesh.rows, mesh) });
                      }}
                      className="obs-input mt-1 w-full rounded px-2 py-1 text-[11px]"
                    >
                      {Array.from({ length: MAX_MESH_CELLS }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <label className="flex items-center justify-between text-[10.5px]">
                โค้งเนียน (ปิด = พับเป็นสัน)
                <input type="checkbox" checked={mesh.smooth} onChange={(event) => onChange({ mesh: { ...mesh, smooth: event.target.checked } })} className="accent-[#4e7cf5]" />
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button onClick={() => onChange({ mesh: { ...createMesh(mesh.cols, mesh.rows), smooth: mesh.smooth } })} className="obs-btn rounded py-1.5 text-[10px]">รีเซ็ตจุด</button>
                <button onClick={() => { onTool('corner'); onChange({ mesh: undefined }); }} className="obs-btn rounded py-1.5 text-[10px]">เอา Mesh ออก</button>
              </div>
            </fieldset>
          )}

          {tool === 'mask' && (
            <fieldset disabled={selected.locked} className="space-y-2 disabled:opacity-50">
              {maskDrawing ? (
                <>
                  <div className="text-[10px] text-amber-200 bg-amber-950/40 border border-amber-800/50 rounded px-2 py-1.5">คลิกตามขอบวัตถุทีละจุด แล้วคลิกจุดแรกเพื่อปิดเส้น</div>
                  <button onClick={() => onMaskDrawing(false)} className="obs-btn-primary w-full rounded py-1.5 text-[10px]">
                    {(mask?.points.length ?? 0) >= 3 ? 'เสร็จ' : 'ยกเลิก'}
                  </button>
                </>
              ) : (
                <div className="grid grid-cols-3 gap-1">
                  <button onClick={() => onMaskDrawing(true)} className="obs-btn rounded py-1.5 text-[10px] flex items-center justify-center gap-1"><Scissors className="w-3 h-3" /> {mask ? 'วาดใหม่' : 'วาดเอง'}</button>
                  {(['rect', 'ellipse'] as const).map((shape) => (
                    <button
                      key={shape}
                      onClick={() => onChange({ mask: { feather: mask?.feather ?? 0, invert: mask?.invert ?? false, points: maskPreset(selected, shape) } })}
                      className="obs-btn rounded py-1.5 text-[10px] flex items-center justify-center gap-1"
                    >
                      {shape === 'rect' ? <Square className="w-3 h-3" /> : <Circle className="w-3 h-3" />} {shape === 'rect' ? 'เหลี่ยม' : 'วงกลม'}
                    </button>
                  ))}
                </div>
              )}
              {mask && !maskDrawing && (
                <>
                  <Slider label="ขอบฟุ้ง" value={mask.feather} max={0.15} step={0.005} format={(v) => `${(v * 100).toFixed(1)}%`} onChange={(feather) => onChange({ mask: { ...mask, feather } })} />
                  <label className="flex items-center justify-between text-[10.5px]">
                    กลับด้าน (เจาะรูตรงกลาง)
                    <input type="checkbox" checked={mask.invert} onChange={(event) => onChange({ mask: { ...mask, invert: event.target.checked } })} className="accent-[#4e7cf5]" />
                  </label>
                  <button onClick={() => onChange({ mask: undefined })} className="obs-btn w-full rounded py-1.5 text-[10px]">เอา Mask ออก</button>
                </>
              )}
            </fieldset>
          )}

          <Slider label="ความทึบ" value={selected.opacity ?? 1} max={1} step={0.01} format={percent} onChange={(opacity) => onChange({ opacity })} />

          {!selected.src && !empty && (
            <div>
              <div className="text-[10px] text-[#98a0b3] mb-1.5">Container ที่แสดงใน Surface นี้</div>
              <div className="max-h-40 overflow-y-auto space-y-1">
                {containers.map((container) => (
                  <label key={container.id} className="flex items-center gap-2 rounded bg-[#15171d] px-2 py-1.5 text-[10px] cursor-pointer">
                    <input type="checkbox" checked={selected.containerIds.includes(container.id)} onChange={(event) => onSetContainer(container.id, event.target.checked)} className="accent-[#4e7cf5]" />
                    <span className="truncate">{container.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {selected.group && (
            <label className="flex items-center justify-between text-[10.5px]">
              ลากแล้วย้ายทั้ง Group “{groupName(selected.group.folderId)}”
              <input type="checkbox" checked={moveGroup} onChange={(event) => onMoveGroup(event.target.checked)} className="accent-[#4e7cf5]" />
            </label>
          )}

          <div className="grid grid-cols-5 gap-1">
            {([
              [selected.visible === false ? 'แสดง' : 'ซ่อน', selected.visible === false ? Eye : EyeOff, () => onChange({ visible: selected.visible === false })],
              [selected.locked ? 'ปลดล็อก' : 'ล็อก', selected.locked ? Unlock : Lock, () => onChange({ locked: !selected.locked })],
              ['ขึ้นบน', ArrowUp, () => onReorder(1)],
              ['ลงล่าง', ArrowDown, () => onReorder(-1)],
              ['ทำซ้ำ', Copy, onDuplicate],
            ] as Array<[string, React.ElementType, () => void]>).map(([label, Icon, action]) => (
              <button key={label} onClick={action} title={label} aria-label={label} className="obs-btn rounded py-1.5 grid place-items-center"><Icon className="w-3.5 h-3.5" /></button>
            ))}
          </div>
          <div className="text-[9.5px] leading-relaxed text-sky-200 bg-sky-950/40 border border-sky-800/50 rounded px-2 py-1.5">
            ปุ่มลูกศร = ขยับ 1 พิกเซล (Shift = 10) • กด Shift ระหว่างลาก = ขยับละเอียด{tool === 'mask' && ' • ดับเบิลคลิกจุด Mask = ลบจุด'}
          </div>
          <button onClick={onDelete} className="w-full rounded py-1.5 text-[10px] bg-red-950/70 border border-red-700/60 text-red-200 flex items-center justify-center gap-1"><Trash2 className="w-3 h-3" /> ลบ Surface</button>
        </div>
      )}
    </div>
  );
};
