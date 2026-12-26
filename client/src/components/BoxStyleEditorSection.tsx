import React, { useState } from 'react';
import { Copy, Eye, EyeOff, ImageOff, Minus, Plus, Upload } from 'lucide-react';
import type { CueBoxStyles, MediaAsset } from '@shared/types';
import {
  BOX_SCALE_MAX,
  BOX_SCALE_MIN,
  STAT_BAR_META,
  WALL_BOX_META,
  hasAnyBoxStyle,
  normalizeBoxScale,
  patchBoxStyle,
  patchStatBarStyle,
  resolveBoxScale,
  resolveTextTone,
} from '@shared/boxStyles';
import { useDraftValue } from '../lib/useDraftValue';

interface BoxScaleSliderProps {
  /** Current stored scale (undefined = 100%) */
  value: number | undefined;
  /** Called with the value to store (undefined = back to 100%) */
  onChange: (scale: number | undefined) => void;
  /** Accessible name, e.g. the box label */
  name: string;
  /** Wait this long after the last change before saving (for controls that save to the server) */
  commitDelayMs?: number;
  className?: string;
}

/** Shrink / grow a wall box: slider 50–200% with −/+ steps and a reset */
export const BoxScaleSlider: React.FC<BoxScaleSliderProps> = ({
  value,
  onChange,
  name,
  commitDelayMs = 0,
  className = '',
}) => {
  const { draft, update, flush } = useDraftValue(
    resolveBoxScale({ scale: value }),
    (next: number) => onChange(normalizeBoxScale(next)),
    commitDelayMs
  );
  const pct = Math.round(draft * 100);
  const step = (delta: number) =>
    update(Math.max(BOX_SCALE_MIN, Math.min(BOX_SCALE_MAX, Math.round((draft + delta) * 100) / 100)));

  return (
    <div className={`flex items-center gap-1 ${className}`}>
      <button
        type="button"
        onClick={() => step(-0.1)}
        disabled={draft <= BOX_SCALE_MIN}
        aria-label={`ย่อ ${name}`}
        className="obs-btn shrink-0 p-0.5 rounded disabled:opacity-40"
      >
        <Minus className="w-3 h-3" aria-hidden="true" />
      </button>
      <input
        type="range"
        aria-label={`ขนาด ${name}`}
        min={BOX_SCALE_MIN * 100}
        max={BOX_SCALE_MAX * 100}
        step={5}
        value={pct}
        onChange={(e) => update(Number(e.target.value) / 100)}
        onPointerUp={flush}
        className="min-w-0 flex-1 accent-[#4e7cf5]"
      />
      <button
        type="button"
        onClick={() => step(0.1)}
        disabled={draft >= BOX_SCALE_MAX}
        aria-label={`ขยาย ${name}`}
        className="obs-btn shrink-0 p-0.5 rounded disabled:opacity-40"
      >
        <Plus className="w-3 h-3" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => update(1)}
        title="กลับเป็นขนาดปกติ (100%)"
        className={`shrink-0 w-11 text-right font-mono text-[10.5px] tabular-nums ${
          pct === 100 ? 'text-[#98a0b3]' : 'text-sky-300 hover:underline'
        }`}
      >
        {pct}%
      </button>
    </div>
  );
};

interface ImagePickerProps {
  label: string;
  value: string | undefined;
  onChange: (src: string | undefined) => void;
  imageAssets: MediaAsset[];
  onUploadMedia: (file: File) => Promise<MediaAsset | null>;
}

