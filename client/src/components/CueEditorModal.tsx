import React, { useEffect, useState } from 'react';
import { Image as ImageIcon, Plus, Trash2, Upload, X } from 'lucide-react';
import type {
  CueMode,
  MediaAsset,
  SceneCue,
  SfxName,
  VoteOption,
  WallBuiltinPreset,
} from '@shared/types';

interface CueEditorModalProps {
  cue: SceneCue;
  mediaAssets: MediaAsset[];
  onClose: () => void;
  onSave: (updated: SceneCue) => void;
  onUploadMedia: (file: File) => Promise<MediaAsset | null>;
}

const SFX_OPTIONS: Array<{ value: '' | SfxName; label: string }> = [
  { value: '', label: 'None' },
  { value: 'transition', label: 'Transition Chime' },
  { value: 'splash', label: 'Water Splash' },
  { value: 'catch', label: 'Fish Catch' },
  { value: 'vote_start', label: 'Vote Start' },
  { value: 'vote_lock', label: 'Vote Lock' },
  { value: 'warning', label: 'Arsenic Warning' },
  { value: 'heartbeat', label: 'Heartbeat Tension' },
  { value: 'ending', label: 'Ending Chord' },
];

export const CueEditorModal: React.FC<CueEditorModalProps> = ({
  cue,
  mediaAssets,
  onClose,
  onSave,
  onUploadMedia,
}) => {
  const [draft, setDraft] = useState<SceneCue>(() => structuredClone(cue));
  const [uploading, setUploading] = useState(false);
  const [uploadingOptionIdx, setUploadingOptionIdx] = useState<number | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'wall' | 'bgm'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    const uploaded = await onUploadMedia(file);
    setUploading(false);
    if (!uploaded) return;

    if (target === 'bgm') {
      setDraft((prev) => ({ ...prev, audio: { ...prev.audio, bgmSrc: uploaded.url } }));
    } else {
      const mediaType = uploaded.kind === 'video' ? 'video' : 'image';
      setDraft((prev) => ({
        ...prev,
        wallMedia: { ...prev.wallMedia, type: mediaType, src: uploaded.url },
      }));
    }
  };

  const handleOptionImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    optionIdx: number
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingOptionIdx(optionIdx);
    const uploaded = await onUploadMedia(file);
    setUploadingOptionIdx(null);
    if (!uploaded) return;
    updateOption(optionIdx, { imageUrl: uploaded.url });
  };

  const ensureVoteConfig = () => {
    if (draft.voteConfig) return;
    setDraft((prev) => ({
      ...prev,
      voteConfig: {
        question: 'คำถามสำหรับผู้ชม',
        durationSec: 20,
        options: [
          {
            id: `opt-${Date.now()}-1`,
            label: 'ตัวเลือกที่ 1',
            sublabel: '',
            color: '#0284c7',
            statDelta: { water: 15 },
          },
          {
            id: `opt-${Date.now()}-2`,
            label: 'ตัวเลือกที่ 2',
            sublabel: '',
            color: '#ea580c',
            statDelta: { hunger: 15 },
          },
        ],
      },
    }));
  };

  const updateOption = (idx: number, patch: Partial<VoteOption>) => {
    setDraft((prev) => {
      if (!prev.voteConfig) return prev;
      const options = prev.voteConfig.options.map((o, i) => (i === idx ? { ...o, ...patch } : o));
      return { ...prev, voteConfig: { ...prev.voteConfig, options } };
    });
  };

  const addOption = () => {
    const palette = ['#0284c7', '#ea580c', '#059669', '#7c3aed'];
    setDraft((prev) => {
      const curr = prev.voteConfig ?? { question: 'คำถามโหวต', durationSec: 20, options: [] };
      return {
        ...prev,
        voteConfig: {
          ...curr,
          options: [
            ...curr.options,
            {
              id: `opt-${Date.now()}`,
              label: `ตัวเลือก ${curr.options.length + 1}`,
              sublabel: '',
              color: palette[curr.options.length % palette.length],
              statDelta: {},
            },
          ],
        },
      };
    });
  };

  const removeOption = (idx: number) => {
    setDraft((prev) => {
      if (!prev.voteConfig) return prev;
      return {
        ...prev,
        voteConfig: {
          ...prev.voteConfig,
          options: prev.voteConfig.options.filter((_, i) => i !== idx),
        },
      };
    });
  };

  const visualAssets = mediaAssets.filter((a) => a.kind === 'image' || a.kind === 'video');
  const imageAssets = mediaAssets.filter((a) => a.kind === 'image');
  const audioAssets = mediaAssets.filter((a) => a.kind === 'audio');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cue-editor-title"
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl text-slate-900">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="cue-editor-title" className="font-display text-lg font-bold text-slate-900">
              แก้ไขฉาก / Cue Editor
            </h2>
            <p className="font-mono text-xs text-slate-500">ID: {draft.id}</p>
          </div>
          <button
            aria-label="Close cue editor"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-sm">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">ชื่อ Cue</label>
              <input
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Day</label>
              <select
                value={draft.day}
                onChange={(e) => setDraft({ ...draft, day: Number(e.target.value) as 0 | 1 | 2 | 3 })}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
              >
                <option value={0}>Day 0 (Lobby)</option>
                <option value={1}>Day 1</option>
                <option value={2}>Day 2</option>
                <option value={3}>Day 3</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">เวลาแสดงบนจอ</label>
              <input
                value={draft.timeLabel}
                onChange={(e) => setDraft({ ...draft, timeLabel: e.target.value })}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">โหมดฉาก (Cue Mode)</label>
              <select
                value={draft.mode}
                onChange={(e) => {
                  const nextMode = e.target.value as CueMode;
                  setDraft({ ...draft, mode: nextMode });
                  if (nextMode === 'vote') ensureVoteConfig();
                }}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
              >
                <option value="lobby">Lobby (หน้าปก + QR ใหญ่)</option>
                <option value="story">Story (เล่าเรื่อง + HUD)</option>
                <option value="vote">Vote (เปิดโหวตสไตล์ Kahoot)</option>
                <option value="fishing">Fishing (มินิเกมจับปลาบนพื้น)</option>
                <option value="ending">Ending (บทสรุปจบโชว์)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">ระดับการแจ้งเตือน</label>
              <select
                value={draft.overlayText.alertLevel ?? 'none'}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    overlayText: {
                      ...draft.overlayText,
                      alertLevel: e.target.value as 'none' | 'warning' | 'danger',
                    },
                  })
                }
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
              >
                <option value="none">ปกติ (None)</option>
                <option value="warning">เตือนภัย (Warning - เหลือง)</option>
                <option value="danger">วิกฤต (Danger - แดงกระพริบ)</option>
              </select>
            </div>
          </div>

          {/* Wall Media & Text */}
          <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="font-display text-xs font-bold uppercase tracking-[0.16em] text-sky-700">
              Wall Projector Media & Overlay
            </div>
            <input
              placeholder="หัวข้อหลัก (Headline)"
              value={draft.overlayText.headline ?? ''}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  overlayText: { ...draft.overlayText, headline: e.target.value },
                })
              }
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
            />
            <textarea
              rows={2}
              placeholder="คำอธิบายรอง (Subtitle)"
              value={draft.overlayText.subtitle ?? ''}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  overlayText: { ...draft.overlayText, subtitle: e.target.value },
                })
              }
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs text-slate-700 font-medium mb-1">ประเภทพื้นหลัง</label>
                <select
                  value={draft.wallMedia.type}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      wallMedia: {
                        ...draft.wallMedia,
                        type: e.target.value as 'builtin' | 'image' | 'video',
                      },
                    })
                  }
                  className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
                >
                  <option value="builtin">Built-in Canvas Scene</option>
                  <option value="image">Image (PNG/JPG)</option>
                  <option value="video">Video (MP4/WebM)</option>
                </select>
              </div>

              {draft.wallMedia.type === 'builtin' ? (
                <div className="md:col-span-2">
                  <label className="block text-xs text-slate-700 font-medium mb-1">Preset บรรยากาศ</label>
                  <select
                    value={draft.wallMedia.builtinPreset ?? 'day1'}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        wallMedia: {
                          ...draft.wallMedia,
                          builtinPreset: e.target.value as WallBuiltinPreset,
                        },
                      })
                    }
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
                  >
                    <option value="lobby">Lobby (แม่น้ำยามเช้า + เรือหางยาว)</option>
                    <option value="day1">Day 1 (แม่น้ำโขงสว่างใสสะอาด)</option>
                    <option value="day2">Day 2 (หมอกเหลือง สารหนูเริ่มปนเปื้อน)</option>
                    <option value="day3">Day 3 (ฟ้าแดง วิกฤตสารหนู)</option>
                    <option value="ending">Ending (บทสรุปสงบสว่าง)</option>
                  </select>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs text-slate-700 font-medium mb-1">เลือกไฟล์ที่อัปโหลดไว้</label>
                    <select
                      value={draft.wallMedia.src}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          wallMedia: { ...draft.wallMedia, src: e.target.value },
                        })
                      }
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
                    >
                      <option value="">-- เลือกไฟล์ --</option>
                      {visualAssets.map((a) => (
                        <option key={a.filename} value={a.url}>
                          {a.filename}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="cursor-pointer bg-sky-600 hover:bg-sky-500 text-white font-bold px-3 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors">
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    {uploading ? 'กำลังอัปโหลด...' : 'อัปโหลดภาพ/วิดีโอ'}
                    <input
                      type="file"
                      accept="image/*,video/*"
                      className="hidden"
                      onChange={(e) => void handleFileUpload(e, 'wall')}
                    />
                  </label>
                </>
              )}
            </div>
          </div>

          {/* Floor River Settings */}
          <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="font-display text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">
              Floor River & Fishing Settings
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="flex justify-between text-xs text-slate-700 font-medium mb-1">
                  <span>ระดับสีน้ำสารหนู</span>
                  <span className="font-mono tabular-nums">{draft.floorSettings.riverContamination}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={draft.floorSettings.riverContamination}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      floorSettings: {
                        ...draft.floorSettings,
                        riverContamination: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full accent-emerald-600"
                />
              </div>
              <div>
                <label className="flex justify-between text-xs text-slate-700 font-medium mb-1">
                  <span>จำนวนปลาในแม่น้ำ</span>
                  <span className="font-mono tabular-nums">{draft.floorSettings.fishCount} ตัว</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={25}
                  value={draft.floorSettings.fishCount}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      floorSettings: {
                        ...draft.floorSettings,
                        fishCount: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full accent-sky-600"
                />
              </div>
              <label className="flex items-center gap-2.5 cursor-pointer pt-4">
                <input
                  type="checkbox"
                  checked={draft.floorSettings.fishingActive}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      floorSettings: {
                        ...draft.floorSettings,
                        fishingActive: e.target.checked,
                      },
                    })
                  }
                  className="w-4 h-4 accent-amber-600"
                />
                <span className="text-slate-800 font-semibold">เปิดโหมดจับปลา (Fishing Active)</span>
              </label>
            </div>
          </div>

          {/* Audio Settings */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4 items-end">
            <div>
              <label className="block text-xs text-slate-700 font-medium mb-1">เสียง SFX ตอนเข้าฉาก</label>
              <select
                value={draft.audio.sfxOnEnter ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    audio: {
                      ...draft.audio,
                      sfxOnEnter: (e.target.value || undefined) as SfxName | undefined,
                    },
                  })
                }
                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
              >
                {SFX_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-700 font-medium mb-1">เพลงพื้นหลัง (BGM)</label>
              <select
                value={draft.audio.bgmSrc ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    audio: { ...draft.audio, bgmSrc: e.target.value || undefined },
                  })
                }
                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
              >
                <option value="">(ไม่มี BGM)</option>
                {audioAssets.map((a) => (
                  <option key={a.filename} value={a.url}>
                    {a.filename}
                  </option>
                ))}
              </select>
            </div>
            <label className="cursor-pointer bg-white hover:bg-slate-100 text-slate-800 font-semibold px-3 py-2 rounded-lg flex items-center justify-center gap-2 border border-slate-300 transition-colors">
              <Upload className="w-4 h-4" aria-hidden="true" /> อัปโหลด MP3/WAV
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => void handleFileUpload(e, 'bgm')}
              />
            </label>
          </div>

          {/* Kahoot Vote Config */}
          <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <span className="font-display text-xs font-bold uppercase tracking-[0.16em] text-amber-800">
                Kahoot Vote Choices
              </span>
              {!draft.voteConfig ? (
                <button
                  onClick={ensureVoteConfig}
                  className="text-xs font-semibold bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 px-3 py-1 rounded-lg transition-colors"
                >
                  + เพิ่มระบบโหวตให้ฉากนี้
                </button>
              ) : (
                <button
                  onClick={() => setDraft({ ...draft, voteConfig: undefined })}
                  className="text-xs text-red-600 hover:underline font-semibold"
                >
                  ลบระบบโหวตออก
                </button>
              )}
            </div>

            {draft.voteConfig && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div className="md:col-span-3">
                    <label className="block text-xs text-slate-700 font-medium mb-1">คำถามโหวต</label>
                    <input
                      value={draft.voteConfig.question}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          voteConfig: { ...draft.voteConfig!, question: e.target.value },
                        })
                      }
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-700 font-medium mb-1">เวลาโหวต (วินาที)</label>
                    <input
                      type="number"
                      min={5}
                      max={120}
                      value={draft.voteConfig.durationSec}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          voteConfig: {
                            ...draft.voteConfig!,
                            durationSec: Math.max(5, Number(e.target.value) || 15),
                          },
                        })
                      }
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-mono"
                    />
                  </div>
                </div>

                <div className="space-y-2.5">
                  {draft.voteConfig.options.map((opt, idx) => (
                    <div
                      key={opt.id}
                      className="bg-white border border-slate-200 rounded-xl p-3 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          aria-label={`สีตัวเลือก ${idx + 1}`}
                          type="color"
                          value={opt.color}
                          onChange={(e) => updateOption(idx, { color: e.target.value })}
                          className="w-9 h-9 rounded bg-transparent cursor-pointer"
                        />
                        <input
                          value={opt.label}
                          onChange={(e) => updateOption(idx, { label: e.target.value })}
                          placeholder="ชื่อตัวเลือก"
                          className="flex-1 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-900"
                        />
                        <input
                          value={opt.sublabel ?? ''}
                          onChange={(e) => updateOption(idx, { sublabel: e.target.value })}
                          placeholder="คำอธิบายสั้นๆ"
                          className="flex-1 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700"
                        />
                        <button
                          aria-label={`ลบตัวเลือก ${opt.label}`}
                          onClick={() => removeOption(idx)}
                          className="p-2 text-slate-500 hover:text-red-600 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>

                      {/* Option Image Picker & Uploader */}
                      <div className="flex items-start gap-2.5 bg-slate-50 border border-slate-200 rounded-lg p-2">
                        <div className="w-14 h-14 rounded-lg border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
                          {opt.imageUrl ? (
                            <img
                              src={opt.imageUrl}
                              alt={opt.label || `รูปตัวเลือก ${idx + 1}`}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <ImageIcon className="w-5 h-5 text-slate-400" aria-hidden="true" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <select
                              aria-label={`เลือกรูปภาพสำหรับตัวเลือก ${idx + 1}`}
                              value={
                                imageAssets.some((a) => a.url === opt.imageUrl)
                                  ? (opt.imageUrl ?? '')
                                  : ''
                              }
                              onChange={(e) =>
                                updateOption(idx, {
                                  imageUrl: e.target.value || undefined,
                                })
                              }
                              className="flex-1 min-w-[140px] bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800"
                            >
                              <option value="">-- เลือกรูปจากคลัง --</option>
                              {imageAssets.map((a) => (
                                <option key={a.filename} value={a.url}>
                                  {a.filename}
                                </option>
                              ))}
                            </select>
                            <label className="cursor-pointer bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs px-2.5 py-1 rounded-md flex items-center gap-1.5 transition-colors shrink-0">
                              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                              {uploadingOptionIdx === idx ? 'กำลังอัปโหลด...' : 'อัปโหลดรูป'}
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => void handleOptionImageUpload(e, idx)}
                              />
                            </label>
                            {opt.imageUrl && (
                              <button
                                type="button"
                                aria-label={`ลบรูปภาพตัวเลือก ${idx + 1}`}
                                title="ลบรูปภาพ"
                                onClick={() => updateOption(idx, { imageUrl: undefined })}
                                className="p-1 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 border border-slate-200 bg-white transition-colors"
                              >
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                          <input
                            aria-label={`URL รูปภาพตัวเลือก ${idx + 1}`}
                            value={opt.imageUrl ?? ''}
                            onChange={(e) =>
                              updateOption(idx, {
                                imageUrl: e.target.value.trim() ? e.target.value : undefined,
                              })
                            }
                            placeholder="หรือวาง URL รูปภาพ (เช่น /media/... หรือ https://...)"
                            className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-700 font-mono"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-5 gap-2 text-xs">
                        {(['hp', 'water', 'hunger', 'health', 'arsenic'] as const).map((k) => (
                          <div key={k}>
                            <label className="block text-[10px] font-mono uppercase text-slate-600 mb-0.5 font-bold">
                              Δ {k}
                            </label>
                            <input
                              type="number"
                              value={opt.statDelta[k] ?? 0}
                              onChange={(e) =>
                                updateOption(idx, {
                                  statDelta: {
                                    ...opt.statDelta,
                                    [k]: Number(e.target.value) || 0,
                                  },
                                })
                              }
                              className="w-full bg-slate-50 border border-slate-300 rounded px-2 py-1 text-slate-900 font-mono tabular-nums"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  <button
                    onClick={addOption}
                    className="text-xs flex items-center gap-1.5 text-sky-700 hover:text-sky-900 font-bold"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" /> เพิ่มตัวเลือกโหวต
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-slate-700 hover:bg-slate-100 text-sm font-semibold transition-colors"
          >
            ยกเลิก
          </button>
          <button
            onClick={() => onSave(draft)}
            className="px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-display font-bold text-sm transition-colors"
          >
            บันทึก Cue
          </button>
        </div>
      </div>
    </div>
  );
};
