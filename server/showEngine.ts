import type {
  ActiveTransitionEvent,
  AdBreakRuntimeState,
  AdDrop,
  AudioTarget,
  CalibrationConfig,
  CampfireGesture,
  CampfireRuntimeState,
  ConnectedClientsInfo,
  GameStats,
  NetworkInfo,
  SceneCue,
  SfxName,
  ShowRuntimeState,
  ShowScript,
  StatDeltaEvent,
  TransitionConfig,
  TransitionType,
  VoteRuntimeState,
  WhackMoleRuntimeState,
} from '../shared/types';
import { DEFAULT_CALIBRATION, DEFAULT_SHOW_SCRIPT } from '../shared/defaultShow';
import {
  CAMPFIRE_STAGE_COUNT,
  campfireAcceptsGesture,
  cookStageForProgress,
  createCampfireRuntime,
  normalizeCampfireConfig,
} from '../shared/campfire';
import { normalizeAdBreakConfig } from '../shared/adBreak';
import { AdBreakSession } from './adBreak';
import { normalizeWhackMoleConfig } from '../shared/whackMole';
import { WhackMoleSession } from './whackMole';

export interface ShowEngineCallbacks {
  onStateChange?: (state: ShowRuntimeState) => void;
  onVoteUpdate?: (vote: VoteRuntimeState | null) => void;
  onSfxTrigger?: (sfx: SfxName) => void;
  /** Called only when a Cue is actually taken live (not when it is merely edited). */
  onCueEnter?: (cue: SceneCue, index: number) => void;
  /** Campfire countdown / cooking-stage ticks (phase changes go through onStateChange) */
  onCampfireUpdate?: (campfire: CampfireRuntimeState | null) => void;
  /** Ad break: new falling objects */
  onAdDrops?: (runId: string, drops: AdDrop[]) => void;
  /** Ad break: an object was caught */
  onAdCaught?: (runId: string, dropId: string) => void;
  /** Ad break: counters (taps / caught / missed), throttled; phase changes go through onStateChange */
  onAdUpdate?: (adBreak: AdBreakRuntimeState | null) => void;
  /** Whack-a-mole: moles / score; phase changes go through onStateChange */
  onWhackMoleUpdate?: (whackMole: WhackMoleRuntimeState) => void;
}

/** How often the grill countdown is checked */
const CAMPFIRE_GRILL_TICK_MS = 200;

