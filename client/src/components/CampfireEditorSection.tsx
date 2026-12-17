import React, { useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { CampfireCueSettings, MediaAsset } from '@shared/types';
import {
  CAMPFIRE_GRILL_SEC_MAX,
  CAMPFIRE_GRILL_SEC_MIN,
  CAMPFIRE_MAX_BITES,
  CAMPFIRE_MAX_WOOD,
  CAMPFIRE_STAGE_COUNT,
  CAMPFIRE_STAGE_LABELS,
  pileSlot,
} from '@shared/campfire';
import { ImagePicker } from './BoxStyleEditorSection';
import { CampfireFishStill, CampfireFlame, CampfireWood } from './CampfireLayer';

interface CampfireEditorSectionProps {
  /** Already normalized (normalizeCampfireConfig) */
  config: CampfireCueSettings;
  onChange: (next: CampfireCueSettings) => void;
  imageAssets: MediaAsset[];
  onUploadMedia: (file: File) => Promise<MediaAsset | null>;
  /** Optional image to show behind the preview (e.g. the cue's wall image) */
  previewBackgroundSrc?: string;
}

/** Which moment of the scene the placement preview shows */
type PreviewStep = 'collect' | 'cook';

/** Something that can be dragged in the preview */
type ItemKey = `wood-${number}` | 'pile' | 'fire' | 'fishStart' | 'fishGrill';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const ITEM_LABELS: Record<Exclude<ItemKey, `wood-${number}`>, string> = {
  pile: 'กองฟืน',
  fire: 'ไฟ',
  fishStart: 'ปลาโผล่',
  fishGrill: 'ปลาบนไฟ',
};

const itemLabel = (key: ItemKey) =>
  key.startsWith('wood-') ? `ฟืน ${Number(key.slice(5)) + 1}` : ITEM_LABELS[key as keyof typeof ITEM_LABELS];

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({ label, value, min, max, step = 1, unit = '%', onChange }) => (
  <div>
    <label className="flex justify-between text-[11px] text-[#b8c0d4] font-medium mb-1">
      <span>{label}</span>
      <span className="font-mono tabular-nums text-white">
        {value}
        {unit}
      </span>
    </label>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-orange-500"
    />
  </div>
);

interface NumberFieldProps {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}

const NumberField: React.FC<NumberFieldProps> = ({ label, hint, value, min, max, step = 1, onChange }) => (
  <div>
    <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">{label}</label>
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => {
        const n = Number(e.target.value);
        if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
      }}
      className="obs-input w-full rounded px-2.5 py-1.5 text-xs font-mono"
    />
    {hint && <div className="text-[10px] text-[#7c8497] mt-0.5">{hint}</div>}
  </div>
);

