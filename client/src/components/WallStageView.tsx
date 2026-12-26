import React from 'react';
import {
  AlertTriangle,
  Circle,
  Diamond,
  Droplets,
  Fish,
  Heart,
  MapPin,
  Radio,
  Skull,
  Square as SquareIcon,
  Triangle,
  Trophy,
  Users,
  Utensils,
} from 'lucide-react';
import type { GameStats, SceneCue, ShowRuntimeState, StatKey, VoteOption, WallBoxStyle } from '@shared/types';
import { getBoxStyle, getStatBarStyle, resolveBoxScale } from '@shared/boxStyles';
import { WallCanvasBg } from './WallCanvasBg';
import { FollowObjectsLayer } from './FollowObjectsLayer';
import { CampfireLayer } from './CampfireLayer';
import { normalizeCampfireConfig } from '@shared/campfire';
import { normalizeAdBreakConfig } from '@shared/adBreak';
import { AdBreakLayer } from './AdBreakLayer';
import { normalizeWhackMoleConfig } from '@shared/whackMole';
import { MoleWallPanel } from './MoleWallPanel';
import { HudBox, StatBar } from './HudBox';
import { SceneLayersOverlay } from './SceneLayersOverlay';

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
];

/**
 * Box size for boxes in the normal layout. `zoom` (not transform) so the box keeps its corner and
 * the boxes stacked under it move to make room.
 */
function zoomStyle(box: WallBoxStyle): React.CSSProperties | undefined {
  const s = resolveBoxScale(box);
  return s === 1 ? undefined : { zoom: s };
}

const CHOICE_SHAPES = [Triangle, Diamond, Circle, SquareIcon];
const CHOICE_LETTERS = ['A', 'B', 'C', 'D'];

export interface WallStageViewProps {
  cue: SceneCue;
  state: ShowRuntimeState;
  qrDataUrl: string;
  /** 'program' reflects live vote/follow/toast; 'preview' shows how the staged cue will enter */
  variant?: 'program' | 'preview';
  fishToast?: { count: number; id: number } | null;
  /** Ad break: clicking a falling object counts as a catch (Operator monitor) */
  adClickToCatch?: boolean;
  /** Scene Builder: drawn in place of the cue's saved containers and surfaces */
  sceneOverlay?: React.ReactNode;
  /** Background and scene layers only, without HUD and game layers */
  bare?: boolean;
}

/**
 * Shared 1:1 renderer for the Wall Projector output.
 * Used directly by WallPage (fullscreen) and scaled inside OBS Preview / Program monitors.
 */
