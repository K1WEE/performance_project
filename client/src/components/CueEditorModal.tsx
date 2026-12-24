import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Upload, X } from 'lucide-react';
import type {
  CueBoxStyles,
  CueMode,
  MediaAsset,
  SceneCue,
  SfxName,
  VoteOption,
  WallBuiltinPreset,
} from '@shared/types';
import { createDefaultFollowConfig } from '@shared/follow';
import { normalizeCampfireConfig } from '@shared/campfire';
import { FollowEditorSection } from './FollowEditorSection';
import { CampfireEditorSection } from './CampfireEditorSection';
import { AdBreakEditorSection } from './AdBreakEditorSection';
import { normalizeAdBreakConfig } from '@shared/adBreak';
import { WhackMoleEditorSection } from './WhackMoleEditorSection';
import { normalizeWhackMoleConfig } from '@shared/whackMole';
import { BoxStyleEditorSection, ImagePicker } from './BoxStyleEditorSection';

interface CueEditorModalProps {
  cue: SceneCue;
  mediaAssets: MediaAsset[];
  onClose: () => void;
  onSave: (updated: SceneCue) => void;
  onUploadMedia: (file: File) => Promise<MediaAsset | null>;
  /** Saves this cue and copies its box styles to every cue */
  onApplyBoxStylesToAll?: (updated: SceneCue, styles: CueBoxStyles | undefined) => void;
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
  { value: 'whoosh', label: 'Whoosh (เก็บฟืน)' },
  { value: 'ignite', label: 'Fire Ignite (ไฟติด)' },
  { value: 'sizzle', label: 'Sizzle (ปลาลงไฟ)' },
  { value: 'ding', label: 'Ding (สุกแล้ว)' },
  { value: 'bite', label: 'Bite (กัดกิน)' },
  { value: 'pop', label: 'Pop (รับของได้)' },
  { value: 'thud', label: 'Thud (ของตกพื้น)' },
  { value: 'bonk', label: 'Bonk (ทุบตุ่น)' },
];