export const CampfireEditorSection: React.FC<CampfireEditorSectionProps> = ({
  config,
  onChange,
  imageAssets,
  onUploadMedia,
  previewBackgroundSrc,
}) => {
  const previewRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ key: ItemKey; dx: number; dy: number } | null>(null);
  const [step, setStep] = useState<PreviewStep>('collect');
  const [selected, setSelected] = useState<ItemKey>('wood-0');
  const picker = { imageAssets, onUploadMedia };

  const set = (patch: Partial<CampfireCueSettings>) => onChange({ ...config, ...patch });

  const getPos = (key: ItemKey): { x: number; y: number } => {
    if (key.startsWith('wood-')) return config.woodPositions[Number(key.slice(5))] ?? { x: 0.5, y: 0.5 };
    if (key === 'pile') return { x: config.pileX, y: config.pileY };
    if (key === 'fire') return { x: config.fireX, y: config.fireY };
    if (key === 'fishStart') return { x: config.fishStartX, y: config.fishStartY };
    return { x: config.fishGrillX, y: config.fishGrillY };
  };

  const setPos = (key: ItemKey, x: number, y: number) => {
    const p = { x: clamp01(x), y: clamp01(y) };
    if (key.startsWith('wood-')) {
      const idx = Number(key.slice(5));
      set({ woodPositions: config.woodPositions.map((w, i) => (i === idx ? p : w)) });
    } else if (key === 'pile') set({ pileX: p.x, pileY: p.y });
    else if (key === 'fire') set({ fireX: p.x, fireY: p.y });
    else if (key === 'fishStart') set({ fishStartX: p.x, fishStartY: p.y });
    else set({ fishGrillX: p.x, fishGrillY: p.y });
  };

  const pointerToPreview = (e: React.PointerEvent) => {
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  };

  const setWoodCount = (count: number) => {
    const n = Math.max(1, Math.min(CAMPFIRE_MAX_WOOD, count));
    const positions = config.woodPositions.slice(0, n);
    while (positions.length < n) {
      // New pieces start along the top edge, spread out
      positions.push({ x: 0.15 + ((positions.length * 0.23) % 0.7), y: 0.32 });
    }
    set({ woodPositions: positions });
    if (selected.startsWith('wood-') && Number(selected.slice(5)) >= n) setSelected(`wood-${n - 1}`);
  };

  /** One draggable thing in the preview; position = its center */
  const Draggable = (key: ItemKey, widthPercent: number, children: React.ReactNode, opts?: { ghost?: boolean }) => {
    const pos = getPos(key);
    const isSel = selected === key;
    return (
      <div
        key={key}
        role="button"
        tabIndex={0}
        aria-label={`${itemLabel(key)}: ${Math.round(pos.x * 100)}%, ${Math.round(pos.y * 100)}%`}
        className="absolute cursor-grab active:cursor-grabbing outline-none"
        style={{
          left: `${pos.x * 100}%`,
          top: `${pos.y * 100}%`,
          width: `${widthPercent}%`,
          transform: 'translate(-50%, -50%)',
          zIndex: isSel ? 20 : undefined,
        }}
        onPointerDown={(e) => {
          const pt = pointerToPreview(e);
          if (!pt) return;
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.focus();
          dragRef.current = { key, dx: pos.x - pt.x, dy: pos.y - pt.y };
          setSelected(key);
        }}
        onPointerMove={(e) => {
          const drag = dragRef.current;
          if (!drag || drag.key !== key) return;
          const pt = pointerToPreview(e);
          if (pt) setPos(key, pt.x + drag.dx, pt.y + drag.dy);
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onFocus={() => setSelected(key)}
        onKeyDown={(e) => {
          const s = e.shiftKey ? 0.05 : 0.01;
          const moves: Record<string, [number, number]> = {
            ArrowLeft: [-s, 0],
            ArrowRight: [s, 0],
            ArrowUp: [0, -s],
            ArrowDown: [0, s],
          };
          const mv = moves[e.key];
          if (!mv) return;
          e.preventDefault();
          setPos(key, pos.x + mv[0], pos.y + mv[1]);
        }}
      >
        <div
          className={`rounded-md ${isSel ? 'ring-2 ring-offset-2 ring-offset-slate-800 ring-orange-400' : ''} ${
            opts?.ghost ? 'opacity-60 outline-dashed outline-2 outline-white/70' : ''
          }`}
        >
          {children}
        </div>
        <span
          aria-hidden="true"
          className={`absolute left-1/2 top-full mt-0.5 -translate-x-1/2 whitespace-nowrap rounded px-1 py-px text-[9px] font-bold ${
            isSel ? 'bg-orange-500 text-white' : 'bg-black/70 text-white/90'
          }`}
        >
          {itemLabel(key)}
        </span>
      </div>
    );
  };

  const pileVisual = (
    <div className="relative" style={{ width: '100%' }}>
      {config.woodPositions.map((_, i) => {
        const slot = pileSlot(i);
        return (
          <div
            key={i}
            className={i === 0 ? 'relative' : 'absolute inset-0'}
            style={{ transform: `translate(${slot.dx * 100}%, ${slot.dy * 100}%) rotate(${slot.rotateDeg}deg)` }}
          >
            <CampfireWood src={config.woodSrc} />
          </div>
        );
      })}
    </div>
  );

  const selPos = getPos(selected);

  return (
    <div className="space-y-3 bg-[#232630] border border-orange-700/50 rounded-lg p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-display text-[11px] font-bold uppercase tracking-[0.14em] text-orange-300">
          Campfire — ก่อไฟปิ้งปลา (กล้องจับท่าแขน)
        </div>
        <select
          aria-label="แสดงบนจอ"
          value={config.display}
          onChange={(e) => set({ display: e.target.value as CampfireCueSettings['display'] })}
          className="obs-input rounded px-2 py-1 text-[11px]"
        >
          <option value="wall">แสดงบน Wall Projector (กำแพง)</option>
          <option value="floor">แสดงบน Floor Projector (พื้น)</option>
        </select>
      </div>

      <ol className="text-[11px] text-[#98a0b3] leading-relaxed list-decimal pl-4 space-y-0.5">
        <li>ยืนตัวตรง กวาดแขนขึ้นเร็วๆ 1 ครั้ง = เก็บฟืน 1 ชิ้น ฟืนจะลอยไปรวมที่กองกลางจอ</li>
        <li>เก็บครบทุกชิ้น กองฟืนติดไฟ แล้วปลาโผล่ขึ้นมาข้างจอ</li>
        <li>กวาดแขน (ขึ้นหรือด้านข้าง) = ลากปลามาวางบนไฟ แล้วเริ่มนับถอยหลัง ปลาค่อยๆ สุก 5 ระดับ</li>
        <li>สุกแล้ว กวาดแขนขึ้น 1 ครั้ง = กัด 1 คำ (ภาพหายเป็นวงกลม) กินหมดแล้วทั้งฉากค่อยๆ เฟดหาย</li>
      </ol>

      {/* Placement preview */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <div role="radiogroup" aria-label="ช่วงของฉากที่แสดงในพรีวิว" className="flex gap-1">
            {(
              [
                ['collect', 'ตอนเก็บฟืน'],
                ['cook', 'ตอนปิ้งปลา'],
              ] as Array<[PreviewStep, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                role="radio"
                aria-checked={step === id}
                onClick={() => {
                  setStep(id);
                  setSelected(id === 'collect' ? 'wood-0' : 'fire');
                }}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                  step === id ? 'bg-orange-600 text-white' : 'obs-btn'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-[10.5px] text-[#7c8497]">
            ลากเพื่อย้ายตำแหน่ง • ปุ่มลูกศรขยับทีละนิด (Shift = ทีละมาก) •{' '}
            <span className="font-mono text-[#cfd5e3] tabular-nums">
              {itemLabel(selected)} X {Math.round(selPos.x * 100)}% Y {Math.round(selPos.y * 100)}%
            </span>
          </span>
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

          {Draggable('pile', config.pileWidthPercent, pileVisual)}
          {step === 'collect' &&
            config.woodPositions.map((_, i) =>
              Draggable(`wood-${i}`, config.woodWidthPercent, <CampfireWood src={config.woodSrc} />)
            )}
          {step === 'cook' && (
            <>
              {Draggable('fire', config.fireWidthPercent, <CampfireFlame src={config.fireSrc} />)}
              {Draggable(
                'fishGrill',
                config.fishWidthPercent,
                <CampfireFishStill stages={config.fishStages} stage={CAMPFIRE_STAGE_COUNT - 1} />,
                { ghost: true }
              )}
              {Draggable('fishStart', config.fishWidthPercent, <CampfireFishStill stages={config.fishStages} stage={0} />)}
            </>
          )}
        </div>
      </div>

      {/* Wood */}
      <div className="bg-[#1b1d24] border border-[#323746] rounded-lg p-3 space-y-2.5">
        <div className="text-[11px] font-bold text-orange-200">ฟืน</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <ImagePicker
            label="รูปฟืน (ทุกชิ้นใช้รูปเดียวกัน)"
            value={config.woodSrc || undefined}
            onChange={(src) => set({ woodSrc: src ?? '' })}
            {...picker}
          />
          <div>
            <div className="text-[10.5px] text-[#98a0b3] font-medium mb-1">จำนวนฟืนที่ต้องเก็บ</div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="ลดจำนวนฟืน"
                disabled={config.woodPositions.length <= 1}
                onClick={() => setWoodCount(config.woodPositions.length - 1)}
                className="obs-btn p-1 rounded disabled:opacity-40"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="font-mono font-bold text-white tabular-nums w-14 text-center">
                {config.woodPositions.length} ชิ้น
              </span>
              <button
                type="button"
                aria-label="เพิ่มจำนวนฟืน"
                disabled={config.woodPositions.length >= CAMPFIRE_MAX_WOOD}
                onClick={() => setWoodCount(config.woodPositions.length + 1)}
                className="obs-btn p-1 rounded disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="text-[10px] text-[#7c8497] leading-snug">
            กวาดแขน 1 ครั้งเก็บ 1 ชิ้น ตามลำดับ ฟืน 1 → {config.woodPositions.length}
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <SliderRow
            label="ขนาดฟืนตอนรอเก็บ (กว้างเทียบจอ)"
            value={config.woodWidthPercent}
            min={2}
            max={40}
            onChange={(v) => set({ woodWidthPercent: v })}
          />
          <SliderRow
            label="ขนาดฟืนในกองกลางจอ"
            value={config.pileWidthPercent}
            min={2}
            max={40}
            onChange={(v) => set({ pileWidthPercent: v })}
          />
        </div>
      </div>

      {/* Fire */}
      <div className="bg-[#1b1d24] border border-[#323746] rounded-lg p-3 space-y-2.5">
        <div className="text-[11px] font-bold text-orange-200">ไฟ</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
          <ImagePicker
            label="รูปไฟ (GIF / WebP เคลื่อนไหวได้ — ว่าง = เปลวไฟในตัว)"
            value={config.fireSrc || undefined}
            onChange={(src) => set({ fireSrc: src ?? '' })}
            {...picker}
          />
          <SliderRow
            label="ขนาดไฟ"
            value={config.fireWidthPercent}
            min={2}
            max={50}
            onChange={(v) => set({ fireWidthPercent: v })}
          />
        </div>
      </div>

      {/* Fish */}
      <div className="bg-[#1b1d24] border border-[#323746] rounded-lg p-3 space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[11px] font-bold text-orange-200">ปลา — 5 ระดับความสุก (ไม่มีไหม้)</span>
          <span className="text-[10px] text-[#7c8497]">
            ระดับไหนไม่ใส่รูป จะใช้รูปก่อนหน้าแล้วย้อมสีให้สุกขึ้นอัตโนมัติ
          </span>
        </div>
        <div className="grid grid-cols-5 gap-2">
          {Array.from({ length: CAMPFIRE_STAGE_COUNT }, (_, k) => (
            <div key={k} className="text-center">
              <div className="h-12 flex items-center justify-center bg-[#12141a] border border-[#323746] rounded p-1">
                <div className="w-full max-w-[64px]">
                  <CampfireFishStill stages={config.fishStages} stage={k} />
                </div>
              </div>
              <div className="text-[10px] text-[#b8c0d4] mt-0.5">
                {k + 1}. {CAMPFIRE_STAGE_LABELS[k]}
              </div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {Array.from({ length: CAMPFIRE_STAGE_COUNT }, (_, k) => (
            <ImagePicker
              key={k}
              label={`${k + 1}. ${CAMPFIRE_STAGE_LABELS[k]}${k === 0 ? ' (รูปตอนปลาโผล่)' : ''}`}
              value={config.fishStages[k] || undefined}
              onChange={(src) =>
                set({ fishStages: config.fishStages.map((s, i) => (i === k ? src ?? '' : s)) })
              }
              {...picker}
            />
          ))}
        </div>
        <SliderRow
          label="ขนาดปลา"
          value={config.fishWidthPercent}
          min={3}
          max={50}
          onChange={(v) => set({ fishWidthPercent: v })}
        />
      </div>

      {/* Timing & gestures */}
      <div className="bg-[#1b1d24] border border-[#323746] rounded-lg p-3 space-y-2.5">
        <div className="text-[11px] font-bold text-orange-200">เวลา & ท่าทาง</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <NumberField
            label="เวลาปิ้ง / นับถอยหลัง (วินาที)"
            value={config.grillSec}
            min={CAMPFIRE_GRILL_SEC_MIN}
            max={CAMPFIRE_GRILL_SEC_MAX}
            onChange={(v) => set({ grillSec: Math.round(v) })}
          />
          <NumberField
            label="ไฟติดแล้วรอกี่วินาทีปลาจึงโผล่"
            value={config.fishDelaySec}
            min={0}
            max={30}
            step={0.5}
            onChange={(v) => set({ fishDelaySec: v })}
          />
          <NumberField
            label="กินกี่คำถึงหมด"
            hint="1 คำ = กวาดแขน 1 ครั้ง"
            value={config.biteCount}
            min={1}
            max={CAMPFIRE_MAX_BITES}
            onChange={(v) => set({ biteCount: Math.round(v) })}
          />
        </div>
        <div>
          <SliderRow
            label="ความไวการจับท่ากวาดแขน"
            value={config.swipeSensitivity}
            min={1}
            max={10}
            unit="/10"
            onChange={(v) => set({ swipeSensitivity: v })}
          />
          <div className="flex justify-between text-[10px] text-[#7c8497] -mt-0.5">
            <span>1 = ต้องกวาดแรงและไกล</span>
            <span>10 = ขยับนิดเดียวก็นับ</span>
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer text-xs">
          <input
            type="checkbox"
            checked={config.showHints}
            onChange={(e) => set({ showHints: e.target.checked })}
            className="w-4 h-4 accent-orange-500"
          />
          <span className="text-[#eceff6] font-semibold">แสดงข้อความบอกท่าบนจอ</span>
          <span className="text-[#8a92a6]">(เช่น “กวาดมือขึ้นเร็วๆ เพื่อเก็บฟืน (1/4)”)</span>
        </label>
      </div>
    </div>
  );
};