export const WallStageView: React.FC<WallStageViewProps> = ({
  cue,
  state,
  qrDataUrl,
  variant = 'program',
  fishToast = null,
  adClickToCatch = false,
  sceneOverlay,
  bare = false,
}) => {
  const { stats, vote, showQrBadge, lastStatEvent } = state;
  const isLobby = cue.mode === 'lobby';
  const isEnding = cue.mode === 'ending';
  const showVoteOverlay =
    variant === 'program' && Boolean(vote && (vote.status === 'active' || vote.status === 'locked'));
  const showHud = !isLobby && !isEnding;
  const hasUploadedBg =
    (cue.wallMedia.type === 'image' || cue.wallMedia.type === 'video') &&
    Boolean(cue.wallMedia.src);
  const followConfig =
    cue.mode === 'follow' && cue.followConfig?.display === 'wall' ? cue.followConfig : null;
  const campfireConfig = cue.mode === 'campfire' ? normalizeCampfireConfig(cue.campfireConfig) : null;
  const adBreakConfig = cue.mode === 'adbreak' ? normalizeAdBreakConfig(cue.adBreakConfig) : null;
  const adBreakRuntime =
    variant === 'program' && state.adBreak?.cueId === cue.id ? state.adBreak : null;
  const whackMoleConfig = cue.mode === 'whackmole' ? normalizeWhackMoleConfig(cue.whackMoleConfig) : null;
  const campfireRuntime =
    variant === 'program' && state.campfire?.cueId === cue.id ? state.campfire : null;

  const telemetryBox = getBoxStyle(cue, 'telemetry');
  const clockBox = getBoxStyle(cue, 'clock');
  const qrBox = getBoxStyle(cue, 'qrBadge');
  const voteBox = getBoxStyle(cue, 'vote');
  const bannerBox = getBoxStyle(cue, 'banner');
  const arsenicBar = getStatBarStyle(cue, 'arsenic');
  const visibleStats = STAT_META.filter(({ key }) => !getStatBarStyle(cue, key).hidden);

  const voteCueOptions = vote
    ? state.script.cues.find((c) => c.id === vote.cueId)?.voteConfig?.options ?? []
    : [];
  const getOptionImage = (opt: VoteOption): string | undefined => {
    const cueOpt = voteCueOptions.find((o) => o.id === opt.id);
    return opt.imageSrc || opt.imageUrl || cueOpt?.imageSrc || cueOpt?.imageUrl;
  };
  const getOptionFrame = (opt: VoteOption): string | undefined =>
    opt.frameSrc || voteCueOptions.find((o) => o.id === opt.id)?.frameSrc;
  const hasUnframedOptionImages = Boolean(
    vote?.options.some((o) => !getOptionFrame(o) && getOptionImage(o))
  );

  const ringCircumference = 2 * Math.PI * 34;
  const voteProgress =
    vote && vote.durationSec > 0 ? Math.max(0, Math.min(1, vote.remainingSec / vote.durationSec)) : 0;
  const ringDashOffset = ringCircumference * (1 - voteProgress);

  const scene = (
    <>
      {/* LAYER 1: Background — uploaded media is shown exactly as uploaded (no tint), on black */}
      <div className={`absolute inset-0 ${hasUploadedBg ? 'bg-black' : 'bg-[#e0f2fe]'}`}>
        {cue.wallMedia.type === 'video' && cue.wallMedia.src ? (
          <video
            key={cue.wallMedia.src}
            src={cue.wallMedia.src}
            autoPlay
            loop
            muted
            playsInline
            className="w-full h-full object-cover"
          />
        ) : cue.wallMedia.type === 'image' && cue.wallMedia.src ? (
          <img
            src={cue.wallMedia.src}
            alt={cue.title}
            className="w-full h-full object-cover"
          />
        ) : (
          <>
            <WallCanvasBg
              preset={cue.wallMedia.builtinPreset ?? 'day1'}
              arsenicLevel={stats.arsenic}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-white/25 via-transparent to-white/30 pointer-events-none" />
          </>
        )}
      </div>

      {/* Scene Builder overlays: authored containers and their movable props. */}
      {sceneOverlay ?? <SceneLayersOverlay containers={cue.sceneContainers} mapping={cue.sceneMapping} />}
    </>
  );
  if (bare) return <div className="relative w-full h-full overflow-hidden select-none">{scene}</div>;

  return (
    <div className="relative w-full h-full overflow-hidden text-slate-900 select-none">
      {scene}

      {/* FOLLOW MODE: objects that track performers (above HUD, below vote overlay) */}
      {followConfig && (
        <FollowObjectsLayer
          cueId={cue.id}
          config={followConfig}
          visibility={variant === 'program' ? state.followVisibility : {}}
          className="z-[15]"
        />
      )}

      {/* CAMPFIRE MODE: wood → fire → grilled fish → eaten (above HUD, below vote overlay) */}
      {campfireConfig?.display === 'wall' && (
        <CampfireLayer config={campfireConfig} runtime={campfireRuntime} className="z-[15]" />
      )}

      {/* AD BREAK: a fake ad takes over the whole wall (above the HUD) */}
      {adBreakConfig?.display === 'wall' && (
        <AdBreakLayer
          config={adBreakConfig}
          runtime={adBreakRuntime}
          clickToCatch={adClickToCatch}
          className="z-[40]"
        />
      )}

      {/* WHACK-A-MOLE: the game is on the floor; the wall shows countdown and score */}
      {whackMoleConfig?.showWallPanel && (
        <MoleWallPanel
          config={whackMoleConfig}
          runtime={variant === 'program' && state.whackMole?.cueId === cue.id ? state.whackMole : null}
        />
      )}

      {/* LAYER 2: LOBBY MODE — Bright Daylight Welcome */}
      {isLobby && (
        <div className="relative z-10 w-full h-full flex flex-col items-center justify-center px-12 text-center">
          <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white/85 border border-sky-300 text-sky-900 text-sm font-display font-bold tracking-[0.2em] uppercase mb-5 shadow-sm backdrop-blur-md">
            <MapPin className="w-4 h-4 text-sky-600" aria-hidden="true" />
            แม่น้ำโขง จ.เชียงราย • INTERACTIVE STAGE SURVIVAL
          </div>

          <h1 className="font-display text-7xl leading-none font-bold tracking-tight text-slate-900 drop-shadow-[0_4px_20px_rgba(255,255,255,0.85)]">
            {state.script.title}
          </h1>

          <div className="mt-4 flex items-center gap-4 text-sky-900 font-display font-bold tracking-[0.35em] text-lg uppercase">
            <span className="h-0.5 w-14 bg-sky-600/60" />
            <span>3 DAYS CHALLENGE</span>
            <span className="h-0.5 w-14 bg-sky-600/60" />
          </div>

          <p className="text-xl text-slate-800 mt-4 max-w-3xl font-medium leading-relaxed bg-white/60 backdrop-blur-sm px-6 py-2 rounded-2xl">
            {cue.overlayText.subtitle}
          </p>

          <div className="mt-8 hud-panel rounded-3xl p-7 flex flex-row items-center gap-8 max-w-3xl">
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
              <div className="text-3xl font-bold text-slate-900 flex items-baseline gap-3">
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

            <h1 className="font-display text-5xl font-bold text-slate-900 leading-[1.2]">
              {cue.overlayText.headline}
            </h1>

            <div className="mx-auto h-0.5 w-44 bg-gradient-to-r from-transparent via-amber-500 to-transparent" />

            <p className="text-2xl text-slate-700 max-w-3xl mx-auto font-medium leading-relaxed">
              {cue.overlayText.subtitle}
            </p>

            <div className="pt-2">
              <span className="inline-block bg-amber-100 border border-amber-400 text-amber-900 font-display text-3xl font-bold tracking-wide px-8 py-3.5 rounded-2xl">
                “ดูแลแม่น้ำ คือดูแลชีวิตเรา”
              </span>
            </div>
          </div>
        </div>
      )}

      {/* LAYER 4: ACTIVE GAMEPLAY HUD */}
      {showHud && (
        <div className="relative z-10 w-full h-full flex flex-col justify-between p-8">
          {/* Top Telemetry Row */}
          <div className="flex items-start justify-between gap-6">
            {/* LEFT: Survivor Telemetry HUD */}
            {telemetryBox.hidden ? (
              <div aria-hidden="true" />
            ) : (
              <HudBox
                boxStyle={telemetryBox}
                style={zoomStyle(telemetryBox)}
                className={`w-80 rounded-2xl ${telemetryBox.frameSrc ? 'px-7 py-6' : 'p-5'}`}
                panelClassName={stats.hp <= 25 ? 'hud-panel-danger' : ''}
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
                    const barStyle = getStatBarStyle(cue, key);
                    const danger = val <= 25;
                    const recentDelta =
                      variant === 'program' && lastStatEvent && Date.now() - lastStatEvent.timestamp < 3200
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
                  style={zoomStyle(clockBox)}
                  className={`rounded-2xl text-right min-w-[265px] ${clockBox.frameSrc ? 'px-8 py-6' : 'px-6 py-4'}`}
                  panelClassName={
                    stats.arsenic >= 70 ? 'hud-panel-danger' : stats.arsenic >= 40 ? 'hud-panel-amber' : ''
                  }
                >
                  <div className="font-display text-sky-700 font-bold tracking-[0.22em] text-lg">
                    DAY {cue.day}
                  </div>
                  <div className="font-mono text-4xl font-extrabold text-slate-900 tracking-wider mt-0.5 tabular-nums">
                    {cue.timeLabel}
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
                  style={zoomStyle(qrBox)}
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
              // Centred with a transform: scale inside the same transform so it grows from its centre
              // (the separate `scale` property would also scale the -50% offset and push it off-centre)
              style={
                resolveBoxScale(voteBox) !== 1
                  ? { transform: `translate(-50%, -50%) scale(${resolveBoxScale(voteBox)})` }
                  : undefined
              }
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
                  <h2 className="font-display text-3xl font-bold text-slate-900 leading-snug">
                    {vote.question}
                  </h2>
                </div>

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
                  const optionImage = getOptionImage(opt);
                  const optionFrame = getOptionFrame(opt);
                  const framed = Boolean(optionFrame);
                  const compactBar = !framed && hasUnframedOptionImages;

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
                              backgroundImage: `url("${optionFrame}")`,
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

                      {!framed && optionImage && (
                        <div className="w-full h-40 rounded-xl overflow-hidden bg-white border border-slate-200 mb-3 flex items-center justify-center p-2 shadow-sm">
                          <img src={optionImage} alt={opt.label} className="w-full h-full object-contain" />
                        </div>
                      )}

                      <div
                        className={`relative mt-auto ${compactBar ? 'h-24' : 'h-36'} w-full rounded-xl overflow-hidden flex items-end justify-center mb-3 ${
                          framed ? '' : 'bg-slate-100 border border-slate-200'
                        }`}
                      >
                        {framed && optionImage && (
                          <img
                            src={optionImage}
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
                            opacity: framed && optionImage ? 0.35 : 1,
                          }}
                        >
                          <div className="absolute inset-x-0 top-0 h-1 bg-white/50" />
                        </div>
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                          <span className={`font-mono ${compactBar ? 'text-3xl' : 'text-4xl'} font-extrabold text-slate-900 bg-white/80 px-3 py-0.5 rounded-xl shadow-sm tabular-nums`}>
                            {pct}%
                          </span>
                          <span className="text-xs font-mono font-bold text-slate-800 mt-1.5 bg-white/85 px-2.5 py-0.5 rounded-full border border-slate-200 tabular-nums">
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

              {vote.status === 'locked' && vote.resultMessage && (
                <div className="mt-4 bg-amber-100 border border-amber-400 text-amber-950 rounded-xl px-5 py-3 text-center text-lg font-bold flex items-center justify-center gap-2.5">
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
              className="absolute top-10 left-1/2 z-40 bg-emerald-600 border-2 border-white text-white font-display font-bold px-8 py-3.5 rounded-2xl shadow-xl flex items-center gap-3 text-2xl animate-toast-pop"
            >
              <Fish className="w-7 h-7" aria-hidden="true" />
              <span>จับปลาสำเร็จ! (#{fishToast.count})</span>
            </div>
          )}

          {/* Bottom Narrative / Alert Banner */}
          {!showVoteOverlay &&
            !bannerBox.hidden &&
            (cue.overlayText.headline || cue.overlayText.subtitle) && (
              <div className="mx-auto max-w-4xl w-full text-center" style={zoomStyle(bannerBox)}>
                <HudBox
                  boxStyle={bannerBox}
                  className={`rounded-2xl ${
                    bannerBox.frameSrc ? 'px-14 py-8' : 'px-8 py-5'
                  } ${
                    bannerBox.frameSrc && cue.overlayText.alertLevel === 'danger' ? 'animate-danger-pulse' : ''
                  }`}
                  panelClassName={
                    cue.overlayText.alertLevel === 'danger'
                      ? 'hud-panel-danger border-red-400 bg-red-50/95 animate-danger-pulse'
                      : cue.overlayText.alertLevel === 'warning'
                      ? 'hud-panel-amber border-amber-400 bg-amber-50/95'
                      : ''
                  }
                >
                  {cue.overlayText.headline && (
                    <div
                      className={`font-display text-3xl font-bold tracking-wide flex items-center justify-center gap-3 ${
                        cue.overlayText.alertLevel === 'danger'
                          ? 'text-red-900'
                          : cue.overlayText.alertLevel === 'warning'
                          ? 'text-amber-950'
                          : 'text-slate-900'
                      }`}
                    >
                      {cue.overlayText.alertLevel !== 'none' && (
                        <AlertTriangle
                          className={`w-8 h-8 shrink-0 ${
                            cue.overlayText.alertLevel === 'danger'
                              ? 'text-red-600'
                              : 'text-amber-600'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      <span>{cue.overlayText.headline}</span>
                    </div>
                  )}
                  {cue.overlayText.subtitle && (
                    <div className="text-xl text-slate-700 mt-2 leading-relaxed font-medium">
                      {cue.overlayText.subtitle}
                    </div>
                  )}
                </HudBox>
              </div>
            )}
        </div>
      )}
    </div>
  );
};
