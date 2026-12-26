import type { AdBreakCueSettings, AdBreakRuntimeState, AdDrop, SfxName } from '../shared/types';
import { AD_CATCH_GRACE_MS, TapBucket } from '../shared/adBreak';

export interface AdBreakCallbacks {
  /** New objects to start falling (sent to the screens) */
  onDrops: (runId: string, drops: AdDrop[]) => void;
  /** An object was caught: screens remove it */
  onCaught: (runId: string, dropId: string) => void;
  /** Counters changed (throttled) */
  onCounters: (runtime: AdBreakRuntimeState) => void;
  /** Phase changed (playing → ended): needs a full state sync */
  onPhaseChange: () => void;
  onSfx: (sfx: SfxName) => void;
}

interface ActiveDrop {
  landAt: number;
}

/** Spawner tick: how often queued taps are turned into falling objects */
const TICK_MS = 100;
/** Counters go out at most this often */
const COUNTER_EMIT_MS = 250;
/** Taps waiting to become objects; older ones are dropped beyond this (no backlog after a burst) */
const MAX_PENDING_TAPS = 40;
/** Per phone: burst of 8, then 6 taps per second */
const BUCKET_CAPACITY = 8;
const BUCKET_REFILL_PER_SEC = 6;
/** Catch / miss sounds at most this often */
const SFX_GAP_MS = 120;

/**
 * One run of an ad-break cue on the server. Owns the timer, turns audience taps into falling
 * objects at a capped rate, and keeps the score. Rendering and body detection happen on clients.
 */