export function clampStat(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export class ShowEngine {
  private script: ShowScript;
  private calibration: CalibrationConfig;
  private network: NetworkInfo;
  private currentCueIndex = 0;
  private stats: GameStats;
  private lastStatEvent: StatDeltaEvent | null = null;
  private vote: VoteRuntimeState | null = null;
  private voterBallots = new Map<string, string>(); // voterId -> optionId
  private manualVotes: Record<string, number> = {}; // optionId -> votes added by the Operator
  private voteTimer: ReturnType<typeof setInterval> | null = null;
  private fishCaughtCount = 0;
  private fishCaughtTotal = 0;
  private blackout = false;
  private showQrBadge = true;
  private audioTarget: AudioTarget = 'wall';
  private masterVolume = 0.85;
  private transition: TransitionConfig = { type: 'fade', durationMs: 300 };
  private lastTransition: ActiveTransitionEvent | null = null;
  private followVisibility: Record<string, boolean> = {};
  private campfire: CampfireRuntimeState | null = null;
  private campfireFishTimer: ReturnType<typeof setTimeout> | null = null;
  private campfireGrillTimer: ReturnType<typeof setInterval> | null = null;
  private adSession: AdBreakSession | null = null;
  private moleSession: WhackMoleSession | null = null;
  private clients: ConnectedClientsInfo = {
    operators: 0,
    walls: 0,
    floors: 0,
    voters: 0,
  };
  private callbacks: ShowEngineCallbacks;
  private eventSeq = 0;

  constructor(options?: {
    script?: ShowScript;
    calibration?: CalibrationConfig;
    network?: NetworkInfo;
    callbacks?: ShowEngineCallbacks;
  }) {
    this.script = structuredClone(options?.script ?? DEFAULT_SHOW_SCRIPT);
    this.calibration = structuredClone(options?.calibration ?? DEFAULT_CALIBRATION);
    this.network = options?.network ?? {
      lanIp: '127.0.0.1',
      port: 3001,
      localUrl: 'http://127.0.0.1:3001',
      publicUrl: '',
      activeVoteUrl: 'http://127.0.0.1:3001/vote',
    };
    this.callbacks = options?.callbacks ?? {};
    this.stats = { ...this.script.initialStats };
    // The server can start up on an ad / mini-game cue (e.g. restarted mid-show)
    this.initAdBreakForCue(this.script.cues[this.currentCueIndex]);
    this.initWhackMoleForCue(this.script.cues[this.currentCueIndex]);
  }

  public getState(): ShowRuntimeState {
    const safeIndex = Math.max(0, Math.min(this.currentCueIndex, this.script.cues.length - 1));
    const currentCue = this.script.cues[safeIndex];
    return {
      currentCueIndex: safeIndex,
      currentCue,
      stats: { ...this.stats },
      lastStatEvent: this.lastStatEvent ? { ...this.lastStatEvent } : null,
      vote: this.vote ? structuredClone(this.vote) : null,
      fishCaughtCount: this.fishCaughtCount,
      fishCaughtTotal: this.fishCaughtTotal,
      blackout: this.blackout,
      showQrBadge: this.showQrBadge,
      audioTarget: this.audioTarget,
      masterVolume: this.masterVolume,
      transition: { ...this.transition },
      lastTransition: this.lastTransition ? { ...this.lastTransition } : null,
      followVisibility: { ...this.followVisibility },
      campfire: this.campfire ? { ...this.campfire } : null,
      adBreak: this.adSession ? this.adSession.getRuntime() : null,
      whackMole: this.moleSession ? this.moleSession.getRuntime() : null,
      clients: { ...this.clients },
      network: { ...this.network },
      calibration: structuredClone(this.calibration),
      script: structuredClone(this.script),
    };
  }

  public setClients(clients: ConnectedClientsInfo): void {
    this.clients = { ...clients };
    this.emitState();
  }

  public setNetwork(network: NetworkInfo): void {
    this.network = { ...network };
    this.emitState();
  }

  public setCalibration(calibration: CalibrationConfig): void {
    this.calibration = structuredClone(calibration);
    this.emitState();
  }

  public setScript(script: ShowScript): void {
    if (!script.cues || script.cues.length === 0) return;
    const liveCueId = this.script.cues[this.currentCueIndex]?.id;
    this.script = structuredClone(script);
    // Keep the live cue on stage when cues are reordered (or others are added/removed)
    const liveCueNewIndex = liveCueId ? this.script.cues.findIndex((c) => c.id === liveCueId) : -1;
    if (liveCueNewIndex >= 0) {
      this.currentCueIndex = liveCueNewIndex;
    } else if (this.currentCueIndex >= this.script.cues.length) {
      this.currentCueIndex = this.script.cues.length - 1;
    }
    const currentCue = this.script.cues[this.currentCueIndex];
    if (currentCue?.voteConfig && currentCue.voteConfig.options.length > 0) {
      if (!this.vote || (this.vote.status === 'idle' && this.vote.cueId === currentCue.id)) {
        this.vote = this.buildVoteRuntime(currentCue, 'idle');
      } else if (this.vote.cueId === currentCue.id) {
        // Sync updated option metadata (e.g., imageUrl, label, sublabel, color) without disrupting active tallies
        const updatedById = new Map(currentCue.voteConfig.options.map((o) => [o.id, o]));
        this.vote.question = currentCue.voteConfig.question;
        this.vote.options = this.vote.options.map((opt) => {
          const updated = updatedById.get(opt.id);
          return updated ? structuredClone(updated) : opt;
        });
      }
    } else if (this.vote?.status === 'idle') {
      this.vote = null;
    }
    this.syncCampfireWithLiveCue();
    this.syncAdBreakWithLiveCue();
    this.syncWhackMoleWithLiveCue();
    this.emitState();
  }

  public setBlackout(blackout: boolean): void {
    this.blackout = blackout;
    this.emitState();
  }

  public setShowQrBadge(show: boolean): void {
    this.showQrBadge = show;
    this.emitState();
  }

  public setAudioConfig(audioTarget: AudioTarget, masterVolume?: number): void {
    this.audioTarget = audioTarget;
    if (typeof masterVolume === 'number') {
      this.masterVolume = Math.max(0, Math.min(1, masterVolume));
    }
    this.emitState();
  }

  public setTransitionConfig(config: Partial<TransitionConfig>): void {
    const validTypes: TransitionType[] = ['cut', 'fade', 'fade_to_black'];
    if (config.type && validTypes.includes(config.type)) {
      this.transition.type = config.type;
    }
    if (typeof config.durationMs === 'number' && Number.isFinite(config.durationMs)) {
      this.transition.durationMs = Math.max(0, Math.min(5000, Math.round(config.durationMs)));
    }
    this.emitState();
  }

  public resetShow(): void {
    this.clearVoteTimer();
    this.currentCueIndex = 0;
    this.stats = { ...this.script.initialStats };
    this.lastStatEvent = null;
    this.vote = null;
    this.voterBallots.clear();
    this.manualVotes = {};
    this.fishCaughtCount = 0;
    this.fishCaughtTotal = 0;
    this.blackout = false;
    this.followVisibility = {};
    this.initCampfireForCue(this.script.cues[0]);
    this.initAdBreakForCue(this.script.cues[0]);
    this.initWhackMoleForCue(this.script.cues[0]);
    this.emitState();
  }

  public goToCueByIndex(
    index: number,
    applyEnterDelta = true,
    transitionOverride?: Partial<TransitionConfig>
  ): SceneCue {
    const clamped = Math.max(0, Math.min(index, this.script.cues.length - 1));
    this.clearVoteTimer();
    this.currentCueIndex = clamped;
    this.fishCaughtCount = 0;
    this.followVisibility = {};
    const cue = this.script.cues[clamped];
    this.initCampfireForCue(cue);
    this.initAdBreakForCue(cue);
    this.initWhackMoleForCue(cue);

    const validTypes: TransitionType[] = ['cut', 'fade', 'fade_to_black'];
    const effectiveType =
      transitionOverride?.type && validTypes.includes(transitionOverride.type)
        ? transitionOverride.type
        : this.transition.type;
    const effectiveDuration =
      typeof transitionOverride?.durationMs === 'number' && Number.isFinite(transitionOverride.durationMs)
        ? Math.max(0, Math.min(5000, Math.round(transitionOverride.durationMs)))
        : this.transition.durationMs;

    this.lastTransition = {
      type: effectiveType,
      durationMs: effectiveType === 'cut' ? 0 : effectiveDuration,
      seq: ++this.eventSeq,
      startedAt: Date.now(),
    };

    // Reset vote state when changing cue
    this.vote = null;
    this.voterBallots.clear();
    this.manualVotes = {};

    if (applyEnterDelta && cue.statDeltaOnEnter) {
      this.applyStatDeltaInternal(cue.statDeltaOnEnter, cue.title);
    }

    if (cue.audio.sfxOnEnter) {
      this.callbacks.onSfxTrigger?.(cue.audio.sfxOnEnter);
    }

    this.callbacks.onCueEnter?.(structuredClone(cue), clamped);

    // If the cue is a vote cue, initialize an idle vote ready for Operator to press Start
    if (cue.voteConfig && cue.voteConfig.options.length > 0) {
      this.vote = this.buildVoteRuntime(cue, 'idle');
    }

    this.emitState();
    return cue;
  }

  public goToCueById(
    cueId: string,
    applyEnterDelta = true,
    transitionOverride?: Partial<TransitionConfig>
  ): SceneCue | null {
    const idx = this.script.cues.findIndex((c) => c.id === cueId);
    if (idx === -1) return null;
    return this.goToCueByIndex(idx, applyEnterDelta, transitionOverride);
  }

  public nextCue(transitionOverride?: Partial<TransitionConfig>): SceneCue {
    const nextIdx = Math.min(this.currentCueIndex + 1, this.script.cues.length - 1);
    return this.goToCueByIndex(nextIdx, true, transitionOverride);
  }

  public prevCue(transitionOverride?: Partial<TransitionConfig>): SceneCue {
    const prevIdx = Math.max(this.currentCueIndex - 1, 0);
    return this.goToCueByIndex(prevIdx, false, transitionOverride);
  }

  /** Live show/hide of the current cue's follow objects; omit objectId to apply to all of them. */
  public setFollowVisible(visible: boolean, objectId?: string): void {
    const objects = this.script.cues[this.currentCueIndex]?.followConfig?.objects ?? [];
    const targets = objectId ? objects.filter((o) => o.id === objectId) : objects;
    if (targets.length === 0) return;
    for (const obj of targets) {
      this.followVisibility[obj.id] = visible;
    }
    this.emitState();
  }

  public adjustStats(delta: Partial<GameStats>, label?: string): GameStats {
    this.applyStatDeltaInternal(delta, label);
    this.emitState();
    return { ...this.stats };
  }

  public setStats(nextStats: Partial<GameStats>): GameStats {
    this.stats = {
      hp: nextStats.hp !== undefined ? clampStat(nextStats.hp) : this.stats.hp,
      water: nextStats.water !== undefined ? clampStat(nextStats.water) : this.stats.water,
      hunger: nextStats.hunger !== undefined ? clampStat(nextStats.hunger) : this.stats.hunger,
      health: nextStats.health !== undefined ? clampStat(nextStats.health) : this.stats.health,
      arsenic: nextStats.arsenic !== undefined ? clampStat(nextStats.arsenic) : this.stats.arsenic,
    };
    this.emitState();
    return { ...this.stats };
  }

  public startVote(cueId?: string): VoteRuntimeState | null {
    const cue = cueId
      ? this.script.cues.find((c) => c.id === cueId) ?? this.script.cues[this.currentCueIndex]
      : this.script.cues[this.currentCueIndex];

    if (!cue?.voteConfig || cue.voteConfig.options.length === 0) {
      return null;
    }

    // Votes the Operator added by hand while this cue's vote was still idle carry into the round
    const keepManualVotes = this.vote?.status === 'idle' && this.vote.cueId === cue.id;
    this.clearVoteTimer();
    this.voterBallots.clear();
    if (!keepManualVotes) this.manualVotes = {};
    this.vote = this.buildVoteRuntime(cue, 'active');
    this.recomputeVoteTallies();

    this.callbacks.onSfxTrigger?.('vote_start');
    this.emitState();

    this.voteTimer = setInterval(() => {
      if (!this.vote || this.vote.status !== 'active') {
        this.clearVoteTimer();
        return;
      }

      this.vote.remainingSec = Math.max(0, this.vote.remainingSec - 1);
      if (this.vote.remainingSec > 0 && this.vote.remainingSec <= 5) {
        this.callbacks.onSfxTrigger?.('vote_tick');
      }

      if (this.vote.remainingSec <= 0) {
        this.lockVote();
      } else {
        this.callbacks.onVoteUpdate?.(structuredClone(this.vote));
      }
    }, 1000);

    return structuredClone(this.vote);
  }

  /**
   * Records a Kahoot-style vote: strictly 1 vote per voterId per round.
   * Returns { accepted: boolean, reason?: string }.
   */
  public castVote(voterId: string, optionId: string): { accepted: boolean; reason?: string } {
    if (!this.vote || this.vote.status !== 'active') {
      return { accepted: false, reason: 'vote_not_active' };
    }
    const cleanVoterId = voterId.trim();
    if (!cleanVoterId) {
      return { accepted: false, reason: 'invalid_voter' };
    }
    if (this.voterBallots.has(cleanVoterId)) {
      return { accepted: false, reason: 'already_voted' };
    }
    const validOption = this.vote.options.some((o) => o.id === optionId);
    if (!validOption) {
      return { accepted: false, reason: 'invalid_option' };
    }

    this.voterBallots.set(cleanVoterId, optionId);
    this.recomputeVoteTallies();
    this.callbacks.onVoteUpdate?.(structuredClone(this.vote));
    return { accepted: true };
  }

  /**
   * Operator adds votes by hand (e.g. counting raised hands). Allowed while the vote is idle or active.
   */
  public addManualVote(optionId: string, amount = 1): { accepted: boolean; reason?: string } {
    if (!this.vote || this.vote.status === 'locked') {
      return { accepted: false, reason: 'vote_not_open' };
    }
    if (!this.vote.options.some((o) => o.id === optionId)) {
      return { accepted: false, reason: 'invalid_option' };
    }
    const step = Math.trunc(amount);
    if (!Number.isFinite(step) || step === 0) {
      return { accepted: false, reason: 'invalid_amount' };
    }
    // Never take away more than the Operator added, so audience votes stay untouched
    const next = Math.max(0, (this.manualVotes[optionId] ?? 0) + step);
    if (next === (this.manualVotes[optionId] ?? 0)) {
      return { accepted: false, reason: 'nothing_to_remove' };
    }
    this.manualVotes[optionId] = next;
    this.recomputeVoteTallies();
    this.callbacks.onVoteUpdate?.(structuredClone(this.vote));
    return { accepted: true };
  }

  public lockVote(overrideOptionId?: string): VoteRuntimeState | null {
    if (!this.vote) return null;
    this.clearVoteTimer();

    // Determine winner: override > highest votes > first option (deterministic tie-break)
    let winner = overrideOptionId
      ? this.vote.options.find((o) => o.id === overrideOptionId)
      : undefined;

    if (!winner) {
      let bestCount = -1;
      for (const opt of this.vote.options) {
        const count = this.vote.counts[opt.id] ?? 0;
        if (count > bestCount) {
          bestCount = count;
          winner = opt;
        }
      }
    }

    this.vote.status = 'locked';
    this.vote.remainingSec = 0;

    if (winner) {
      this.vote.winnerOptionId = winner.id;
      this.vote.resultMessage = winner.resultMessage ?? `ผลโหวตเลือก: ${winner.label}`;
      if (winner.statDelta && Object.keys(winner.statDelta).length > 0) {
        this.applyStatDeltaInternal(winner.statDelta, winner.label);
      }
    }

    this.callbacks.onSfxTrigger?.('vote_lock');
    this.emitState();
    return structuredClone(this.vote);
  }

  public resetVote(): void {
    this.clearVoteTimer();
    this.voterBallots.clear();
    this.manualVotes = {};
    const cue = this.script.cues[this.currentCueIndex];
    if (cue?.voteConfig) {
      this.vote = this.buildVoteRuntime(cue, 'idle');
    } else {
      this.vote = null;
    }
    this.emitState();
  }

  public handleFishCaught(sourceLabel = 'จับปลาสำเร็จ!'): void {
    const cue = this.script.cues[this.currentCueIndex];
    this.fishCaughtCount += 1;
    this.fishCaughtTotal += 1;

    const reward = cue?.floorSettings.fishRewardDelta ?? { hunger: 15, hp: 5 };
    if (Object.keys(reward).length > 0) {
      this.applyStatDeltaInternal(reward, `${sourceLabel} (#${this.fishCaughtCount})`);
    }
    this.callbacks.onSfxTrigger?.('catch');
    this.emitState();
  }

  /**
   * A camera gesture (or 'manual' from the Operator's button) during a campfire cue.
   * Returns true when it moved the scene on.
   */
  public handleCampfireGesture(gesture: CampfireGesture | 'manual'): boolean {
    const fire = this.campfire;
    if (!fire) return false;
    if (gesture !== 'manual' && !campfireAcceptsGesture(fire.phase, gesture)) return false;

    switch (fire.phase) {
      case 'collect':
        fire.woodCollected = Math.min(fire.woodTotal, fire.woodCollected + 1);
        this.callbacks.onSfxTrigger?.('whoosh');
        if (fire.woodCollected >= fire.woodTotal) {
          this.lightCampfire();
        }
        break;
      case 'fire':
        this.showCampfireFish();
        break;
      case 'fish':
        this.startCampfireGrill();
        break;
      case 'grill':
        this.finishCampfireGrill();
        break;
      case 'cooked':
      case 'eating':
        fire.bites = Math.min(fire.biteTotal, fire.bites + 1);
        fire.phase = fire.bites >= fire.biteTotal ? 'done' : 'eating';
        this.callbacks.onSfxTrigger?.('bite');
        break;
      default:
        return false;
    }
    this.emitState();
    return true;
  }

  /** Start the live campfire cue over from collecting wood */
  public resetCampfire(): void {
    this.initCampfireForCue(this.script.cues[this.currentCueIndex]);
    this.emitState();
  }

  /** Audience taps during an ad break (already batched by the phone). Returns how many counted. */
  public adTap(senderId: string, counts: { byObject?: Record<string, number>; random?: number }): number {
    return this.adSession ? this.adSession.addTaps(senderId, counts) : 0;
  }

  /** Objects seen touching the performer (or clicked by the Operator) */
  public adCatch(runId: string, dropIds: string[]): number {
    const session = this.adSession;
    if (!session || session.runId !== runId) return 0;
    let n = 0;
    for (const id of dropIds.slice(0, 40)) if (session.catchDrop(id)) n += 1;
    return n;
  }

  /** Operator test: drop objects without audience taps */
  public adForceDrop(count: number, objectIndex = -1): void {
    this.adSession?.forceDrop(count, objectIndex);
  }

  /** Operator: end the ad now (bar full, X appears) */
  public adEndNow(): void {
    this.adSession?.endNow();
  }

  /** Operator: run the live ad again from 0 */
  public adRestart(): void {
    this.initAdBreakForCue(this.script.cues[this.currentCueIndex]);
    this.emitState();
  }

  /** The X on the ad was clicked. Goes on to the next cue when the cue says so. */
  public adClose(): boolean {
    const cue = this.script.cues[this.currentCueIndex];
    if (!this.adSession || cue?.mode !== 'adbreak') return false;
    if (!normalizeAdBreakConfig(cue.adBreakConfig).closeGoesToNextCue) return false;
    if (this.currentCueIndex >= this.script.cues.length - 1) return false;
    this.nextCue();
    return true;
  }

  /** Operator clicked a hole on the pad / floor monitor */
  public moleWhack(hole: number): boolean {
    return this.moleSession?.whackHole(hole) ?? false;
  }

  /** Moles the camera saw a foot on */
  public moleStomp(runId: string, moleIds: string[]): number {
    const session = this.moleSession;
    if (!session || session.runId !== runId) return 0;
    return moleIds.slice(0, 9).filter((id) => session.stompMole(id)).length;
  }

  /** Operator: bring up a mole now (-1 = random hole) */
  public molePop(hole = -1): boolean {
    return this.moleSession?.popMole(hole) ?? false;
  }

  /** Operator: skip the get-ready countdown */
  public moleStartNow(): void {
    this.moleSession?.startPlayNow();
  }

  public moleEndNow(): void {
    this.moleSession?.endNow();
  }

  /** Operator: run the live game again from the get-ready countdown */
  public moleRestart(): void {
    this.initWhackMoleForCue(this.script.cues[this.currentCueIndex]);
    this.emitState();
  }

  public destroy(): void {
    this.clearVoteTimer();
    this.clearCampfireTimers();
    this.adSession?.dispose();
    this.adSession = null;
    this.moleSession?.dispose();
    this.moleSession = null;
  }

  private initCampfireForCue(cue: SceneCue | undefined): void {
    this.clearCampfireTimers();
    this.campfire =
      cue && cue.mode === 'campfire' ? createCampfireRuntime(cue.id, normalizeCampfireConfig(cue.campfireConfig)) : null;
  }

  /** After a script save: start/stop the campfire if the live cue's mode changed, keep progress otherwise */
  private syncCampfireWithLiveCue(): void {
    const cue = this.script.cues[this.currentCueIndex];
    const isCampfire = cue?.mode === 'campfire';
    if (!isCampfire) {
      if (this.campfire) this.initCampfireForCue(undefined);
      return;
    }
    if (!this.campfire || this.campfire.cueId !== cue.id) {
      this.initCampfireForCue(cue);
      return;
    }
    const config = normalizeCampfireConfig(cue.campfireConfig);
    // Totals that are still ahead can follow the edit; finished steps stay finished
    if (this.campfire.phase === 'collect') {
      this.campfire.woodTotal = config.woodPositions.length;
      if (this.campfire.woodCollected >= this.campfire.woodTotal) this.lightCampfire();
    }
    if (this.campfire.phase === 'collect' || this.campfire.phase === 'fire' || this.campfire.phase === 'fish') {
      this.campfire.grillSec = config.grillSec;
      this.campfire.remainingSec = config.grillSec;
    }
    if (this.campfire.phase !== 'done') {
      this.campfire.biteTotal = Math.max(config.biteCount, this.campfire.bites + (this.campfire.phase === 'eating' ? 1 : 0));
    }
  }

  private initAdBreakForCue(cue: SceneCue | undefined): void {
    this.adSession?.dispose();
    this.adSession = null;
    if (!cue || cue.mode !== 'adbreak') return;
    const session: AdBreakSession = new AdBreakSession(cue.id, normalizeAdBreakConfig(cue.adBreakConfig), {
      onDrops: (runId, drops) => this.callbacks.onAdDrops?.(runId, drops),
      onCaught: (runId, dropId) => this.callbacks.onAdCaught?.(runId, dropId),
      onCounters: (runtime) => {
        if (this.adSession === session) this.callbacks.onAdUpdate?.(runtime);
      },
      onPhaseChange: () => {
        if (this.adSession === session) this.emitState();
      },
      onSfx: (sfx) => this.callbacks.onSfxTrigger?.(sfx),
    });
    this.adSession = session;
  }

  /** After a script save: start/stop the ad if the live cue's mode changed, apply edits otherwise */
  private syncAdBreakWithLiveCue(): void {
    const cue = this.script.cues[this.currentCueIndex];
    if (cue?.mode !== 'adbreak') {
      if (this.adSession) this.initAdBreakForCue(undefined);
      return;
    }
    if (!this.adSession || this.adSession.cueId !== cue.id) {
      this.initAdBreakForCue(cue);
      return;
    }
    this.adSession.updateConfig(normalizeAdBreakConfig(cue.adBreakConfig));
  }

  private initWhackMoleForCue(cue: SceneCue | undefined): void {
    this.moleSession?.dispose();
    this.moleSession = null;
    if (!cue || cue.mode !== 'whackmole') return;
    this.moleSession = new WhackMoleSession(cue.id, normalizeWhackMoleConfig(cue.whackMoleConfig), {
      onUpdate: (runtime) => this.callbacks.onWhackMoleUpdate?.(runtime),
      onPhaseChange: () => this.emitState(),
      onSfx: (sfx) => this.callbacks.onSfxTrigger?.(sfx),
    });
  }

  /** After a script save: start/stop the game if the live cue's mode changed, apply edits otherwise */
  private syncWhackMoleWithLiveCue(): void {
    const cue = this.script.cues[this.currentCueIndex];
    if (cue?.mode === 'whackmole' && this.moleSession?.cueId === cue.id) {
      this.moleSession.updateConfig(normalizeWhackMoleConfig(cue.whackMoleConfig));
    } else if (cue?.mode === 'whackmole' || this.moleSession) {
      this.initWhackMoleForCue(cue);
    }
  }

  private currentCampfireConfig() {
    return normalizeCampfireConfig(this.script.cues[this.currentCueIndex]?.campfireConfig);
  }

  private lightCampfire(): void {
    const fire = this.campfire;
    if (!fire) return;
    fire.phase = 'fire';
    this.callbacks.onSfxTrigger?.('ignite');
    const delayMs = this.currentCampfireConfig().fishDelaySec * 1000;
    this.clearCampfireTimers();
    const cueId = fire.cueId;
    this.campfireFishTimer = setTimeout(() => {
      this.campfireFishTimer = null;
      if (this.campfire?.cueId === cueId && this.campfire.phase === 'fire') {
        this.showCampfireFish();
        this.emitState();
      }
    }, delayMs);
  }

  private showCampfireFish(): void {
    if (!this.campfire) return;
    this.clearCampfireTimers();
    this.campfire.phase = 'fish';
    this.callbacks.onSfxTrigger?.('splash');
  }

  private startCampfireGrill(): void {
    const fire = this.campfire;
    if (!fire) return;
    this.clearCampfireTimers();
    fire.phase = 'grill';
    fire.cookStage = 0;
    fire.remainingSec = fire.grillSec;
    this.callbacks.onSfxTrigger?.('sizzle');

    const startedAt = Date.now();
    const durationMs = fire.grillSec * 1000;
    this.campfireGrillTimer = setInterval(() => {
      const live = this.campfire;
      if (!live || live.phase !== 'grill') {
        this.clearCampfireTimers();
        return;
      }
      const elapsed = Date.now() - startedAt;
      if (elapsed >= durationMs) {
        this.finishCampfireGrill();
        this.emitState();
        return;
      }
      const remainingSec = Math.ceil((durationMs - elapsed) / 1000);
      const cookStage = cookStageForProgress(elapsed / durationMs);
      if (remainingSec !== live.remainingSec || cookStage !== live.cookStage) {
        if (remainingSec !== live.remainingSec && remainingSec <= 3) {
          this.callbacks.onSfxTrigger?.('vote_tick');
        }
        live.remainingSec = remainingSec;
        live.cookStage = cookStage;
        this.callbacks.onCampfireUpdate?.({ ...live });
      }
    }, CAMPFIRE_GRILL_TICK_MS);
  }

  private finishCampfireGrill(): void {
    if (!this.campfire) return;
    this.clearCampfireTimers();
    this.campfire.phase = 'cooked';
    this.campfire.cookStage = CAMPFIRE_STAGE_COUNT - 1;
    this.campfire.remainingSec = 0;
    this.callbacks.onSfxTrigger?.('ding');
  }

  private clearCampfireTimers(): void {
    if (this.campfireFishTimer) {
      clearTimeout(this.campfireFishTimer);
      this.campfireFishTimer = null;
    }
    if (this.campfireGrillTimer) {
      clearInterval(this.campfireGrillTimer);
      this.campfireGrillTimer = null;
    }
  }

  private buildVoteRuntime(cue: SceneCue, status: 'idle' | 'active'): VoteRuntimeState {
    const cfg = cue.voteConfig!;
    const counts: Record<string, number> = {};
    const percentages: Record<string, number> = {};
    for (const opt of cfg.options) {
      counts[opt.id] = 0;
      percentages[opt.id] = 0;
    }
    return {
      roundId: `${cue.id}-${Date.now()}-${++this.eventSeq}`,
      cueId: cue.id,
      status,
      question: cfg.question,
      options: structuredClone(cfg.options),
      counts,
      percentages,
      totalVotes: 0,
      durationSec: Math.max(5, cfg.durationSec || 20),
      remainingSec: Math.max(5, cfg.durationSec || 20),
    };
  }

  private recomputeVoteTallies(): void {
    if (!this.vote) return;
    const counts: Record<string, number> = {};
    for (const opt of this.vote.options) {
      counts[opt.id] = 0;
    }
    for (const optId of this.voterBallots.values()) {
      if (counts[optId] !== undefined) {
        counts[optId] += 1;
      }
    }
    let total = this.voterBallots.size;
    for (const [optId, extra] of Object.entries(this.manualVotes)) {
      if (counts[optId] !== undefined && extra > 0) {
        counts[optId] += extra;
        total += extra;
      }
    }
    const percentages: Record<string, number> = {};
    for (const opt of this.vote.options) {
      percentages[opt.id] = total > 0 ? Math.round((counts[opt.id] / total) * 100) : 0;
    }
    this.vote.counts = counts;
    this.vote.percentages = percentages;
    this.vote.totalVotes = total;
  }

  private applyStatDeltaInternal(delta: Partial<GameStats>, label?: string): void {
    const applied: Partial<GameStats> = {};
    const keys: Array<keyof GameStats> = ['hp', 'water', 'hunger', 'health', 'arsenic'];
    for (const key of keys) {
      const diff = delta[key];
      if (typeof diff === 'number' && diff !== 0) {
        this.stats[key] = clampStat(this.stats[key] + diff);
        applied[key] = diff;
      }
    }

    if (Object.keys(applied).length > 0) {
      this.lastStatEvent = {
        id: `stat-${Date.now()}-${++this.eventSeq}`,
        delta: applied,
        label,
        timestamp: Date.now(),
      };
    }
  }

  private clearVoteTimer(): void {
    if (this.voteTimer) {
      clearInterval(this.voteTimer);
      this.voteTimer = null;
    }
  }

  private emitState(): void {
    this.callbacks.onStateChange?.(this.getState());
  }
}
