import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { AdBreakCueSettings, AdDropObject, MediaAsset } from '@shared/types';
import { AD_DURATION_SEC_MAX, AD_DURATION_SEC_MIN, AD_MAX_OBJECTS, createAdDropObject } from '@shared/adBreak';
import { ImagePicker } from './BoxStyleEditorSection';
import { AdBreakLayer } from './AdBreakLayer';

interface AdBreakEditorSectionProps {
  /** Already normalized (normalizeAdBreakConfig) */
  config: AdBreakCueSettings;
  onChange: (next: AdBreakCueSettings) => void;
  imageAssets: MediaAsset[];
  onUploadMedia: (file: File) => Promise<MediaAsset | null>;
}

export const NumberField: React.FC<{
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}> = ({ label, hint, value, min, max, step = 1, onChange }) => (
  <div>
    <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">{label}</label>
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      onChange={(e) => {
        const n = Number(e.target.value);
        if (e.target.value !== '' && Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
      }}
      className="obs-input w-full rounded px-2.5 py-1.5 text-xs font-mono"
    />
    {hint && <div className="text-[10px] text-[#7c8497] mt-0.5 leading-snug">{hint}</div>}
  </div>
);

export const Toggle: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void }> = ({
  label,
  checked,
  onChange,
}) => (
  <label className="flex items-start gap-2 text-[11px] text-[#c9d0e0] cursor-pointer leading-snug">
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="mt-0.5 accent-yellow-400"
    />
    <span>{label}</span>
  </label>
);

