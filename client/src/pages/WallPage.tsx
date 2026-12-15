import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Circle,
  Diamond,
  Droplets,
  Fish,
  Heart,
  MapPin,
  Maximize,
  Radio,
  ShieldPlus,
  Skull,
  Square as SquareIcon,
  Triangle,
  Trophy,
  Users,
  Utensils,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { GameStats, StatKey, VoteOption } from '@shared/types';
import { useShowSocket } from '../lib/socket';
import { stageAudio } from '../lib/audioEngine';
import { WarpContainer } from '../components/WarpContainer';
import { WallCanvasBg } from '../components/WallCanvasBg';
import { FollowObjectsLayer } from '../components/FollowObjectsLayer';
import { HudBox, StatBar } from '../components/HudBox';
import { getBoxStyle, getStatBarStyle } from '@shared/boxStyles';

const STAT_META: Array<{
  key: StatKey;
  label: string;
  barClass: string;
  icon: React.ReactNode;
}> = [
  {
    key: 'hp',
    label: 'HP',
    barClass: 'from-rose-600 to-rose-400',
    icon: <Heart className="w-5 h-5 text-rose-600" strokeWidth={2.2} aria-hidden="true" />,
  },
  {
    key: 'water',
    label: 'WATER',
    barClass: 'from-sky-600 to-cyan-400',
    icon: <Droplets className="w-5 h-5 text-sky-600" strokeWidth={2.2} aria-hidden="true" />,
  },
  {
    key: 'hunger',
    label: 'HUNGER',
    barClass: 'from-amber-600 to-amber-400',
    icon: <Utensils className="w-5 h-5 text-amber-600" strokeWidth={2.2} aria-hidden="true" />,
  },
  {
    key: 'health',
    label: 'HEALTH',
    barClass: 'from-emerald-600 to-teal-400',
    icon: <ShieldPlus className="w-5 h-5 text-emerald-600" strokeWidth={2.2} aria-hidden="true" />,
  },
];

const CHOICE_SHAPES = [Triangle, Diamond, Circle, SquareIcon];
const CHOICE_LETTERS = ['A', 'B', 'C', 'D'];

