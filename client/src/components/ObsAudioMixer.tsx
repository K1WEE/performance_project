import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import type { AudioTarget } from '@shared/types';

interface ObsAudioMixerProps {
  audioTarget: AudioTarget;
  masterVolume: number;
  hasBgm: boolean;
  lastSfxTimestamp: number;
  onChangeAudio: (target: AudioTarget, masterVolume: number) => void;
}

function volumeToDb(vol: number, muted: boolean): string {
  if (muted || vol <= 0.005) return '-∞ dB';
  const db = 20 * Math.log10(vol);
  return `${db >= 0 ? '0.0' : db.toFixed(1)} dB`;
}

/** Animated OBS-style green→yellow→red vertical VU meter bar */
const VuMeter: React.FC<{ level: number; active: boolean }> = ({ level, active }) => {
  const clamped = active ? Math.max(0, Math.min(100, level)) : 0;
  return (
    <div className="flex gap-0.5 h-full w-3.5 bg-[#12141a] p-[1px] rounded-[2px] border border-[#2b303c] overflow-hidden">
      {[0, 1].map((ch) => {
        const chLevel = Math.max(0, Math.min(100, clamped + (ch === 1 ? -4 : 2)));
        return (
          <div key={ch} className="relative flex-1 bg-[#1a1d26] overflow-hidden">
            {/* Full gradient background masked from top down */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(to top, #22c55e 0%, #22c55e 62%, #eab308 78%, #ef4444 100%)',
              }}
            />
            {/* Mask covering inactive upper portion */}
            <div
              className="absolute top-0 inset-x-0 bg-[#1a1d26] transition-[height] duration-100"
              style={{ height: `${100 - chLevel}%` }}
            />
          </div>
        );
      })}
    </div>
  );
};

export const ObsAudioMixer: React.FC<ObsAudioMixerProps> = ({
  audioTarget,
  masterVolume,
  hasBgm,
  lastSfxTimestamp,
  onChangeAudio,
}) => {
  const [pulse, setPulse] = useState({ master: 0, bgm: 0, sfx: 0 });
  const muted = audioTarget === 'muted';

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      const sfxHot = now - lastSfxTimestamp < 1200;
      const volScale = muted ? 0 : masterVolume;
      const bgmLevel = hasBgm ? (42 + Math.random() * 26) * volScale : 6 * volScale;
      const sfxLevel = sfxHot ? (68 + Math.random() * 26) * volScale : 0;
      const masterLevel = Math.min(96, Math.max(bgmLevel, sfxLevel) + (hasBgm || sfxHot ? Math.random() * 8 : 0));
      setPulse({ master: masterLevel, bgm: bgmLevel, sfx: sfxLevel });
    }, 140);
    return () => window.clearInterval(timer);
  }, [muted, masterVolume, hasBgm, lastSfxTimestamp]);

  const channels = [
    {
      id: 'master',
      label: 'Master',
      badge: audioTarget === 'wall' ? 'WALL' : audioTarget === 'operator' ? 'DESK' : 'MUTE',
      badgeColor:
        audioTarget === 'wall'
          ? 'bg-emerald-900/70 text-emerald-300'
          : audioTarget === 'operator'
          ? 'bg-sky-900/70 text-sky-300'
          : 'bg-red-900/70 text-red-300',
      level: pulse.master,
      vol: masterVolume,
      active: !muted,
      editable: true,
    },
    {
      id: 'bgm',
      label: 'Scene BGM',
      badge: hasBgm ? 'PLAY' : 'IDLE',
      badgeColor: hasBgm ? 'bg-blue-900/70 text-blue-300' : 'bg-[#2c303d] text-[#8d96aa]',
      level: pulse.bgm,
      vol: hasBgm ? masterVolume * 0.65 : 0,
      active: !muted && hasBgm,
      editable: false,
    },
    {
      id: 'sfx',
      label: 'Stage SFX',
      badge: pulse.sfx > 5 ? 'FIRE' : 'RDY',
      badgeColor: pulse.sfx > 5 ? 'bg-amber-900/70 text-amber-300' : 'bg-[#2c303d] text-[#8d96aa]',
      level: pulse.sfx,
      vol: masterVolume,
      active: !muted,
      editable: false,
    },
  ];

  return (
    <div className="h-full flex flex-col justify-between gap-2 p-2">
      {/* Output routing bar */}
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[10px] font-mono text-[#98a0b3] uppercase">Output</span>
        <select
          aria-label="Audio output target"
          value={audioTarget}
          onChange={(e) => onChangeAudio(e.target.value as AudioTarget, masterVolume)}
          className="obs-input rounded px-1.5 py-0.5 text-[11px] font-semibold flex-1 min-w-0 cursor-pointer"
        >
          <option value="wall">Wall Projector</option>
          <option value="operator">Operator Desk</option>
          <option value="muted">Muted</option>
        </select>
      </div>

      {/* 3 Vertical OBS Mixer Channels */}
      <div className="flex-1 min-h-0 grid grid-cols-3 gap-1.5">
        {channels.map((ch) => (
          <div
            key={ch.id}
            className="bg-[#1c1f27] border border-[#2c303d] rounded px-1.5 py-1.5 flex flex-col items-center min-h-0"
          >
            <span
              className={`w-full text-center text-[9px] font-mono font-bold uppercase rounded py-0.5 truncate ${ch.badgeColor}`}
            >
              {ch.badge}
            </span>
            <span className="text-[10px] font-semibold text-[#dce1ec] truncate w-full text-center mt-1">
              {ch.label}
            </span>
            <span className="text-[9px] font-mono text-[#98a0b3] tabular-nums mb-1">
              {volumeToDb(ch.vol, !ch.active)}
            </span>

            <div className="flex-1 min-h-[56px] flex items-center justify-center gap-1.5 w-full">
              <VuMeter level={ch.level} active={ch.active} />
              {ch.editable ? (
                <input
                  aria-label="Master Volume"
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={muted ? 0 : masterVolume}
                  onChange={(e) =>
                    onChangeAudio(muted ? 'wall' : audioTarget, Number(e.target.value))
                  }
                  className="obs-vslider"
                />
              ) : (
                <div className="h-full w-1.5 bg-[#12141a] rounded-full overflow-hidden flex flex-col justify-end border border-[#2b303c]">
                  <div
                    className="w-full bg-[#3c6df0]/75 rounded-full transition-all duration-150"
                    style={{ height: `${Math.round(ch.vol * 100)}%` }}
                  />
                </div>
              )}
            </div>

            {ch.editable ? (
              <button
                onClick={() => onChangeAudio(muted ? 'wall' : 'muted', masterVolume)}
                title={muted ? 'Unmute Audio' : 'Mute Audio'}
                className={`mt-1.5 p-1 rounded border transition-colors ${
                  muted
                    ? 'bg-red-900/50 border-red-600/60 text-red-300'
                    : 'bg-[#2a2e3a] border-[#3d4252] text-[#dce1ec] hover:bg-[#363b4b]'
                }`}
              >
                {muted ? (
                  <VolumeX className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-3 h-3" aria-hidden="true" />
                )}
              </button>
            ) : (
              <span className="mt-1.5 text-[9px] font-mono text-[#7c8497] tabular-nums">
                {Math.round(ch.vol * 100)}%
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