/** Scene Properties for an `adbreak` cue */
export const AdBreakEditorSection: React.FC<AdBreakEditorSectionProps> = ({
  config,
  onChange,
  imageAssets,
  onUploadMedia,
}) => {
  const set = (patch: Partial<AdBreakCueSettings>) => onChange({ ...config, ...patch });
  const setObject = (idx: number, patch: Partial<AdDropObject>) =>
    set({ objects: config.objects.map((o, i) => (i === idx ? { ...o, ...patch } : o)) });
  const moveObject = (idx: number, dir: -1 | 1) => {
    const next = config.objects.slice();
    const j = idx + dir;
    if (j < 0 || j >= next.length) return;
    [next[idx], next[j]] = [next[j], next[idx]];
    set({ objects: next });
  };

  return (
    <div className="space-y-3 bg-[#232630] border border-[#4a4426] rounded-lg p-3.5">
      <div className="font-display text-[11px] font-bold uppercase tracking-[0.14em] text-[#facc15]">
        Ad Break — โฆษณาคั่น (คนดูกดให้ของหล่น / นักแสดงรับ)
      </div>

      {/* Live look */}
      <div className="relative w-full aspect-video rounded overflow-hidden border border-[#3a3f4f] bg-black">
        <AdBreakLayer config={config} runtime={null} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label="ความยาวโฆษณา (วินาที)"
          hint="เวลาที่แถบเหลืองวิ่งจากซ้ายสุดไปขวาสุด (วิ่งรอบเดียว จบแล้วขึ้นปุ่ม X)"
          value={config.durationSec}
          min={AD_DURATION_SEC_MIN}
          max={AD_DURATION_SEC_MAX}
          onChange={(durationSec) => set({ durationSec: Math.round(durationSec) })}
        />
        <div>
          <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">ป้ายมุมจอ</label>
          <input
            type="text"
            value={config.adLabel}
            maxLength={40}
            onChange={(e) => set({ adLabel: e.target.value })}
            className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
          />
          <div className="text-[10px] text-[#7c8497] mt-0.5">ป้ายเหลืองข้างตัวนับเวลา เช่น โฆษณา / Ad</div>
        </div>
        <div>
          <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">แสดงบน</label>
          <select
            value={config.display}
            onChange={(e) => set({ display: e.target.value === 'floor' ? 'floor' : 'wall' })}
            className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
          >
            <option value="wall">Wall (จอกำแพง)</option>
            <option value="floor">Floor (จอพื้น)</option>
          </select>
        </div>
        <ImagePicker
          label="ภาพพื้นหลังโฆษณา"
          value={config.backgroundSrc || undefined}
          onChange={(src) => set({ backgroundSrc: src ?? '' })}
          imageAssets={imageAssets}
          onUploadMedia={onUploadMedia}
        />
      </div>

      {/* Objects */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-[#b8c0d4] font-semibold">
            ของที่หล่นได้ ({config.objects.length}/{AD_MAX_OBJECTS})
          </span>
          <button
            type="button"
            disabled={config.objects.length >= AD_MAX_OBJECTS}
            onClick={() => set({ objects: [...config.objects, createAdDropObject(config.objects.length)] })}
            className="obs-btn px-2 py-1 rounded text-[11px] flex items-center gap-1 disabled:opacity-40"
          >
            <Plus className="w-3 h-3" aria-hidden="true" /> เพิ่มของ
          </button>
        </div>
        {config.objects.map((obj, i) => (
          <div key={obj.id} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end bg-[#1c1f27] border border-[#323746] rounded p-2">
            <ImagePicker
              label={`รูปชิ้นที่ ${i + 1}`}
              value={obj.src || undefined}
              onChange={(src) => setObject(i, { src: src ?? '' })}
              imageAssets={imageAssets}
              onUploadMedia={onUploadMedia}
            />
            <div className="space-y-1.5 min-w-0">
              <input
                type="text"
                value={obj.label}
                aria-label={`ชื่อชิ้นที่ ${i + 1}`}
                onChange={(e) => setObject(i, { label: e.target.value })}
                className="obs-input w-full rounded px-2 py-1 text-[11px]"
              />
              <label className="flex items-center gap-1.5 text-[10px] text-[#98a0b3]">
                <span className="shrink-0">ขนาด</span>
                <input
                  type="range"
                  min={3}
                  max={25}
                  step={0.5}
                  value={obj.widthPercent}
                  aria-label={`ขนาดชิ้นที่ ${i + 1}`}
                  onChange={(e) => setObject(i, { widthPercent: Number(e.target.value) })}
                  className="flex-1 min-w-0 accent-yellow-400"
                />
                <span className="font-mono tabular-nums text-white w-8 text-right">{obj.widthPercent}%</span>
              </label>
            </div>
            <div className="flex items-center gap-0.5">
              <button type="button" onClick={() => moveObject(i, -1)} disabled={i === 0} aria-label="เลื่อนขึ้น" className="obs-btn p-1 rounded disabled:opacity-30">
                <ArrowUp className="w-3 h-3" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => moveObject(i, 1)} disabled={i === config.objects.length - 1} aria-label="เลื่อนลง" className="obs-btn p-1 rounded disabled:opacity-30">
                <ArrowDown className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => set({ objects: config.objects.filter((_, j) => j !== i) })}
                disabled={config.objects.length <= 1}
                aria-label={`ลบชิ้นที่ ${i + 1}`}
                className="obs-btn p-1 rounded text-rose-300 disabled:opacity-30"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Falling */}
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label="เวลาตกถึงพื้น — เร็วสุด (วินาที)"
          value={config.fallSecMin}
          min={0.6}
          max={15}
          step={0.1}
          onChange={(fallSecMin) => set({ fallSecMin, fallSecMax: Math.max(fallSecMin, config.fallSecMax) })}
        />
        <NumberField
          label="เวลาตกถึงพื้น — ช้าสุด (วินาที)"
          hint="แต่ละชิ้นสุ่มความเร็วอยู่ระหว่างสองค่านี้"
          value={config.fallSecMax}
          min={config.fallSecMin}
          max={15}
          step={0.1}
          onChange={(fallSecMax) => set({ fallSecMax })}
        />
        <NumberField
          label="ของบนจอพร้อมกันได้สูงสุด (ชิ้น)"
          hint="กันจอรก / กันเครื่องหน่วงเมื่อคนกดรัวๆ"
          value={config.maxOnScreen}
          min={1}
          max={40}
          onChange={(maxOnScreen) => set({ maxOnScreen: Math.round(maxOnScreen) })}
        />
        <NumberField
          label="ปล่อยของได้สูงสุด (ชิ้น/วินาที)"
          hint="กดเกินกว่านี้ก็ไม่ปล่อยเพิ่ม (ระบบทิ้งส่วนเกินเอง)"
          value={config.maxDropsPerSec}
          min={0.2}
          max={20}
          step={0.1}
          onChange={(maxDropsPerSec) => set({ maxDropsPerSec })}
        />
        <NumberField
          label="ปล่อยเองถ้าไม่มีใครกด ทุกๆ (วินาที)"
          hint="0 = ไม่ปล่อยเอง"
          value={config.idleDropEverySec}
          min={0}
          max={60}
          step={0.5}
          onChange={(idleDropEverySec) => set({ idleDropEverySec })}
        />
        <NumberField
          label="ระดับพื้น (% จากบนจอ)"
          hint="ของที่รับไม่ทันจะตกลงตรงนี้"
          value={Math.round(config.groundY * 100)}
          min={30}
          max={100}
          onChange={(v) => set({ groundY: v / 100 })}
        />
        <NumberField
          label="ระยะรับเผื่อรอบตัว (% ความกว้างจอ)"
          hint="มากขึ้น = รับง่ายขึ้น"
          value={config.hitPaddingPercent}
          min={0}
          max={15}
          step={0.5}
          onChange={(hitPaddingPercent) => set({ hitPaddingPercent })}
        />
      </div>

      <div className="space-y-1.5">
        <Toggle
          label="มือถือคนดูแสดงเป็นช่องสี่เหลี่ยม 1 ช่องต่อของ 1 ชิ้นให้เลือก (ปิด = ปุ่มใหญ่ปุ่มเดียวกลางจอ สุ่มของให้)"
          checked={config.audiencePicksObject}
          onChange={(audiencePicksObject) => set({ audiencePicksObject })}
        />
        <Toggle label="แสดงตัวนับ รับได้ / พลาด" checked={config.showScore} onChange={(showScore) => set({ showScore })} />
        <Toggle
          label="กด X แล้วไปคิวถัดไป"
          checked={config.closeGoesToNextCue}
          onChange={(closeGoesToNextCue) => set({ closeGoesToNextCue })}
        />
        <Toggle
          label="แสดงโครงร่างตัวคนที่กล้องเห็นบนจอ (ใช้ตอนซ้อม)"
          checked={config.showBodyOutline}
          onChange={(showBodyOutline) => set({ showBodyOutline })}
        />
      </div>
      <p className="text-[10px] text-[#7c8497] leading-snug">
        การจับตัวคนใช้กล้องในหน้า Operator (โหมด MediaPipe หรือ ml5) และ Calibration 4 มุมของจอนี้ —
        ถ้ากล้องมีปัญหา คลิกของที่กำลังตกบนจอ Program เพื่อนับว่ารับได้แทน
      </p>
    </div>
  );
};