export class AdBreakSession {
  public readonly runId = `ad-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  private readonly startedAt: number;
  private phase: 'playing' | 'ended' = 'playing';
  private taps = 0;
  private dropped = 0;
  private caught = 0;
  private missed = 0;
  /** Each entry: object index the tapper picked, or -1 for random */
  private pending: number[] = [];
  private active = new Map<string, ActiveDrop>();
  private buckets = new Map<string, TapBucket>();
  private dropBudget = 1;
  private lastDropAt: number;
  private lastTickAt: number;
  private lastCounterEmit = 0;
  private countersDirty = false;
  private lastSfxAt = 0;
  private seq = 0;
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    public readonly cueId: string,
    private config: AdBreakCueSettings,
    private readonly callbacks: AdBreakCallbacks,
    private readonly now: () => number = Date.now,
    autoStart = true
  ) {
    this.startedAt = now();
    this.lastDropAt = this.startedAt;
    this.lastTickAt = this.startedAt;
    if (autoStart) {
      this.scheduleEnd();
      this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    }
  }

  public getRuntime(): AdBreakRuntimeState {
    return {
      cueId: this.cueId,
      runId: this.runId,
      phase: this.phase,
      durationSec: this.config.durationSec,
      elapsedMs: Math.min(this.now() - this.startedAt, this.config.durationSec * 1000),
      taps: this.taps,
      dropped: this.dropped,
      caught: this.caught,
      missed: this.missed,
    };
  }

  /** Live edit from the cue editor: takes effect for what comes next */
  public updateConfig(config: AdBreakCueSettings): void {
    const durationChanged = config.durationSec !== this.config.durationSec;
    this.config = config;
    if (durationChanged && this.phase === 'playing') this.scheduleEnd();
  }

  /**
   * Taps from one phone. `counts[i]` = taps on object i, `random` = taps on the single big button.
   * Returns how many were accepted.
   */
  public addTaps(senderId: string, counts: { byObject?: Record<string, number>; random?: number }): number {
    if (this.phase !== 'playing') return 0;
    const t = this.now();
    let bucket = this.buckets.get(senderId);
    if (!bucket) {
      bucket = new TapBucket(BUCKET_CAPACITY, BUCKET_REFILL_PER_SEC, t);
      this.buckets.set(senderId, bucket);
    }
    const wanted: number[] = [];
    const objectCount = this.config.objects.length;
    for (const [key, raw] of Object.entries(counts.byObject ?? {})) {
      const idx = Number(key);
      const n = Math.min(50, Math.floor(Number(raw)));
      if (!Number.isInteger(idx) || idx < 0 || idx >= objectCount || !(n > 0)) continue;
      for (let i = 0; i < n; i++) wanted.push(idx);
    }
    const randomN = Math.min(50, Math.floor(Number(counts.random ?? 0)));
    for (let i = 0; i < randomN; i++) wanted.push(-1);
    if (wanted.length === 0) return 0;

    const allowed = bucket.take(wanted.length, t);
    // Spread the allowed taps over what was asked for
    const accepted = shuffle(wanted).slice(0, allowed);
    this.taps += accepted.length;
    this.pending.push(...accepted);
    if (this.pending.length > MAX_PENDING_TAPS) {
      this.pending.splice(0, this.pending.length - MAX_PENDING_TAPS);
    }
    if (accepted.length > 0) this.markCounters();
    return accepted.length;
  }

  /** Release objects right away (Operator test button) */
  public forceDrop(count: number, objectIndex = -1): void {
    if (this.phase !== 'playing') return;
    const drops: AdDrop[] = [];
    for (let i = 0; i < Math.max(1, Math.min(20, count)); i++) drops.push(this.makeDrop(objectIndex, i));
    this.releaseDrops(drops);
  }

  /** A screen / the Operator saw the object touch the performer. Returns true if it counted. */
  public catchDrop(dropId: string): boolean {
    const drop = this.active.get(dropId);
    if (!drop) return false;
    if (this.now() > drop.landAt + AD_CATCH_GRACE_MS) return false;
    this.active.delete(dropId);
    this.caught += 1;
    this.callbacks.onCaught(this.runId, dropId);
    this.playSfx('pop');
    this.markCounters();
    return true;
  }

  /** End the ad now (the bar jumps to full and the X shows) */
  public endNow(): void {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.pending = [];
    if (this.endTimer) {
      clearTimeout(this.endTimer);
      this.endTimer = null;
    }
    this.callbacks.onPhaseChange();
  }

  /** Spawner step; exposed for tests (the timer calls it every TICK_MS) */
  public tick(): void {
    const t = this.now();
    const dt = Math.max(0, t - this.lastTickAt) / 1000;
    this.lastTickAt = t;

    // Objects that reached the ground without being caught
    for (const [id, drop] of this.active) {
      if (t > drop.landAt + AD_CATCH_GRACE_MS) {
        this.active.delete(id);
        this.missed += 1;
        this.playSfx('thud');
        this.markCounters();
      }
    }

    if (this.phase === 'playing') {
      const rate = this.config.maxDropsPerSec;
      this.dropBudget = Math.min(Math.max(1, rate), this.dropBudget + dt * rate);
      const room = this.config.maxOnScreen - this.active.size;
      const drops: AdDrop[] = [];
      while (this.pending.length > 0 && this.dropBudget >= 1 && drops.length < room) {
        drops.push(this.makeDrop(this.pending.shift()!, drops.length));
        this.dropBudget -= 1;
      }
      const idleSec = this.config.idleDropEverySec;
      if (drops.length === 0 && idleSec > 0 && room > 0 && t - this.lastDropAt >= idleSec * 1000) {
        drops.push(this.makeDrop(-1, 0));
      }
      if (drops.length > 0) this.releaseDrops(drops);
    }

    if (this.countersDirty && t - this.lastCounterEmit >= COUNTER_EMIT_MS) {
      this.countersDirty = false;
      this.lastCounterEmit = t;
      this.callbacks.onCounters(this.getRuntime());
    }
  }

  public dispose(): void {
    if (this.endTimer) clearTimeout(this.endTimer);
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.endTimer = null;
    this.tickTimer = null;
  }

  public get activeCount(): number {
    return this.active.size;
  }

  public get pendingCount(): number {
    return this.pending.length;
  }

  private scheduleEnd(): void {
    if (this.endTimer) clearTimeout(this.endTimer);
    const left = Math.max(0, this.startedAt + this.config.durationSec * 1000 - this.now());
    this.endTimer = setTimeout(() => {
      this.endTimer = null;
      this.endNow();
    }, left);
  }

  private makeDrop(objectIndex: number, orderInBatch: number): AdDrop {
    const count = Math.max(1, this.config.objects.length);
    const idx = objectIndex >= 0 && objectIndex < count ? objectIndex : Math.floor(Math.random() * count);
    const width = (this.config.objects[idx]?.widthPercent ?? 9) / 100;
    const margin = Math.min(0.45, width / 2 + 0.02);
    const { fallSecMin, fallSecMax } = this.config;
    const spin = (Math.random() < 0.5 ? -1 : 1) * (40 + Math.random() * 160);
    return {
      id: `${this.runId}-${++this.seq}`,
      objectIndex: idx,
      x: margin + Math.random() * (1 - 2 * margin),
      fallMs: Math.round((fallSecMin + Math.random() * (fallSecMax - fallSecMin)) * 1000),
      delayMs: orderInBatch === 0 ? 0 : Math.round(Math.random() * 90),
      spinDegPerSec: Math.round(spin),
    };
  }

  private releaseDrops(drops: AdDrop[]): void {
    const t = this.now();
    for (const d of drops) this.active.set(d.id, { landAt: t + d.delayMs + d.fallMs });
    this.dropped += drops.length;
    this.lastDropAt = t;
    this.callbacks.onDrops(this.runId, drops);
    this.markCounters();
  }

  private markCounters(): void {
    this.countersDirty = true;
  }

  private playSfx(sfx: SfxName): void {
    const t = this.now();
    if (t - this.lastSfxAt < SFX_GAP_MS) return;
    this.lastSfxAt = t;
    this.callbacks.onSfx(sfx);
  }
}

function shuffle<T>(items: T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
