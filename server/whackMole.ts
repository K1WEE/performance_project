import type { SfxName, WhackMole, WhackMoleCueSettings, WhackMoleRuntimeState, WhackSource } from '../shared/types';
import { MOLE_HOLE_COUNT, MOLE_SINK_MS, MOLE_SQUASH_MS, MOLE_WHACK_GRACE_MS, moleIsUp } from '../shared/whackMole';

export interface WhackMoleCallbacks {
  /** Moles or score changed */
  onUpdate: (runtime: WhackMoleRuntimeState) => void;
  /** prep → playing → ended: needs a full state sync */
  onPhaseChange: () => void;
  onSfx: (sfx: SfxName) => void;
}

const TICK_MS = 100;
/** The first mole comes up this long after the start */
const FIRST_MOLE_MS = 300;

/**
 * One run of a whack-a-mole cue on the server: get-ready countdown, then the game. Decides when and
 * where moles come up and keeps the stage score (Operator clicks + stomps seen by the camera).
 * Audience phones get the same moles but score on their own, so nothing they do arrives here.
 */
export class WhackMoleSession {
  public readonly runId = `mole-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  private phase: WhackMoleRuntimeState['phase'];
  private phaseStartedAt: number;
  /** Moles that are up, plus resolved ones until their own time is over (phones still show those) */
  private moles: WhackMole[] = [];
  private whackedByOperator = 0;
  private whackedByBody = 0;
  private missed = 0;
  private lastMiss: WhackMoleRuntimeState['lastMiss'] = null;
  private nextSpawnMs = FIRST_MOLE_MS;
  private lastHole = -1;
  private lastCountdown = 0;
  private seq = 0;
  private dirty = false;
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    public readonly cueId: string,
    private config: WhackMoleCueSettings,
    private readonly callbacks: WhackMoleCallbacks,
    private readonly now: () => number = Date.now,
    autoStart = true
  ) {
    this.phaseStartedAt = now();
    this.phase = config.prepSec > 0 ? 'prep' : 'playing';
    if (autoStart) this.tickTimer = setInterval(() => this.tick(), TICK_MS);
  }

  public getRuntime(): WhackMoleRuntimeState {
    return {
      cueId: this.cueId,
      runId: this.runId,
      phase: this.phase,
      prepSec: this.config.prepSec,
      playSec: this.config.playSec,
      phaseElapsedMs: this.elapsed(),
      moles: this.moles.map((m) => ({ ...m })),
      whackedByOperator: this.whackedByOperator,
      whackedByBody: this.whackedByBody,
      missed: this.missed,
      lastMiss: this.lastMiss ? { ...this.lastMiss } : null,
    };
  }

  /** Live edit from the cue editor: takes effect for what comes next */
  public updateConfig(config: WhackMoleCueSettings): void {
    this.config = config;
  }

  /** Operator: skip the rest of the get-ready countdown */
  public startPlayNow(): void {
    if (this.phase === 'prep') this.beginPlay();
  }

  public endNow(): void {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.phaseStartedAt = this.now();
    this.moles = [];
    this.lastMiss = null;
    this.dirty = false;
    this.callbacks.onSfx('ding');
    this.callbacks.onPhaseChange();
  }

  /** Operator clicked a hole: hits the mole in it, or swings at nothing. Returns true on a hit. */
  public whackHole(hole: number): boolean {
    if (this.phase !== 'playing' || !isHole(hole)) return false;
    const elapsed = this.elapsed();
    const mole = this.moles.find((m) => m.hole === hole && m.result === 'up' && moleIsUp(m, elapsed, MOLE_WHACK_GRACE_MS));
    if (mole) {
      this.resolveWhack(mole, 'operator', elapsed);
      return true;
    }
    this.lastMiss = { hole, atMs: elapsed };
    this.dirty = true;
    return false;
  }

  /** The camera saw a foot on this mole. Returns true if it counted. */
  public stompMole(moleId: string): boolean {
    if (this.phase !== 'playing') return false;
    const elapsed = this.elapsed();
    const mole = this.moles.find((m) => m.id === moleId && m.result === 'up');
    if (!mole || !moleIsUp(mole, elapsed, MOLE_WHACK_GRACE_MS)) return false;
    this.resolveWhack(mole, 'body', elapsed);
    return true;
  }

  /** Operator: bring a mole up now (hole -1 = any free hole). Returns true if there was room. */
  public popMole(hole = -1): boolean {
    if (this.phase !== 'playing') return false;
    const free = this.freeHoles();
    const target = hole === -1 ? this.pickHole(free) : hole;
    if (target === null || !free.includes(target)) return false;
    this.addMole(target);
    this.dirty = false;
    this.callbacks.onUpdate(this.getRuntime());
    return true;
  }

  /** Exposed for tests (the timer calls it every TICK_MS) */
  public tick(): void {
    if (this.phase === 'ended') return;
    const elapsed = this.elapsed();

    if (this.phase === 'prep') {
      const left = Math.ceil(this.config.prepSec - elapsed / 1000);
      if (left <= 0) {
        this.beginPlay();
      } else if (left <= 3 && left !== this.lastCountdown) {
        this.lastCountdown = left;
        this.callbacks.onSfx('vote_tick');
      }
      return;
    }

    const over = elapsed >= this.config.playSec * 1000;
    for (const mole of this.moles) {
      if (mole.result !== 'up') continue;
      if (over || !moleIsUp(mole, elapsed, MOLE_WHACK_GRACE_MS)) {
        mole.result = 'missed';
        mole.resolvedAtMs = elapsed;
        this.missed += 1;
        this.dirty = true;
      }
    }
    if (over) {
      this.endNow();
      return;
    }
    this.moles = this.moles.filter((m) => m.result === 'up' || elapsed <= holeFreeAt(m));

    const upCount = this.moles.filter((m) => m.result === 'up').length;
    const leftMs = this.config.playSec * 1000 - elapsed;
    // No new mole near the end: everyone gets the full minimum time to reach it
    if (upCount < this.config.maxMoles && elapsed >= this.nextSpawnMs && leftMs >= this.config.staySecMin * 1000) {
      const hole = this.pickHole(this.freeHoles());
      if (hole !== null) this.addMole(hole);
    }

    if (this.dirty) {
      this.dirty = false;
      this.callbacks.onUpdate(this.getRuntime());
    }
  }

  public dispose(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
  }

  private elapsed(): number {
    return Math.max(0, this.now() - this.phaseStartedAt);
  }

  private beginPlay(): void {
    this.phase = 'playing';
    this.phaseStartedAt = this.now();
    this.nextSpawnMs = FIRST_MOLE_MS;
    this.callbacks.onSfx('vote_start');
    this.callbacks.onPhaseChange();
  }

  private resolveWhack(mole: WhackMole, by: WhackSource, elapsed: number): void {
    mole.result = 'whacked';
    mole.resolvedAtMs = elapsed;
    mole.by = by;
    if (by === 'operator') this.whackedByOperator += 1;
    else this.whackedByBody += 1;
    this.nextSpawnMs = Math.max(this.nextSpawnMs, elapsed + this.config.spawnGapSec * 1000);
    this.callbacks.onSfx('bonk');
    this.callbacks.onUpdate(this.getRuntime());
  }

  private freeHoles(): number[] {
    const taken = new Set(this.moles.map((m) => m.hole));
    return Array.from({ length: MOLE_HOLE_COUNT }, (_, i) => i).filter((h) => !taken.has(h));
  }

  /** Random free hole, not the same one twice in a row when there is a choice */
  private pickHole(free: number[]): number | null {
    const choices = free.length > 1 ? free.filter((h) => h !== this.lastHole) : free;
    return choices.length > 0 ? choices[Math.floor(Math.random() * choices.length)] : null;
  }

  private addMole(hole: number): void {
    const elapsed = this.elapsed();
    const { staySecMin, staySecMax, playSec, spawnGapSec } = this.config;
    const stayMs = (staySecMin + Math.random() * (staySecMax - staySecMin)) * 1000;
    this.moles.push({
      id: `${this.runId}-${++this.seq}`,
      hole,
      upAtMs: elapsed,
      stayMs: Math.round(Math.max(0, Math.min(stayMs, playSec * 1000 - elapsed))),
      result: 'up',
    });
    this.lastHole = hole;
    this.nextSpawnMs = elapsed + spawnGapSec * 1000;
    this.dirty = true;
    this.callbacks.onSfx('pop');
  }
}

function isHole(hole: number): boolean {
  return Number.isInteger(hole) && hole >= 0 && hole < MOLE_HOLE_COUNT;
}

/** Its own time plus a last-moment hit animation (a phone may hit it after the stage did) */
function holeFreeAt(mole: WhackMole): number {
  return mole.upAtMs + mole.stayMs + MOLE_WHACK_GRACE_MS + MOLE_SQUASH_MS + MOLE_SINK_MS;
}
