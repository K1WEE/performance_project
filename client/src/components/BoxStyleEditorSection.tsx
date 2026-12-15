import React, { useState } from 'react';
import { Copy, Eye, EyeOff, ImageOff, Upload } from 'lucide-react';
import type { CueBoxStyles, MediaAsset } from '@shared/types';
import {
  STAT_BAR_META,
  WALL_BOX_META,
  hasAnyBoxStyle,
  patchBoxStyle,
  patchStatBarStyle,
  resolveTextTone,
} from '@shared/boxStyles';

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
      <div className="text-[11px] text-slate-600 font-medium mb-1">{label}</div>
      <div className="flex items-center gap-1.5">
        <div
          className="w-9 h-9 shrink-0 rounded-md border border-slate-300 overflow-hidden flex items-center justify-center"
          style={{
            // Checkerboard so transparent PNG frames are visible
            backgroundColor: '#e2e8f0',
            backgroundImage:
              'linear-gradient(45deg,#cbd5e1 25%,transparent 25%,transparent 75%,#cbd5e1 75%),linear-gradient(45deg,#cbd5e1 25%,transparent 25%,transparent 75%,#cbd5e1 75%)',
            backgroundSize: '8px 8px',
            backgroundPosition: '0 0,4px 4px',
          }}
        >
          {value ? (
            <img src={value} alt="" className="w-full h-full object-contain" />
          ) : (
            <ImageOff className="w-4 h-4 text-slate-400" aria-hidden="true" />
          )}
        </div>
        <select
          aria-label={label}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value || undefined)}
          className="min-w-0 flex-1 bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-xs text-slate-900"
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
          className="shrink-0 cursor-pointer p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition-colors"
        >
          {uploading ? (
            <span className="block w-4 h-4 text-[10px] leading-4 text-center">…</span>
          ) : (
            <Upload className="w-4 h-4" aria-hidden="true" />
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
    className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold border transition-colors ${
      visible
        ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
        : 'bg-slate-200 border-slate-300 text-slate-600 hover:bg-slate-300'
    }`}
  >
    {visible ? <Eye className="w-3.5 h-3.5" aria-hidden="true" /> : <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />}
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
    <div className="space-y-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-display text-xs font-bold uppercase tracking-[0.16em] text-indigo-700">
            หน้าตากล่องบนจอ Wall (กรอบ / หลอดค่า / ซ่อน)
          </div>
          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
            ใส่รูปกรอบ (แนะนำ PNG พื้นใส) แล้วรูปจะถูกยืดเต็มกล่อง ปล่อยว่าง = ใช้กล่องขาวแบบเดิม
          </p>
        </div>
        {onApplyToAllCues && (
          <button
            type="button"
            onClick={() => onApplyToAllCues(styles)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white hover:bg-indigo-50 border border-indigo-300 text-indigo-800 px-3 py-1.5 rounded-lg transition-colors"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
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
              className={`bg-white border rounded-xl p-3 space-y-2 ${visible ? 'border-slate-200' : 'border-dashed border-slate-300 opacity-75'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900">{label}</div>
                  <div className="text-[11px] text-slate-500">{hint}</div>
                </div>
                <VisibilityToggle
                  name={label}
                  visible={visible}
                  onToggle={() => onChange(patchBoxStyle(styles, key, { hidden: visible }))}
                />
              </div>
              {visible && (
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
                  <ImagePicker
                    label="รูปกรอบกล่อง"
                    value={box.frameSrc}
                    onChange={(frameSrc) => onChange(patchBoxStyle(styles, key, { frameSrc }))}
                    {...picker}
                  />
                  <div>
                    <div className="text-[11px] text-slate-600 font-medium mb-1">สีตัวอักษร</div>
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
                      className="bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-xs text-slate-900"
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
        <div className="text-xs font-bold text-slate-800">หลอดค่าสถานะ</div>
        {STAT_BAR_META.map(({ key, label }) => {
          const bar = styles?.statBars?.[key] ?? {};
          const visible = !bar.hidden;
          return (
            <div
              key={key}
              className={`bg-white border rounded-xl p-3 space-y-2 ${visible ? 'border-slate-200' : 'border-dashed border-slate-300 opacity-75'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold text-slate-900">{label}</span>
                  {visible && !bar.fillSrc && (
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                      <input
                        type="color"
                        aria-label={`สีหลอด ${label}`}
                        value={bar.fillColor ?? '#0ea5e9'}
                        onChange={(e) => onChange(patchStatBarStyle(styles, key, { fillColor: e.target.value }))}
                        className="w-6 h-6 rounded bg-transparent cursor-pointer"
                      />
                      {bar.fillColor ? (
                        <button
                          type="button"
                          onClick={() => onChange(patchStatBarStyle(styles, key, { fillColor: undefined }))}
                          className="underline hover:text-slate-900"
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
          className="text-xs text-red-600 hover:underline font-semibold"
        >
          ล้างการแต่งทั้งหมดของฉากนี้
        </button>
      )}
    </div>
  );
};
