import React from 'react';
import type { MediaAsset, WhackMoleCueSettings } from '@shared/types';
import { MOLE_HOLE_COUNT } from '@shared/whackMole';
import { ImagePicker } from './BoxStyleEditorSection';
import { NumberField, Toggle } from './AdBreakEditorSection';
import { WhackMoleLayer } from './WhackMoleLayer';

interface WhackMoleEditorSectionProps {
  /** Already normalized (normalizeWhackMoleConfig) */
  config: WhackMoleCueSettings;
  onChange: (next: WhackMoleCueSettings) => void;
  imageAssets: MediaAsset[];
  onUploadMedia: (file: File) => Promise<MediaAsset | null>;
}

/** Scene Properties for a `whackmole` cue */
export const WhackMoleEditorSection: React.FC<WhackMoleEditorSectionProps> = ({
  config,
  onChange,
  imageAssets,
  onUploadMedia,
}) => {
  const set = (patch: Partial<WhackMoleCueSettings>) => onChange({ ...config, ...patch });
  const maxStay = Math.min(15, config.playSec / 2);

  return (
    <div className="space-y-3 bg-[#232630] border border-[#3a5a30] rounded-lg p-3.5">
      <div className="font-display text-[11px] font-bold uppercase tracking-[0.14em] text-lime-300">
        Whack-a-Mole — ตีตุ่น (เล่นบนจอพื้น / คนดูเล่นบนมือถือแยกคะแนน)
      </div>

      <div className="relative w-full aspect-video rounded overflow-hidden border border-[#3a3f4f] bg-black">
        <WhackMoleLayer config={config} runtime={null} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <NumberField label="เวลาเตรียมตัว (วินาที)" hint="0 = เริ่มเล่นทันที" value={config.prepSec} min={0} max={300} onChange={(v) => set({ prepSec: Math.round(v) })} />
        <NumberField
          label="เวลาเล่น (วินาที)"
          hint={`รวมทั้งฉาก ${config.prepSec + config.playSec} วินาที`}
          value={config.playSec}
          min={5}
          max={300}
          onChange={(v) => {
            const playSec = Math.round(v);
            const staySecMin = Math.min(config.staySecMin, playSec / 2);
            set({ playSec, staySecMin });
          }}
        />
        <NumberField
          label="ตุ่นอยู่นานน้อยสุด (วินาที)"
          value={config.staySecMin}
          min={0.8}
          max={maxStay}
          step={0.1}
          onChange={(staySecMin) => set({ staySecMin, staySecMax: Math.max(staySecMin, config.staySecMax) })}
        />
        <NumberField
          label="ตุ่นอยู่นานมากสุด (วินาที)"
          hint="แต่ละตัวสุ่มเวลาระหว่างสองค่านี้"
          value={config.staySecMax}
          min={config.staySecMin}
          max={15}
          step={0.1}
          onChange={(staySecMax) => set({ staySecMax })}
        />
        <NumberField label="ตุ่นโผล่พร้อมกันสูงสุด (ตัว)" value={config.maxMoles} min={1} max={MOLE_HOLE_COUNT} onChange={(v) => set({ maxMoles: Math.round(v) })} />
        <NumberField label="เว้นช่วงก่อนตัวถัดไป (วินาที)" value={config.spawnGapSec} min={0.1} max={10} step={0.1} onChange={(spawnGapSec) => set({ spawnGapSec })} />
        <NumberField label="ขนาดหลุม (% ความกว้างจอ)" value={config.holeSizePercent} min={8} max={17} step={0.5} onChange={(holeSizePercent) => set({ holeSizePercent })} />
        <NumberField
          label="ระยะเหยียบเผื่อรอบหลุม (%)"
          hint="มากขึ้น = เหยียบโดนง่ายขึ้น"
          value={config.hitPaddingPercent}
          min={0}
          max={10}
          step={0.5}
          onChange={(hitPaddingPercent) => set({ hitPaddingPercent })}
        />
        <NumberField label="ขนาดเงาคน (% ความกว้างจอ)" value={config.shadowSizePercent} min={4} max={30} step={0.5} onChange={(shadowSizePercent) => set({ shadowSizePercent })} />
        <div>
          <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">ชื่อเกมบนจอ</label>
          <input
            type="text"
            value={config.title}
            maxLength={40}
            aria-label="ชื่อเกมบนจอ"
            onChange={(e) => set({ title: e.target.value })}
            className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
          />
        </div>
        <ImagePicker label="ภาพพื้นหลัง (ว่าง = สนามหญ้า)" value={config.backgroundSrc || undefined} onChange={(src) => set({ backgroundSrc: src ?? '' })} imageAssets={imageAssets} onUploadMedia={onUploadMedia} />
        <ImagePicker label="รูปตุ่น (ว่าง = ตุ่นในระบบ)" value={config.moleSrc || undefined} onChange={(src) => set({ moleSrc: src ?? '' })} imageAssets={imageAssets} onUploadMedia={onUploadMedia} />
        <ImagePicker label="รูปตุ่นโดนทุบ (ไม่บังคับ)" value={config.moleHitSrc || undefined} onChange={(src) => set({ moleHitSrc: src ?? '' })} imageAssets={imageAssets} onUploadMedia={onUploadMedia} />
      </div>

      <div className="space-y-1.5">
        <Toggle label="แสดงเงาใต้ตัวคนที่กล้องเห็นบนพื้น" checked={config.showShadow} onChange={(showShadow) => set({ showShadow })} />
        <Toggle label="แสดงเวลาและคะแนนบนจอกำแพงด้วย" checked={config.showWallPanel} onChange={(showWallPanel) => set({ showWallPanel })} />
      </div>
      <p className="text-[10px] text-[#7c8497] leading-snug">
        การเหยียบใช้กล้องในหน้า Operator — ลากหมุด 4 มุม (TL/TR/BR/BL) ให้ตรงกับมุมภาพที่ฉายบนพื้นจริง และให้กล้องเห็นเท้าคน
      </p>
    </div>
  );
};