/** Thumbnail + uploaded-image select + upload + clear, for any image slot */
export const ImagePicker: React.FC<ImagePickerProps> = ({ label, value, onChange, imageAssets, onUploadMedia }) => {
  const [uploading, setUploading] = useState(false);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    const uploaded = await onUploadMedia(file);
    setUploading(false);
    if (uploaded) onChange(uploaded.url);
  };

  return (
    <div className="min-w-0">
      <div className="text-[10.5px] text-[#98a0b3] font-medium mb-1">{label}</div>
      <div className="flex items-center gap-1.5">
        <div
          className="w-8 h-8 shrink-0 rounded border border-[#3a3f4f] overflow-hidden flex items-center justify-center"
          style={{
            // Dark checkerboard so transparent PNG frames are visible
            backgroundColor: '#1f232e',
            backgroundImage:
              'linear-gradient(45deg,#2d3242 25%,transparent 25%,transparent 75%,#2d3242 75%),linear-gradient(45deg,#2d3242 25%,transparent 25%,transparent 75%,#2d3242 75%)',
            backgroundSize: '8px 8px',
            backgroundPosition: '0 0,4px 4px',
          }}
        >
          {value ? (
            <img src={value} alt="" className="w-full h-full object-contain" />
          ) : (
            <ImageOff className="w-3.5 h-3.5 text-[#666e82]" aria-hidden="true" />
          )}
        </div>
        <select
          aria-label={label}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value || undefined)}
          className="obs-input min-w-0 flex-1 rounded px-2 py-1 text-[11px]"
        >
          <option value="">(ค่าเริ่มต้น)</option>
          {value && !imageAssets.some((a) => a.url === value) && <option value={value}>{value}</option>}
          {imageAssets.map((a) => (
            <option key={a.filename} value={a.url}>
              {a.filename}
            </option>
          ))}
        </select>
        <label
          title="อัปโหลดรูป"
          className="obs-btn shrink-0 cursor-pointer p-1.5 rounded"
        >
          {uploading ? (
            <span className="block w-3.5 h-3.5 text-[10px] leading-3 text-center">…</span>
          ) : (
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span className="sr-only">อัปโหลดรูปสำหรับ {label}</span>
          <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleUpload(e)} />
        </label>
      </div>
    </div>
  );
};

interface VisibilityToggleProps {
  visible: boolean;
  onToggle: () => void;
  name: string;
}

