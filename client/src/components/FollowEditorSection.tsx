import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2, Upload } from 'lucide-react';
import type { FollowCueSettings, FollowObject, MediaAsset } from '@shared/types';
import { createFollowObject, MAX_FOLLOW_OBJECTS, shouldHideFollowWhenOutOfFrame } from '@shared/follow';
import { FollowObjectVisual } from './FollowObjectsLayer';

interface FollowEditorSectionProps {
  config: FollowCueSettings;
  onChange: (next: FollowCueSettings) => void;
  imageAssets: MediaAsset[];
  onUploadMedia: (file: File) => Promise<MediaAsset | null>;
  /** Optional image to show behind the preview (e.g. the cue's wall image) */
  previewBackgroundSrc?: string;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export const FollowEditorSection: React.FC<FollowEditorSectionProps> = ({
  config,
  onChange,
  imageAssets,
  onUploadMedia,
  previewBackgroundSrc,
}) => {
  const previewRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(config.objects[0]?.id ?? null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  const updateObject = (id: string, patch: Partial<FollowObject>) => {
    onChange({ ...config, objects: config.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
  };

  const moveObject = (idx: number, dir: -1 | 1) => {
    const to = idx + dir;
    if (to < 0 || to >= config.objects.length) return;
    const objects = [...config.objects];
    [objects[idx], objects[to]] = [objects[to], objects[idx]];
    onChange({ ...config, objects });
  };

  const addObject = () => {
    if (config.objects.length >= MAX_FOLLOW_OBJECTS) return;
    const obj = createFollowObject(config.objects.length);
    obj.homeX = 0.5;
    onChange({ ...config, objects: [...config.objects, obj] });
    setSelectedId(obj.id);
  };

  const removeObject = (id: string) => {
    onChange({ ...config, objects: config.objects.filter((o) => o.id !== id) });
  };

  const pointerToPreview = (e: React.PointerEvent) => {
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  };

  const handleUpload = async (id: string, file: File | undefined) => {
    if (!file) return;
    setUploadingId(id);
    const uploaded = await onUploadMedia(file);
    setUploadingId(null);
    if (uploaded) updateObject(id, { src: uploaded.url });
  };

  return (
    <div className="space-y-3 bg-[#232630] border border-violet-700/50 rounded-lg p-3.5">
      <div className="font-display text-[11px] font-bold uppercase tracking-[0.14em] text-violet-300">
        Follow Objects — ภาพที่ตามตัวคน
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">แสดงบนจอ</label>
          <select
            value={config.display}
            onChange={(e) => onChange({ ...config, display: e.target.value as FollowCueSettings['display'] })}
            className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
          >
            <option value="wall">Wall Projector (กำแพง)</option>
            <option value="floor">Floor Projector (พื้น)</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">วิธีตามตัวคน</label>
          <select
            value={config.followStyle}
            onChange={(e) =>
              onChange({ ...config, followStyle: e.target.value as FollowCueSettings['followStyle'] })
            }
            className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
          >
            <option value="attach">ลอยไปติดบนหัวคน แล้วตามไป</option>
            <option value="relative">อยู่ที่จุดเริ่มต้น แล้วขยับตามการเคลื่อนที่ของคน</option>
          </select>
        </div>
      </div>
      <label className="flex items-center gap-2 cursor-pointer bg-[#1b1d24] border border-[#323746] rounded-lg px-3 py-2 text-xs">
        <input
          type="checkbox"
          checked={shouldHideFollowWhenOutOfFrame(config)}
          onChange={(e) => onChange({ ...config, hideWhenOutOfFrame: e.target.checked })}
          className="w-4 h-4 accent-violet-500"
        />
        <span className="text-[#eceff6] font-semibold">
          ซ่อนอัตโนมัติเมื่อไม่มีคน หรือภาพกำลังจะหลุดขอบเฟรม
        </span>
        <span className="text-[#8a92a6]">(กลับมาแสดงทันทีเมื่อคนเดินเข้าเฟรม)</span>
      </label>

      <p className="text-[11px] text-[#98a0b3] leading-relaxed">
        คนที่เดินเข้ากล้องเป็นคนแรกได้ Object ลำดับที่ 1, คนที่สองได้ลำดับที่ 2 ไปเรื่อยๆ — ถ้าคนออกจากกล้อง
        Object จะกลับไปที่จุดเริ่มต้น และคนต่อไปที่เข้ามาจะได้ Object นั้นแทน
      </p>

      {/* Drag-to-place preview */}
      <div>
        <div className="flex items-center justify-between text-[11px] text-[#b8c0d4] font-medium mb-1">
          <span>ลาก Object เพื่อกำหนดจุดเริ่มต้น (จุดเล็กใต้ภาพ = ตำแหน่งอ้างอิง)</span>
          <span className="text-[#7c8497]">ปุ่มลูกศรขยับทีละนิด, Shift = ทีละมาก</span>
        </div>
        <div
          ref={previewRef}
          className="relative aspect-video rounded-lg overflow-hidden bg-[#12141a] border border-[#383d4c] select-none touch-none"
          style={{ containerType: 'inline-size' }}
        >
          {previewBackgroundSrc ? (
            <img
              src={previewBackgroundSrc}
              alt=""
              draggable={false}
              className="absolute inset-0 w-full h-full object-cover opacity-60"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(255,255,255,.35) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.35) 1px, transparent 1px)',
                backgroundSize: '10% 10%',
              }}
            />
          )}

          {config.objects.map((obj, idx) => {
            const selected = obj.id === selectedId;
            return (
              <div
                key={obj.id}
                role="button"
                tabIndex={0}
                aria-label={`${obj.label}: จุดเริ่มต้น ${Math.round(obj.homeX * 100)}%, ${Math.round(obj.homeY * 100)}%`}
                className={`absolute -translate-x-1/2 -translate-y-full cursor-grab active:cursor-grabbing outline-none ${
                  obj.visibleOnEnter ? '' : 'opacity-45'
                }`}
                style={{
                  left: `${obj.homeX * 100}%`,
                  top: `${obj.homeY * 100}%`,
                  width: `${obj.widthPercent}%`,
                  zIndex: selected ? 2 : 1,
                }}
                onPointerDown={(e) => {
                  const pt = pointerToPreview(e);
                  if (!pt) return;
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  e.currentTarget.focus();
                  dragRef.current = { id: obj.id, dx: obj.homeX - pt.x, dy: obj.homeY - pt.y };
                  setSelectedId(obj.id);
                }}
                onPointerMove={(e) => {
                  const drag = dragRef.current;
                  if (!drag || drag.id !== obj.id) return;
                  const pt = pointerToPreview(e);
                  if (!pt) return;
                  updateObject(obj.id, { homeX: clamp01(pt.x + drag.dx), homeY: clamp01(pt.y + drag.dy) });
                }}
                onPointerUp={() => {
                  dragRef.current = null;
                }}
                onFocus={() => setSelectedId(obj.id)}
                onKeyDown={(e) => {
                  const step = e.shiftKey ? 0.05 : 0.01;
                  const moves: Record<string, [number, number]> = {
                    ArrowLeft: [-step, 0],
                    ArrowRight: [step, 0],
                    ArrowUp: [0, -step],
                    ArrowDown: [0, step],
                  };
                  const mv = moves[e.key];
                  if (!mv) return;
                  e.preventDefault();
                  updateObject(obj.id, { homeX: clamp01(obj.homeX + mv[0]), homeY: clamp01(obj.homeY + mv[1]) });
                }}
              >
                <div
                  className={`rounded-lg ${
                    selected ? 'ring-2 ring-offset-2 ring-offset-slate-800 ring-violet-400' : ''
                  } ${obj.visibleOnEnter ? '' : 'outline-dashed outline-2 outline-white/70'}`}
                >
                  <FollowObjectVisual obj={obj} index={idx} />
                </div>
                <span
                  aria-hidden="true"
                  className="absolute left-1/2 -bottom-1 w-2 h-2 -translate-x-1/2 rounded-full bg-amber-400 border border-white"
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Object list (order = which person gets it) */}
      <div className="space-y-2">
        {config.objects.map((obj, idx) => (
          <div
            key={obj.id}
            onClick={() => setSelectedId(obj.id)}
            className={`bg-[#1b1d24] border rounded-lg p-3 space-y-2.5 ${
              obj.id === selectedId ? 'border-violet-500 ring-1 ring-violet-500/40' : 'border-[#323746]'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="text-[10.5px] font-mono font-bold text-violet-300 bg-violet-950/70 border border-violet-700/60 px-2 py-0.5 rounded shrink-0">
                คนที่ {idx + 1}
              </span>
              <div className="w-8 shrink-0" style={{ containerType: 'inline-size' }}>
                <FollowObjectVisual obj={{ ...obj, widthPercent: 100 }} index={idx} />
              </div>
              <input
                value={obj.label}
                onChange={(e) => updateObject(obj.id, { label: e.target.value })}
                placeholder="ชื่อ Object"
                aria-label={`ชื่อ Object ลำดับที่ ${idx + 1}`}
                className="obs-input flex-1 min-w-0 rounded px-2 py-1 text-xs"
              />
              <button
                aria-label={`เลื่อน ${obj.label} ขึ้น`}
                disabled={idx === 0}
                onClick={() => moveObject(idx, -1)}
                className="obs-btn p-1 rounded disabled:opacity-30"
              >
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                aria-label={`เลื่อน ${obj.label} ลง`}
                disabled={idx === config.objects.length - 1}
                onClick={() => moveObject(idx, 1)}
                className="obs-btn p-1 rounded disabled:opacity-30"
              >
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                aria-label={`ลบ ${obj.label}`}
                onClick={() => removeObject(obj.id)}
                className="p-1 text-[#8a92a6] hover:text-red-400 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 items-end">
              <div className="md:col-span-2">
                <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">ภาพ Object</label>
                <select
                  value={obj.src}
                  onChange={(e) => updateObject(obj.id, { src: e.target.value })}
                  className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
                >
                  <option value="">(ยังไม่มีภาพ — ใช้วงกลมตัวเลข)</option>
                  {imageAssets.map((a) => (
                    <option key={a.filename} value={a.url}>
                      {a.filename}
                    </option>
                  ))}
                </select>
              </div>
              <label className="cursor-pointer bg-violet-600 hover:bg-violet-500 text-white font-bold px-3 py-1.5 rounded flex items-center justify-center gap-1.5 transition-colors">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                {uploadingId === obj.id ? 'กำลังอัปโหลด...' : 'อัปโหลดภาพ'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleUpload(obj.id, e.target.files?.[0])}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="flex justify-between text-[11px] text-[#b8c0d4] font-medium mb-1">
                  <span>ขนาด (ความกว้างเทียบจอ)</span>
                  <span className="font-mono tabular-nums text-white">{obj.widthPercent}%</span>
                </label>
                <input
                  type="range"
                  min={3}
                  max={50}
                  value={obj.widthPercent}
                  onChange={(e) => updateObject(obj.id, { widthPercent: Number(e.target.value) })}
                  className="w-full accent-violet-500"
                />
              </div>
              <div className={config.followStyle === 'attach' ? '' : 'opacity-40'}>
                <label className="flex justify-between text-[11px] text-[#b8c0d4] font-medium mb-1">
                  <span>ความสูงเหนือหัว {config.followStyle === 'attach' ? '' : '(ใช้กับแบบติดบนหัว)'}</span>
                  <span className="font-mono tabular-nums text-white">{Math.round(-obj.offsetY * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={-10}
                  max={40}
                  value={Math.round(-obj.offsetY * 100)}
                  disabled={config.followStyle !== 'attach'}
                  onChange={(e) => updateObject(obj.id, { offsetY: -Number(e.target.value) / 100 })}
                  className="w-full accent-violet-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={obj.visibleOnEnter}
                  onChange={(e) => updateObject(obj.id, { visibleOnEnter: e.target.checked })}
                  className="w-3.5 h-3.5 accent-violet-500"
                />
                <span className="text-[#dce1ec] font-semibold">แสดงทันทีเมื่อเข้าฉาก</span>
                <span className="text-[#7c8497]">(ซ่อน/แสดงสดได้จากหน้า Operator)</span>
              </label>
              <span className="font-mono text-[#8a92a6] tabular-nums">
                จุดเริ่มต้น X {Math.round(obj.homeX * 100)}% • Y {Math.round(obj.homeY * 100)}%
              </span>
            </div>
          </div>
        ))}

        <button
          onClick={addObject}
          disabled={config.objects.length >= MAX_FOLLOW_OBJECTS}
          className="text-xs flex items-center gap-1.5 text-violet-300 hover:text-white font-bold disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" /> เพิ่ม Object (สูงสุด {MAX_FOLLOW_OBJECTS} คน)
        </button>
      </div>
    </div>
  );
};