export const WallPage: React.FC = () => {
  const { connected, state, lastSfx, lastWallFishEffect } = useShowSocket('wall');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [fishToast, setFishToast] = useState<{ count: number; id: number } | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastSfxTsRef = useRef<number>(0);

  useEffect(() => {
    const onMove = () => {
      setShowControls(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = window.setTimeout(() => setShowControls(false), 3000);
    };
    window.addEventListener('mousemove', onMove);
    onMove();
    return () => {
      window.removeEventListener('mousemove', onMove);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const url = state?.network.activeVoteUrl;
    if (!url) return;
    void QRCode.toDataURL(url, {
      width: 400,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    }).then(setQrDataUrl);
  }, [state?.network.activeVoteUrl]);

  useEffect(() => {
    if (!state) return;
    const isAudioOwner = state.audioTarget === 'wall';
    stageAudio.setVolume(state.masterVolume, !isAudioOwner);
    if (isAudioOwner) {
      stageAudio.setBgm(state.currentCue.audio.bgmSrc);
    } else {
      stageAudio.setBgm('');
    }
  }, [state?.audioTarget, state?.masterVolume, state?.currentCue.audio.bgmSrc]);

  useEffect(() => {
    if (!state || !lastSfx || lastSfx.timestamp === lastSfxTsRef.current) return;
    lastSfxTsRef.current = lastSfx.timestamp;
    if (state.audioTarget === 'wall') {
      stageAudio.playSfx(lastSfx.sfx);
    }
  }, [lastSfx, state?.audioTarget]);

  useEffect(() => {
    if (!lastWallFishEffect) return;
    setFishToast({ count: lastWallFishEffect.count, id: lastWallFishEffect.timestamp });
    const t = window.setTimeout(() => setFishToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [lastWallFishEffect]);

  const handleUnlockAudio = () => {
    stageAudio.unlock();
    setAudioUnlocked(true);
  };

  const toggleFullscreen = () => {
    handleUnlockAudio();
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => {});
    } else {
      void document.exitFullscreen().catch(() => {});
    }
  };

  if (!state) {
    return (
      <div className="w-screen h-screen bg-[#f1f5f9] flex flex-col items-center justify-center text-slate-700 gap-3">
        <Radio className="w-8 h-8 text-sky-600 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
        <span className="font-display tracking-widest uppercase text-sm font-bold">
          Connecting to Stage Server (Wall Projector)...
        </span>
      </div>
    );
  }

  const { currentCue, stats, vote, calibration, blackout, showQrBadge, lastStatEvent } = state;
  const isLobby = currentCue.mode === 'lobby';
  const isEnding = currentCue.mode === 'ending';
  const showVoteOverlay = Boolean(vote && (vote.status === 'active' || vote.status === 'locked'));
  const showHud = !isLobby && !isEnding;
  const hasUploadedBg =
    (currentCue.wallMedia.type === 'image' || currentCue.wallMedia.type === 'video') &&
    Boolean(currentCue.wallMedia.src);
  const followConfig =
    currentCue.mode === 'follow' && currentCue.followConfig?.display === 'wall' ? currentCue.followConfig : null;

  const telemetryBox = getBoxStyle(currentCue, 'telemetry');
  const clockBox = getBoxStyle(currentCue, 'clock');
  const qrBox = getBoxStyle(currentCue, 'qrBadge');
  const voteBox = getBoxStyle(currentCue, 'vote');
  const bannerBox = getBoxStyle(currentCue, 'banner');
  const arsenicBar = getStatBarStyle(currentCue, 'arsenic');
  const visibleStats = STAT_META.filter(({ key }) => !getStatBarStyle(currentCue, key).hidden);

  const ringCircumference = 2 * Math.PI * 34;
  const voteProgress =
    vote && vote.durationSec > 0 ? Math.max(0, Math.min(1, vote.remainingSec / vote.durationSec)) : 0;
  const ringDashOffset = ringCircumference * (1 - voteProgress);

  return (
    <div onClick={handleUnlockAudio} onDoubleClick={toggleFullscreen}>
      <WarpContainer warp={calibration.wallWarp} label="WALL PROJECTOR" blackout={blackout}>
        {/* LAYER 1: Background — uploaded media is shown exactly as uploaded (no tint), on black */}
        <div className={`absolute inset-0 ${hasUploadedBg ? 'bg-black' : 'bg-[#e0f2fe]'}`}>
          {currentCue.wallMedia.type === 'video' && currentCue.wallMedia.src ? (
            <video
              key={currentCue.wallMedia.src}
              src={currentCue.wallMedia.src}
              autoPlay
              loop
              muted
              playsInline
              className="w-full h-full object-cover"
            />
          ) : currentCue.wallMedia.type === 'image' && currentCue.wallMedia.src ? (
            <img
              src={currentCue.wallMedia.src}
              alt={currentCue.title}
              className="w-full h-full object-cover"
            />
          ) : (
            <>
              <WallCanvasBg
                preset={currentCue.wallMedia.builtinPreset ?? 'day1'}
                arsenicLevel={stats.arsenic}
              />
              {/* Daylight wash only for the built-in canvas scenes */}
              <div className="absolute inset-0 bg-gradient-to-t from-white/25 via-transparent to-white/30 pointer-events-none" />
            </>
          )}
        </div>

        {/* FOLLOW MODE: objects that track performers (above HUD, below vote overlay) */}
        {followConfig && (
          <FollowObjectsLayer
            cueId={currentCue.id}
            config={followConfig}
            visibility={state.followVisibility}
            className="z-[15]"
          />
        )}

        {/* LAYER 2: LOBBY MODE — Bright Daylight Welcome */}
        {isLobby && (
          <div className="relative z-10 w-full h-full flex flex-col items-center justify-center px-12 text-center">
            <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white/85 border border-sky-300 text-sky-900 text-sm font-display font-bold tracking-[0.2em] uppercase mb-5 shadow-sm backdrop-blur-md">
              <MapPin className="w-4 h-4 text-sky-600" aria-hidden="true" />
              แม่น้ำโขง จ.เชียงราย • INTERACTIVE STAGE SURVIVAL
            </div>

            <h1 className="font-display text-7xl md:text-[6rem] leading-none font-bold tracking-tight text-slate-900 drop-shadow-[0_4px_20px_rgba(255,255,255,0.85)]">
              {state.script.title}
            </h1>

            <div className="mt-4 flex items-center gap-4 text-sky-900 font-display font-bold tracking-[0.35em] text-lg uppercase">
              <span className="h-0.5 w-14 bg-sky-600/60" />
              <span>3 DAYS CHALLENGE</span>
              <span className="h-0.5 w-14 bg-sky-600/60" />
            </div>

            <p className="text-xl md:text-2xl text-slate-800 mt-4 max-w-3xl font-medium leading-relaxed bg-white/60 backdrop-blur-sm px-6 py-2 rounded-2xl">
              {currentCue.overlayText.subtitle}
            </p>

            {/* Daylight Frosted Glass QR Station */}
            <div className="mt-8 hud-panel rounded-3xl p-7 flex flex-col md:flex-row items-center gap-8 max-w-3xl">
              {qrDataUrl && (
                <div className="relative bg-white p-3.5 rounded-2xl border border-slate-200 shadow-lg overflow-hidden shrink-0">
                  <img src={qrDataUrl} alt="สแกน QR Code เพื่อเข้าร่วมโหวต" className="w-52 h-52 block" />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-2 top-3 h-1 bg-gradient-to-r from-transparent via-sky-500 to-transparent shadow-[0_0_10px_#0ea5e9] animate-qr-scan"
                  />
                </div>
              )}

              <div className="text-left space-y-3.5">
                <div className="inline-flex items-center gap-2 text-xs font-display font-bold uppercase tracking-[0.2em] text-sky-800 bg-sky-100 border border-sky-300 px-3 py-1 rounded-full">
                  <Radio className="w-3.5 h-3.5 text-sky-600 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
                  AUDIENCE LIVE SYNC
                </div>
                <div className="text-3xl md:text-4xl font-bold text-slate-900 flex items-baseline gap-3">
                  <span>ผู้ชมเข้าร่วมแล้ว</span>
                  <span className="font-mono font-extrabold text-sky-700 tabular-nums text-5xl">
                    {state.clients.voters}
                  </span>
                  <span className="text-xl text-slate-700">คน</span>
                </div>
                <div className="font-mono text-sm text-sky-900 bg-sky-50 px-4 py-2.5 rounded-xl border border-sky-200 break-all font-semibold">
                  {state.network.activeVoteUrl}
                </div>
                <p className="text-sm text-slate-700 leading-relaxed">
                  เปิดหน้าเว็บค้างไว้บนมือถือ — เมื่อถึงจังหวะตัดสินใจบนเวที ปุ่มโหวตจะปรากฏขึ้นพร้อมกันทันที
                </p>
              </div>
            </div>
          </div>
        )}

        {/* LAYER 3: ENDING MODE — Serene Bright Awareness Finale */}
        {isEnding && (
          <div className="relative z-10 w-full h-full flex flex-col items-center justify-center px-16 text-center">
            <div className="hud-panel hud-panel-danger rounded-3xl px-12 py-12 max-w-5xl space-y-6">
              <div className="inline-flex items-center gap-2.5 px-5 py-2 rounded-full bg-red-100 border border-red-300 text-red-800 text-sm font-display font-bold tracking-[0.22em] uppercase">
                <Skull className="w-4 h-4 text-red-600" aria-hidden="true" />
                บทสรุปของเกม • ARSENIC IN MEKONG RIVER
              </div>

              <h1 className="font-display text-4xl md:text-6xl font-bold text-slate-900 leading-[1.2]">
                {currentCue.overlayText.headline}
              </h1>

              <div className="mx-auto h-0.5 w-44 bg-gradient-to-r from-transparent via-amber-500 to-transparent" />

              <p className="text-xl md:text-2xl text-slate-700 max-w-3xl mx-auto font-medium leading-relaxed">
                {currentCue.overlayText.subtitle}
              </p>

              <div className="pt-2">
                <span className="inline-block bg-amber-100 border border-amber-400 text-amber-900 font-display text-3xl md:text-4xl font-bold tracking-wide px-8 py-3.5 rounded-2xl">
                  “ดูแลแม่น้ำ คือดูแลชีวิตเรา”
                </span>
              </div>
            </div>
          </div>
        )}

        {/* LAYER 4: ACTIVE GAMEPLAY HUD */}
        {showHud && (
          <div className="relative z-10 w-full h-full flex flex-col justify-between p-8 md:p-10">
            {/* Top Telemetry Row */}
            <div className="flex items-start justify-between gap-6">
              {/* LEFT: Survivor Telemetry HUD (empty slot keeps the right column in place when hidden) */}
              {telemetryBox.hidden ? (
                <div aria-hidden="true" />
              ) : (
              <HudBox
                boxStyle={telemetryBox}
                className={`w-80 rounded-2xl ${telemetryBox.frameSrc ? 'px-7 py-6' : 'p-5'}`}
                panelClassName={stats.hp <= 25 || stats.health <= 25 ? 'hud-panel-danger' : ''}
              >
                <div className="flex items-center justify-between mb-4 pb-2.5 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                    <span className="font-display text-xs font-bold uppercase tracking-[0.2em] text-sky-900">
                      SURVIVOR TELEMETRY
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2.5 py-0.5 rounded-full tabular-nums">
                    <Fish className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                    {state.fishCaughtTotal}
                  </div>
                </div>

                <div className="space-y-4">
                  {visibleStats.map(({ key, label, barClass, icon }) => {
                    const val = stats[key as keyof GameStats];
                    const barStyle = getStatBarStyle(currentCue, key);
                    const danger = val <= 25;
                    const recentDelta =
                      lastStatEvent && Date.now() - lastStatEvent.timestamp < 3200
                        ? lastStatEvent.delta[key]
                        : undefined;

                    return (
                      <div key={key} className="relative">
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-2.5">
                            {barStyle.iconSrc ? (
                              <img src={barStyle.iconSrc} alt="" aria-hidden="true" className="w-6 h-6 object-contain" />
                            ) : (
                              icon
                            )}
                            <span
                              className={`font-display font-bold text-sm tracking-[0.14em] ${
                                danger ? 'text-red-700' : 'text-slate-900'
                              }`}
                            >
                              {label}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {recentDelta !== undefined && recentDelta !== 0 && (
                              <span
                                key={`${lastStatEvent?.id}-${key}`}
                                className={`font-mono text-sm font-extrabold animate-float-up ${
                                  recentDelta > 0 ? 'text-emerald-700' : 'text-red-600'
                                }`}
                              >
                                {recentDelta > 0 ? `+${recentDelta}` : recentDelta}
                              </span>
                            )}
                            <span
                              className={`font-mono font-extrabold text-base tabular-nums ${
                                danger ? 'text-red-700' : 'text-slate-900'
                              }`}
                            >
                              {val}%
                            </span>
                          </div>
                        </div>
                        <StatBar
                          value={val}
                          barStyle={barStyle}
                          defaultFillClass={barClass}
                          heightClass={barStyle.fillSrc || barStyle.trackSrc ? 'h-5' : 'h-3.5'}
                          danger={danger}
                          ticks
                        />
                      </div>
                    );
                  })}
                </div>
              </HudBox>
              )}

              {/* RIGHT: Day / Clock + Arsenic Gauge + Mini QR */}
              <div className="flex flex-col items-end gap-4">
                {!clockBox.hidden && (
                <HudBox
                  boxStyle={clockBox}
                  className={`rounded-2xl text-right min-w-[265px] ${clockBox.frameSrc ? 'px-8 py-6' : 'px-6 py-4'}`}
                  panelClassName={
                    stats.arsenic >= 70 ? 'hud-panel-danger' : stats.arsenic >= 40 ? 'hud-panel-amber' : ''
                  }
                >
                  <div className="font-display text-sky-700 font-bold tracking-[0.22em] text-lg">
                    DAY {currentCue.day}
                  </div>
                  <div className="font-mono text-4xl font-extrabold text-slate-900 tracking-wider mt-0.5 tabular-nums">
                    {currentCue.timeLabel}
                  </div>

                  {/* Arsenic Risk Gauge */}
                  {!arsenicBar.hidden && (
                  <div className="mt-3.5 pt-3 border-t border-slate-200">
                    <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                      <span className="flex items-center gap-1.5 text-amber-800">
                        {arsenicBar.iconSrc ? (
                          <img src={arsenicBar.iconSrc} alt="" aria-hidden="true" className="w-5 h-5 object-contain" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                        )}
                        สารหนู (ARSENIC)
                      </span>
                      <span
                        className={`font-mono font-extrabold tabular-nums ${
                          stats.arsenic >= 70
                            ? 'text-red-700'
                            : stats.arsenic >= 40
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {stats.arsenic}%
                      </span>
                    </div>
                    <StatBar
                      value={stats.arsenic}
                      barStyle={arsenicBar}
                      defaultFillClass={
                        stats.arsenic >= 70
                          ? 'from-amber-500 to-red-600'
                          : stats.arsenic >= 40
                          ? 'from-yellow-400 to-amber-600'
                          : 'from-emerald-500 to-sky-500'
                      }
                      heightClass={arsenicBar.fillSrc || arsenicBar.trackSrc ? 'h-4' : 'h-2.5'}
                    />
                  </div>
                  )}
                </HudBox>
                )}

                {showQrBadge && qrDataUrl && !qrBox.hidden && (
                  <HudBox
                    boxStyle={qrBox}
                    className={`rounded-2xl flex items-center gap-3 ${qrBox.frameSrc ? 'px-5 py-4' : 'p-2.5'}`}
                  >
                    <img
                      src={qrDataUrl}
                      alt="Scan to Vote QR"
                      className="w-20 h-20 rounded-xl bg-white p-1 border border-slate-200"
                    />
                    <div className="pr-2.5 text-left">
                      <div className="font-display text-xs font-bold text-sky-800 uppercase tracking-[0.16em]">
                        SCAN TO VOTE
                      </div>
                      <div className="flex items-center gap-1.5 text-sm font-mono font-bold text-slate-900 mt-1 tabular-nums">
                        <Users className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        {state.clients.voters} online
                      </div>
                    </div>
                  </HudBox>
                )}
              </div>
            </div>

            {/* CENTER OVERLAY: Kahoot-Style Real-Time Choice Columns */}
            {showVoteOverlay && vote && !voteBox.hidden && (
              <HudBox
                boxStyle={voteBox}
                className={`pointer-events-auto absolute left-1/2 top-[56%] -translate-x-1/2 -translate-y-1/2 z-20 w-[calc(100%-4rem)] rounded-3xl ${
                  voteBox.frameSrc ? 'max-w-[52rem] px-12 py-10' : 'max-w-[44rem] p-6'
                }`}
              >
                <div className="flex items-center justify-between gap-5 mb-5">
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-2 font-display text-xs font-bold uppercase tracking-[0.22em] text-sky-800 bg-sky-100 border border-sky-300 px-3 py-1 rounded-full mb-1.5">
                      <Radio className="w-3.5 h-3.5 text-sky-600 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
                      {vote.status === 'active'
                        ? 'AUDIENCE REAL-TIME VOTE'
                        : 'VOTE RESULT LOCKED'}
                    </div>
                    <h2 className="font-display text-2xl md:text-3xl font-bold text-slate-900 leading-snug">
                      {vote.question}
                    </h2>
                  </div>

                  {/* Total Votes + Circular SVG Countdown Ring */}
                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right">
                      <div className="font-display text-[11px] uppercase tracking-widest text-slate-600 font-bold">
                        TOTAL VOTES
                      </div>
                      <div className="font-mono text-2xl font-extrabold text-sky-700 tabular-nums">
                        {vote.totalVotes}
                      </div>
                    </div>

                    <div className="relative w-16 h-16 flex items-center justify-center">
                      <svg className="w-16 h-16 -rotate-90" viewBox="0 0 80 80" aria-hidden="true">
                        <circle
                          cx="40"
                          cy="40"
                          r="34"
                          fill="#ffffff"
                          stroke="#cbd5e1"
                          strokeWidth="5"
                        />
                        <circle
                          cx="40"
                          cy="40"
                          r="34"
                          fill="none"
                          stroke={
                            vote.status === 'locked'
                              ? '#059669'
                              : vote.remainingSec <= 5
                              ? '#dc2626'
                              : '#0284c7'
                          }
                          strokeWidth="5"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={vote.status === 'locked' ? 0 : ringDashOffset}
                          className="transition-all duration-700 ease-linear"
                        />
                      </svg>
                      <span
                        className={`absolute font-mono font-extrabold tabular-nums ${
                          vote.status === 'locked'
                            ? 'text-base text-emerald-700'
                            : vote.remainingSec <= 5
                            ? 'text-xl text-red-600'
                            : 'text-xl text-slate-900'
                        }`}
                      >
                        {vote.status === 'locked' ? 'END' : vote.remainingSec}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Vertical Percentage Columns */}
                {(() => {
                  const voteCueOptions =
                    state.script.cues.find((c) => c.id === vote.cueId)?.voteConfig?.options ??
                    currentCue.voteConfig?.options ??
                    [];
                  const getOptionImage = (opt: VoteOption): string | undefined => {
                    const cueOpt = voteCueOptions.find((o) => o.id === opt.id);
                    return opt.imageSrc || opt.imageUrl || cueOpt?.imageSrc || cueOpt?.imageUrl;
                  };
                  const getOptionFrame = (opt: VoteOption): string | undefined =>
                    opt.frameSrc || voteCueOptions.find((o) => o.id === opt.id)?.frameSrc;
                  const hasUnframedOptionImages = vote.options.some(
                    (o) => !getOptionFrame(o) && Boolean(getOptionImage(o))
                  );
                  return (
                    <div
                      className="grid gap-5 items-stretch"
                      style={{
                        gridTemplateColumns: `repeat(${vote.options.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {vote.options.map((opt, idx) => {
                        const pct = vote.percentages[opt.id] ?? 0;
                        const count = vote.counts[opt.id] ?? 0;
                        const isWinner = vote.status === 'locked' && vote.winnerOptionId === opt.id;
                        const isDimmed = vote.status === 'locked' && !isWinner;
                        const ShapeIcon = CHOICE_SHAPES[idx % CHOICE_SHAPES.length];
                        const letter = CHOICE_LETTERS[idx % CHOICE_LETTERS.length];
                        const optionImageUrl = getOptionImage(opt);
                        const optionFrameSrc = getOptionFrame(opt);
                        const framed = Boolean(optionFrameSrc);

                        return (
                          <div
                            key={opt.id}
                            className={`flex flex-col transition-all duration-500 ${
                              framed
                                ? `hud-framed hud-light px-6 py-5 ${isDimmed ? 'opacity-45 saturate-50' : ''}`
                                : `rounded-2xl border-2 p-4 ${
                                    isWinner
                                      ? 'bg-amber-50/95 border-amber-500 shadow-[0_12px_32px_rgba(245,158,11,0.28)]'
                                      : isDimmed
                                      ? 'bg-slate-100/80 border-slate-200 opacity-55'
                                      : 'bg-white/95 border-slate-200 shadow-sm'
                                  }`
                            }`}
                            style={
                              framed
                                ? {
                                    backgroundImage: `url("${optionFrameSrc}")`,
                                    filter: isWinner ? `drop-shadow(0 0 18px ${opt.color})` : undefined,
                                  }
                                : undefined
                            }
                          >
                            <div className="flex items-center justify-between mb-2.5">
                              <span
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-extrabold text-white shadow-sm"
                                style={{ backgroundColor: opt.color }}
                              >
                                <ShapeIcon className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                                CHOICE {letter}
                              </span>
                              {isWinner && (
                                <span className="inline-flex items-center gap-1 text-xs font-display font-bold uppercase tracking-wider text-amber-700">
                                  <Trophy className="w-4 h-4 text-amber-600" aria-hidden="true" /> WINNER
                                </span>
                              )}
                            </div>

                            {!framed && optionImageUrl && (
                              <div className="w-full h-36 md:h-40 rounded-xl overflow-hidden bg-white border border-slate-200 mb-3 flex items-center justify-center p-2 shadow-xs">
                                <img
                                  src={optionImageUrl}
                                  alt={opt.label}
                                  className="w-full h-full object-contain"
                                />
                              </div>
                            )}

                            <div
                              className={`relative mt-auto ${
                                !framed && hasUnframedOptionImages ? 'h-24' : 'h-36'
                              } w-full rounded-xl overflow-hidden flex items-end justify-center mb-3 ${
                                framed ? '' : 'bg-slate-100 border border-slate-200'
                              }`}
                            >
                              {framed && optionImageUrl && (
                                <img
                                  src={optionImageUrl}
                                  alt=""
                                  aria-hidden="true"
                                  className="absolute inset-0 w-full h-full object-contain p-1"
                                />
                              )}
                              <div
                                className="w-full transition-all duration-500 ease-out rounded-t-lg relative"
                                style={{
                                  height: `${Math.max(10, pct)}%`,
                                  background: `linear-gradient(180deg, ${opt.color}, ${opt.color}bb)`,
                                  opacity: framed && optionImageUrl ? 0.35 : 1,
                                }}
                              >
                                <div className="absolute inset-x-0 top-0 h-1 bg-white/50" />
                              </div>
                              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                <span
                                  className={`font-mono ${
                                    !framed && hasUnframedOptionImages
                                      ? 'text-3xl md:text-4xl'
                                      : 'text-4xl md:text-5xl'
                                  } font-extrabold text-slate-900 bg-white/80 px-3 py-0.5 rounded-xl shadow-sm tabular-nums`}
                                >
                                  {pct}%
                                </span>
                                <span className="text-xs font-mono font-bold text-slate-800 mt-1 bg-white/85 px-2.5 py-0.5 rounded-full border border-slate-200 tabular-nums">
                                  {count} โหวต
                                </span>
                              </div>
                            </div>

                            <div className="font-display text-xl font-bold text-slate-900 text-center">
                              {opt.label}
                            </div>
                            {opt.sublabel && (
                              <div className="text-xs text-slate-600 text-center mt-1 leading-snug font-medium">
                                {opt.sublabel}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}

                {vote.status === 'locked' && vote.resultMessage && (
                  <div className="mt-4 bg-amber-100 border border-amber-400 text-amber-950 rounded-xl px-5 py-3 text-center text-base md:text-lg font-bold flex items-center justify-center gap-2.5">
                    <Trophy className="w-5 h-5 text-amber-700 shrink-0" aria-hidden="true" />
                    <span>{vote.resultMessage}</span>
                  </div>
                )}
              </HudBox>
            )}

            {/* Bounded Fish Caught Toast */}
            {fishToast && (
              <div
                key={fishToast.id}
                role="status"
                aria-live="polite"
                className="fixed top-10 left-1/2 z-40 bg-emerald-600 border-2 border-white text-white font-display font-bold px-8 py-3.5 rounded-2xl shadow-xl flex items-center gap-3 text-2xl animate-toast-pop"
              >
                <Fish className="w-7 h-7" aria-hidden="true" />
                <span>จับปลาสำเร็จ! (#{fishToast.count})</span>
              </div>
            )}

            {/* Bottom Narrative / Alert Banner */}
            {!showVoteOverlay &&
              !bannerBox.hidden &&
              (currentCue.overlayText.headline || currentCue.overlayText.subtitle) && (
              <div className="mx-auto max-w-4xl w-full text-center">
                <HudBox
                  boxStyle={bannerBox}
                  className={`rounded-2xl ${
                    bannerBox.frameSrc ? 'px-14 py-8' : 'px-8 py-5'
                  } ${
                    bannerBox.frameSrc && currentCue.overlayText.alertLevel === 'danger' ? 'animate-danger-pulse' : ''
                  }`}
                  panelClassName={
                    currentCue.overlayText.alertLevel === 'danger'
                      ? 'hud-panel-danger border-red-400 bg-red-50/95 animate-danger-pulse'
                      : currentCue.overlayText.alertLevel === 'warning'
                      ? 'hud-panel-amber border-amber-400 bg-amber-50/95'
                      : ''
                  }
                >
                  {currentCue.overlayText.headline && (
                    <div
                      className={`font-display text-3xl md:text-4xl font-bold tracking-wide flex items-center justify-center gap-3 ${
                        currentCue.overlayText.alertLevel === 'danger'
                          ? 'text-red-900'
                          : currentCue.overlayText.alertLevel === 'warning'
                          ? 'text-amber-950'
                          : 'text-slate-900'
                      }`}
                    >
                      {currentCue.overlayText.alertLevel !== 'none' && (
                        <AlertTriangle
                          className={`w-8 h-8 shrink-0 ${
                            currentCue.overlayText.alertLevel === 'danger'
                              ? 'text-red-600'
                              : 'text-amber-600'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      <span>{currentCue.overlayText.headline}</span>
                    </div>
                  )}
                  {currentCue.overlayText.subtitle && (
                    <div className="text-lg md:text-xl text-slate-700 mt-2 leading-relaxed font-medium">
                      {currentCue.overlayText.subtitle}
                    </div>
                  )}
                </HudBox>
              </div>
            )}
          </div>
        )}

        {/* Auto-hiding Floating Projector Controls */}
        <div
          className={`fixed bottom-4 right-4 z-50 flex items-center gap-2 transition-opacity duration-300 ${
            showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="bg-white/90 border border-slate-300 text-xs font-mono font-bold px-3 py-2 rounded-lg text-slate-800 flex items-center gap-2 shadow-md backdrop-blur-md">
            <span
              className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-red-500'}`}
            />
            WALL OUTPUT
          </div>
          {!audioUnlocked && state.audioTarget === 'wall' && (
            <button
              onClick={handleUnlockAudio}
              className="bg-amber-500 hover:bg-amber-400 text-white font-bold text-xs px-3.5 py-2 rounded-lg flex items-center gap-1.5 shadow-md transition-colors"
            >
              <Volume2 className="w-4 h-4" aria-hidden="true" /> Enable Audio
            </button>
          )}
          {state.audioTarget !== 'wall' && (
            <div className="bg-white/90 border border-slate-300 text-xs px-3 py-2 rounded-lg text-slate-700 flex items-center gap-1.5 shadow-md">
              <VolumeX className="w-3.5 h-3.5" aria-hidden="true" /> Audio: {state.audioTarget}
            </div>
          )}
          <button
            onClick={toggleFullscreen}
            aria-label="Toggle Fullscreen Wall Projector"
            className="bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs px-3.5 py-2 rounded-lg flex items-center gap-1.5 shadow-md transition-colors"
          >
            <Maximize className="w-4 h-4" aria-hidden="true" /> Fullscreen
          </button>
        </div>
      </WarpContainer>
    </div>
  );
};