const VisibilityToggle: React.FC<VisibilityToggleProps> = ({ visible, onToggle, name }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-pressed={!visible}
    aria-label={visible ? `ซ่อน ${name}` : `แสดง ${name}`}
    className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-bold border transition-colors ${
      visible
        ? 'bg-emerald-950/70 border-emerald-600/60 text-emerald-300 hover:bg-emerald-900/70'
        : 'obs-btn text-[#8a92a6]'
    }`}
  >
    {visible ? <Eye className="w-3 h-3" aria-hidden="true" /> : <EyeOff className="w-3 h-3" aria-hidden="true" />}
    {visible ? 'แสดง' : 'ซ่อน'}
  </button>
);

interface BoxStyleEditorSectionProps {
  styles: CueBoxStyles | undefined;
  onChange: (styles: CueBoxStyles) => void;
  imageAssets: MediaAsset[];
  onUploadMedia: (file: File) => Promise<MediaAsset | null>;
  /** Copies these box styles to every cue in the show */
  onApplyToAllCues?: (styles: CueBoxStyles | undefined) => void;
}

export const BoxStyleEditorSection: React.FC<BoxStyleEditorSectionProps> = ({
  styles,
  onChange,
  imageAssets,
  onUploadMedia,
  onApplyToAllCues,
}) => {
  const picker = { imageAssets, onUploadMedia };

  return (
    <div className="space-y-3 bg-[#232630] border border-[#323746] rounded-lg p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-display text-[11px] font-bold uppercase tracking-[0.14em] text-indigo-300">
            หน้าตากล่องบนจอ Wall (ขนาด / กรอบ / หลอดค่า / ซ่อน)
          </div>
          <p className="text-[11px] text-[#98a0b3] mt-0.5 leading-snug">
            ใส่รูปกรอบ (แนะนำ PNG พื้นใส) แล้วรูปจะถูกยืดเต็มกล่อง ปล่อยว่าง = ใช้กล่องขาวแบบเดิม
          </p>
        </div>
        {onApplyToAllCues && (
          <button
            type="button"
            onClick={() => onApplyToAllCues(styles)}
            className="obs-btn inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded"
          >
            <Copy className="w-3 h-3" aria-hidden="true" />
            ใช้หน้าตานี้กับทุกฉาก
          </button>
        )}
      </div>

      {/* Boxes */}
      <div className="space-y-2">
        {WALL_BOX_META.map(({ key, label, hint }) => {
          const box = styles?.boxes?.[key] ?? {};
          const visible = !box.hidden;
          return (
            <div
              key={key}
              className={`bg-[#1b1d24] border rounded-lg p-2.5 space-y-2 ${visible ? 'border-[#323746]' : 'border-dashed border-[#383d4c] opacity-65'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#eceff6]">{label}</div>
                  <div className="text-[10.5px] text-[#8a92a6]">{hint}</div>
                </div>
                <VisibilityToggle
                  name={label}
                  visible={visible}
                  onToggle={() => onChange(patchBoxStyle(styles, key, { hidden: visible }))}
                />
              </div>
              {visible && (
                <div className="flex items-center gap-2">
                  <span className="text-[10.5px] text-[#98a0b3] font-medium shrink-0">ขนาดกล่อง</span>
                  <BoxScaleSlider
                    name={label}
                    value={box.scale}
                    onChange={(scale) => onChange(patchBoxStyle(styles, key, { scale }))}
                    className="flex-1 max-w-xs"
                  />
                </div>
              )}
              {visible && (
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
                  <ImagePicker
                    label="รูปกรอบกล่อง"
                    value={box.frameSrc}
                    onChange={(frameSrc) => onChange(patchBoxStyle(styles, key, { frameSrc }))}
                    {...picker}
                  />
                  <div>
                    <div className="text-[10.5px] text-[#98a0b3] font-medium mb-1">สีตัวอักษร</div>
                    <select
                      aria-label={`สีตัวอักษรใน ${label}`}
                      value={box.textTone ?? ''}
                      onChange={(e) =>
                        onChange(
                          patchBoxStyle(styles, key, {
                            textTone: (e.target.value || undefined) as 'dark' | 'light' | undefined,
                          })
                        )
                      }
                      className="obs-input rounded px-2 py-1 text-[11px]"
                    >
                      <option value="">
                        อัตโนมัติ ({resolveTextTone(box) === 'light' ? 'ขาว' : 'เข้ม'})
                      </option>
                      <option value="light">ขาว (กรอบสีเข้ม)</option>
                      <option value="dark">เข้ม (กรอบสีอ่อน)</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Stat bars */}
      <div className="space-y-2">
        <div className="text-[11px] font-bold text-[#dce1ec]">หลอดค่าสถานะ</div>
        {STAT_BAR_META.map(({ key, label }) => {
          const bar = styles?.statBars?.[key] ?? {};
          const visible = !bar.hidden;
          return (
            <div
              key={key}
              className={`bg-[#1b1d24] border rounded-lg p-2.5 space-y-2 ${visible ? 'border-[#323746]' : 'border-dashed border-[#383d4c] opacity-65'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-semibold text-[#eceff6]">{label}</span>
                  {visible && !bar.fillSrc && (
                    <label className="inline-flex items-center gap-1 text-[10.5px] text-[#98a0b3]">
                      <input
                        type="color"
                        aria-label={`สีหลอด ${label}`}
                        value={bar.fillColor ?? '#0ea5e9'}
                        onChange={(e) => onChange(patchStatBarStyle(styles, key, { fillColor: e.target.value }))}
                        className="w-5 h-5 rounded bg-transparent cursor-pointer"
                      />
                      {bar.fillColor ? (
                        <button
                          type="button"
                          onClick={() => onChange(patchStatBarStyle(styles, key, { fillColor: undefined }))}
                          className="underline hover:text-white"
                        >
                          ใช้สีเดิม
                        </button>
                      ) : (
                        'สีเดิม'
                      )}
                    </label>
                  )}
                </div>
                <VisibilityToggle
                  name={`หลอด ${label}`}
                  visible={visible}
                  onToggle={() => onChange(patchStatBarStyle(styles, key, { hidden: visible }))}
                />
              </div>
              {visible && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <ImagePicker
                    label="ไอคอน"
                    value={bar.iconSrc}
                    onChange={(iconSrc) => onChange(patchStatBarStyle(styles, key, { iconSrc }))}
                    {...picker}
                  />
                  <ImagePicker
                    label="รูปหลอด (ส่วนที่เต็ม)"
                    value={bar.fillSrc}
                    onChange={(fillSrc) => onChange(patchStatBarStyle(styles, key, { fillSrc }))}
                    {...picker}
                  />
                  <ImagePicker
                    label="รูปหลอด (ส่วนที่ว่าง)"
                    value={bar.trackSrc}
                    onChange={(trackSrc) => onChange(patchStatBarStyle(styles, key, { trackSrc }))}
                    {...picker}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {hasAnyBoxStyle(styles) && (
        <button
          type="button"
          onClick={() => onChange({})}
          className="text-xs text-red-400 hover:underline font-semibold"
        >
          ล้างการแต่งทั้งหมดของฉากนี้
        </button>
      )}
    </div>
  );
};