export const CueEditorModal: React.FC<CueEditorModalProps> = ({
  cue,
  mediaAssets,
  onClose,
  onSave,
  onUploadMedia,
  onApplyBoxStylesToAll,
}) => {
  const [draft, setDraft] = useState<SceneCue>(() => {
    const initial = structuredClone(cue);
    if (initial.mode === 'follow' && !initial.followConfig) {
      initial.followConfig = createDefaultFollowConfig();
    }
    if (initial.mode === 'campfire') {
      initial.campfireConfig = normalizeCampfireConfig(initial.campfireConfig);
    }
    if (initial.mode === 'adbreak') {
      initial.adBreakConfig = normalizeAdBreakConfig(initial.adBreakConfig);
    }
    if (initial.mode === 'whackmole') {
      initial.whackMoleConfig = normalizeWhackMoleConfig(initial.whackMoleConfig);
    }
    return initial;
  });
  const [uploading, setUploading] = useState(false);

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
      className="obs-theme fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-[#232630] border border-[#383d4c] rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl text-[#e6e9f0]">
        {/* Header */}
        <div className="obs-dock-header px-5 py-3.5 rounded-t-xl flex items-center justify-between">
          <div>
            <h2 id="cue-editor-title" className="font-display text-base font-bold text-white">
              Scene Properties / แก้ไขฉาก
            </h2>
            <p className="font-mono text-[11px] text-[#8a92a6]">ID: {draft.id}</p>
          </div>
          <button
            aria-label="Close cue editor"
            onClick={onClose}
            className="p-1.5 rounded text-[#98a0b3] hover:bg-[#353a4a] hover:text-white transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs bg-[#1b1d24]">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-[#b8c0d4] mb-1">ชื่อ Scene / Cue</label>
              <input
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#b8c0d4] mb-1">Day</label>
              <select
                value={draft.day}
                onChange={(e) => setDraft({ ...draft, day: Number(e.target.value) as 0 | 1 | 2 | 3 })}
                className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
              >
                <option value={0}>Day 0 (Lobby)</option>
                <option value={1}>Day 1</option>
                <option value={2}>Day 2</option>
                <option value={3}>Day 3</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#b8c0d4] mb-1">เวลาแสดงบนจอ</label>
              <input
                value={draft.timeLabel}
                onChange={(e) => setDraft({ ...draft, timeLabel: e.target.value })}
                className="obs-input w-full rounded px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#b8c0d4] mb-1">โหมดฉาก (Cue Mode)</label>
              <select
                value={draft.mode}
                onChange={(e) => {
                  const nextMode = e.target.value as CueMode;
                  setDraft({
                    ...draft,
                    mode: nextMode,
                    followConfig:
                      nextMode === 'follow' && !draft.followConfig
                        ? createDefaultFollowConfig()
                        : draft.followConfig,
                    campfireConfig:
                      nextMode === 'campfire' ? normalizeCampfireConfig(draft.campfireConfig) : draft.campfireConfig,
                    adBreakConfig:
                      nextMode === 'adbreak' ? normalizeAdBreakConfig(draft.adBreakConfig) : draft.adBreakConfig,
                    whackMoleConfig:
                      nextMode === 'whackmole' ? normalizeWhackMoleConfig(draft.whackMoleConfig) : draft.whackMoleConfig,
                  });
                  if (nextMode === 'vote') ensureVoteConfig();
                }}
                className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
              >
                <option value="lobby">Lobby (หน้าปก + QR ใหญ่)</option>
                <option value="story">Story (เล่าเรื่อง + HUD)</option>
                <option value="vote">Vote (เปิดโหวตสไตล์ Kahoot)</option>
                <option value="fishing">Fishing (มินิเกมจับปลาบนพื้น)</option>
                <option value="follow">Follow (กล้องจับตัวคน + ภาพตามตัว)</option>
                <option value="campfire">Campfire (ก่อไฟปิ้งปลา — กวาดแขนเก็บฟืน ปิ้งปลา แล้วกิน)</option>
                <option value="adbreak">Ad Break (โฆษณาคั่น — คนดูกดให้ของหล่น นักแสดงรับ)</option>
                <option value="whackmole">Whack-a-Mole (ตีตุ่น — เหยียบตุ่นบนพื้น คนดูเล่นบนมือถือ)</option>
                <option value="ending">Ending (บทสรุปจบโชว์)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#b8c0d4] mb-1">ระดับการแจ้งเตือน</label>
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
                className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
              >
                <option value="none">ปกติ (None)</option>
                <option value="warning">เตือนภัย (Warning - เหลือง)</option>
                <option value="danger">วิกฤต (Danger - แดงกระพริบ)</option>
              </select>
            </div>
          </div>

          {draft.mode === 'follow' && draft.followConfig && (
            <FollowEditorSection
              config={draft.followConfig}
              onChange={(followConfig) => setDraft((prev) => ({ ...prev, followConfig }))}
              imageAssets={mediaAssets.filter((a) => a.kind === 'image')}
              onUploadMedia={onUploadMedia}
              previewBackgroundSrc={
                draft.followConfig.display === 'wall' && draft.wallMedia.type === 'image'
                  ? draft.wallMedia.src || undefined
                  : undefined
              }
            />
          )}

          {draft.mode === 'campfire' && draft.campfireConfig && (
            <CampfireEditorSection
              config={draft.campfireConfig}
              onChange={(campfireConfig) => setDraft((prev) => ({ ...prev, campfireConfig }))}
              imageAssets={imageAssets}
              onUploadMedia={onUploadMedia}
              previewBackgroundSrc={
                draft.campfireConfig.display === 'wall' && draft.wallMedia.type === 'image'
                  ? draft.wallMedia.src || undefined
                  : undefined
              }
            />
          )}

          {draft.mode === 'adbreak' && draft.adBreakConfig && (
            <AdBreakEditorSection
              config={draft.adBreakConfig}
              onChange={(adBreakConfig) => setDraft((prev) => ({ ...prev, adBreakConfig }))}
              imageAssets={imageAssets}
              onUploadMedia={onUploadMedia}
            />
          )}

          {draft.mode === 'whackmole' && draft.whackMoleConfig && (
            <WhackMoleEditorSection
              config={draft.whackMoleConfig}
              onChange={(whackMoleConfig) => setDraft((prev) => ({ ...prev, whackMoleConfig }))}
              imageAssets={imageAssets}
              onUploadMedia={onUploadMedia}
            />
          )}

          {/* Wall Media & Text */}
          <div className="space-y-3 bg-[#232630] border border-[#323746] rounded-lg p-3.5">
            <div className="font-display text-[11px] font-bold uppercase tracking-[0.14em] text-[#7da2ff]">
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
              className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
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
              className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">ประเภทพื้นหลัง</label>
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
                  className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
                >
                  <option value="builtin">Built-in Canvas Scene</option>
                  <option value="image">Image (PNG/JPG)</option>
                  <option value="video">Video (MP4/WebM)</option>
                </select>
              </div>

              {draft.wallMedia.type === 'builtin' ? (
                <div className="md:col-span-2">
                  <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">Preset บรรยากาศ</label>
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
                    className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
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
                    <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">เลือกไฟล์ที่อัปโหลดไว้</label>
                    <select
                      value={draft.wallMedia.src}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          wallMedia: { ...draft.wallMedia, src: e.target.value },
                        })
                      }
                      className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
                    >
                      <option value="">-- เลือกไฟล์ --</option>
                      {visualAssets.map((a) => (
                        <option key={a.filename} value={a.url}>
                          {a.filename}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="obs-btn-primary cursor-pointer font-bold px-3 py-1.5 rounded flex items-center justify-center gap-1.5">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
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

          <BoxStyleEditorSection
            styles={draft.boxStyles}
            onChange={(boxStyles) => setDraft((prev) => ({ ...prev, boxStyles }))}
            imageAssets={imageAssets}
            onUploadMedia={onUploadMedia}
            onApplyToAllCues={
              onApplyBoxStylesToAll ? (styles) => onApplyBoxStylesToAll(draft, styles) : undefined
            }
          />

          {/* Floor River Settings */}
          <div className="space-y-3 bg-[#232630] border border-[#323746] rounded-lg p-3.5">
            <div className="font-display text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-400">
              Floor River & Fishing Settings
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="flex justify-between text-[11px] text-[#b8c0d4] font-medium mb-1">
                  <span>ระดับสีน้ำสารหนู</span>
                  <span className="font-mono tabular-nums text-white">{draft.floorSettings.riverContamination}%</span>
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
                  className="w-full accent-emerald-500"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] text-[#b8c0d4] font-medium mb-1">
                  <span>จำนวนปลาในแม่น้ำ</span>
                  <span className="font-mono tabular-nums text-white">{draft.floorSettings.fishCount} ตัว</span>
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
                  className="w-full accent-[#4e7cf5]"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer pt-3">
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
                  className="w-4 h-4 accent-amber-500"
                />
                <span className="text-[#dce1ec] font-semibold">เปิดโหมดจับปลา (Fishing Active)</span>
              </label>
            </div>
          </div>

          {/* Audio Settings */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-[#232630] border border-[#323746] rounded-lg p-3.5 items-end">
            <div>
              <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">เสียง SFX ตอนเข้าฉาก</label>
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
                className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
              >
                {SFX_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">เพลงพื้นหลัง (BGM)</label>
              <select
                value={draft.audio.bgmSrc ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    audio: { ...draft.audio, bgmSrc: e.target.value || undefined },
                  })
                }
                className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
              >
                <option value="">(ไม่มี BGM)</option>
                {audioAssets.map((a) => (
                  <option key={a.filename} value={a.url}>
                    {a.filename}
                  </option>
                ))}
              </select>
            </div>
            <label className="obs-btn cursor-pointer font-semibold px-3 py-1.5 rounded flex items-center justify-center gap-1.5">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" /> อัปโหลด MP3/WAV
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => void handleFileUpload(e, 'bgm')}
              />
            </label>
          </div>

          {/* Kahoot Vote Config */}
          <div className="space-y-3 bg-[#232630] border border-[#323746] rounded-lg p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-display text-[11px] font-bold uppercase tracking-[0.14em] text-amber-400">
                Kahoot Vote Choices
              </span>
              {!draft.voteConfig ? (
                <button
                  onClick={ensureVoteConfig}
                  className="text-xs font-semibold bg-amber-950/70 hover:bg-amber-900/70 border border-amber-600/60 text-amber-200 px-2.5 py-1 rounded transition-colors"
                >
                  + เพิ่มระบบโหวตให้ฉากนี้
                </button>
              ) : (
                <button
                  onClick={() => setDraft({ ...draft, voteConfig: undefined })}
                  className="text-xs text-red-400 hover:underline font-semibold"
                >
                  ลบระบบโหวตออก
                </button>
              )}
            </div>

            {draft.voteConfig && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div className="md:col-span-3">
                    <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">คำถามโหวต</label>
                    <input
                      value={draft.voteConfig.question}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          voteConfig: { ...draft.voteConfig!, question: e.target.value },
                        })
                      }
                      className="obs-input w-full rounded px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#b8c0d4] font-medium mb-1">เวลาโหวต (วินาที)</label>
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
                      className="obs-input w-full rounded px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  {draft.voteConfig.options.map((opt, idx) => (
                    <div
                      key={opt.id}
                      className="bg-[#1b1d24] border border-[#323746] rounded-lg p-2.5 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          aria-label={`สีตัวเลือก ${idx + 1}`}
                          type="color"
                          value={opt.color}
                          onChange={(e) => updateOption(idx, { color: e.target.value })}
                          className="w-8 h-8 rounded bg-transparent cursor-pointer"
                        />
                        <input
                          value={opt.label}
                          onChange={(e) => updateOption(idx, { label: e.target.value })}
                          placeholder="ชื่อตัวเลือก"
                          className="obs-input flex-1 rounded px-2 py-1 text-xs"
                        />
                        <input
                          value={opt.sublabel ?? ''}
                          onChange={(e) => updateOption(idx, { sublabel: e.target.value })}
                          placeholder="คำอธิบายสั้นๆ"
                          className="obs-input flex-1 rounded px-2 py-1 text-xs"
                        />
                        <button
                          aria-label={`ลบตัวเลือก ${opt.label}`}
                          onClick={() => removeOption(idx)}
                          className="p-1.5 text-[#8a92a6] hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <ImagePicker
                            label="รูปในช่องตัวเลือก (จอ Wall + มือถือ)"
                            value={opt.imageSrc || opt.imageUrl}
                            onChange={(val) => updateOption(idx, { imageSrc: val, imageUrl: val })}
                            imageAssets={imageAssets}
                            onUploadMedia={onUploadMedia}
                          />
                          <ImagePicker
                            label="รูปกรอบตัวเลือก"
                            value={opt.frameSrc}
                            onChange={(frameSrc) => updateOption(idx, { frameSrc })}
                            imageAssets={imageAssets}
                            onUploadMedia={onUploadMedia}
                          />
                        </div>
                        <input
                          aria-label={`URL รูปภาพตัวเลือก ${idx + 1}`}
                          value={opt.imageSrc || opt.imageUrl || ''}
                          onChange={(e) => {
                            const val = e.target.value.trim() ? e.target.value : undefined;
                            updateOption(idx, { imageSrc: val, imageUrl: val });
                          }}
                          placeholder="หรือวาง URL รูปภาพ (เช่น /media/... หรือ https://...)"
                          className="w-full bg-slate-50 border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-700 font-mono"
                        />
                      </div>
                      <div className="grid grid-cols-4 gap-2 text-xs">
                        {(['hp', 'water', 'hunger', 'arsenic'] as const).map((k) => (
                          <div key={k}>
                            <label className="block text-[10px] font-mono uppercase text-[#98a0b3] mb-0.5 font-bold">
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
                              className="obs-input w-full rounded px-2 py-1 font-mono tabular-nums"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  <button
                    onClick={addOption}
                    className="text-xs flex items-center gap-1.5 text-[#7da2ff] hover:text-white font-bold"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" /> เพิ่มตัวเลือกโหวต
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#232630] border-t border-[#12141a] rounded-b-xl flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="obs-btn px-4 py-1.5 rounded text-xs font-semibold"
          >
            ยกเลิก
          </button>
          <button
            onClick={() => onSave(draft)}
            className="obs-btn-primary px-5 py-1.5 rounded font-display font-bold text-xs"
          >
            บันทึก Scene
          </button>
        </div>
      </div>
    </div>
  );
};
