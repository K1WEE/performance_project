import type {
  Point,
  WhackMole,
  WhackMoleCueSettings,
  WhackMoleRuntimeState,
  WhackMoleShadow,
} from './types';

export const MOLE_HOLE_COUNT = 9;
/** Screen shape used to turn widths (% of screen width) into round hit areas */
export const MOLE_SCREEN_ASPECT = 16 / 9;
/** A mole pops up / goes back down this fast */
export const MOLE_RISE_MS = 260;
export const MOLE_SINK_MS = 260;
/** How long a whacked mole stays squashed before it sinks */
export const MOLE_SQUASH_MS = 420;
/** Hammer swing length */
export const MOLE_SWING_MS = 380;
/** A whack reported a little after the mole went down still counts (network / camera lag) */
export const MOLE_WHACK_GRACE_MS = 250;
/** A foot has to stay on the hole this long to count as a stomp (filters camera jitter) */
export const MOLE_STOMP_DWELL_MS = 70;

const HOLE_COLS_X = [0.2, 0.5, 0.8];
const HOLE_ROWS_Y = [0.32, 0.59, 0.86];

export function createDefaultWhackMoleConfig(): WhackMoleCueSettings {
  return {
    prepSec: 30,
    playSec: 30,
    staySecMin: 3,
    staySecMax: 5,
    maxMoles: 2,
    spawnGapSec: 0.6,
    title: 'ตีตุ่น!',
    backgroundSrc: '',
    moleSrc: '',
    moleHitSrc: '',
    holeSizePercent: 15,
    hitPaddingPercent: 0,
    showShadow: true,
    shadowSizePercent: 11,
    showWallPanel: true,
  };
}

const clampNum = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = v === null || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

/** Fill in anything missing (older saves, hand-edited JSON) and keep every value in range */
export function normalizeWhackMoleConfig(raw: Partial<WhackMoleCueSettings> | undefined): WhackMoleCueSettings {
  const d = createDefaultWhackMoleConfig();
  const c = raw ?? {};
  const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
  const playSec = Math.round(clampNum(c.playSec, 5, 300, d.playSec));
  // A mole never needs more than half the game, so at least one always fits
  const staySecMin = Math.min(playSec / 2, clampNum(c.staySecMin, 0.8, 15, d.staySecMin));
  return {
    prepSec: Math.round(clampNum(c.prepSec, 0, 300, d.prepSec)),
    playSec,
    staySecMin,
    staySecMax: Math.max(staySecMin, clampNum(c.staySecMax, 0.8, 15, d.staySecMax)),
    maxMoles: Math.round(clampNum(c.maxMoles, 1, MOLE_HOLE_COUNT, d.maxMoles)),
    spawnGapSec: clampNum(c.spawnGapSec, 0.1, 10, d.spawnGapSec),
    title: str(c.title, d.title).slice(0, 40),
    backgroundSrc: str(c.backgroundSrc, d.backgroundSrc),
    moleSrc: str(c.moleSrc, d.moleSrc),
    moleHitSrc: str(c.moleHitSrc, d.moleHitSrc),
    holeSizePercent: clampNum(c.holeSizePercent, 8, 17, d.holeSizePercent),
    hitPaddingPercent: clampNum(c.hitPaddingPercent, 0, 10, d.hitPaddingPercent),
    showShadow: c.showShadow !== false,
    shadowSizePercent: clampNum(c.shadowSizePercent, 4, 30, d.shadowSizePercent),
    showWallPanel: c.showWallPanel !== false,
  };
}

/** Center of a hole on the floor screen (0..1). Holes run left to right, top to bottom. */
export function moleHoleCenter(hole: number): Point {
  return { x: HOLE_COLS_X[hole % 3], y: HOLE_ROWS_Y[Math.floor(hole / 3)] };
}

/** The hole under a point on the floor screen (nearest one within reach), or null */
export function moleHoleAt(p: Point, holeSizePercent: number, hitPaddingPercent = 0): number | null {
  const radius = ((holeSizePercent / 2 + hitPaddingPercent) / 100) * MOLE_SCREEN_ASPECT;
  let best: number | null = null;
  let bestDist = radius;
  for (let hole = 0; hole < MOLE_HOLE_COUNT; hole++) {
    const c = moleHoleCenter(hole);
    // Screen-height units, so the hit area is round on a 16:9 screen
    const dist = Math.hypot((p.x - c.x) * MOLE_SCREEN_ASPECT, p.y - c.y);
    if (dist <= bestDist) {
      best = hole;
      bestDist = dist;
    }
  }
  return best;
}

/** What one hole looks like right now */
export interface MoleHoleView {
  /** 0 = hidden, 1 = fully up (overshoots a little while popping up) */
  rise: number;
  hit: boolean;
  /** Share of the mole's time that is left, 1 → 0 (0 when it is down or hit) */
  timeLeft: number;
  /** Hammer swing progress 0..1, null = no hammer */
  swing: number | null;
}

export const EMPTY_HOLE_VIEW: MoleHoleView = { rise: 0, hit: false, timeLeft: 0, swing: null };

function easeOutBack(t: number): number {
  const c = 1.70158;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
}

/** Look of one mole `elapsedMs` into the game. `hitAtMs` = when it was whacked, null = not whacked. */
export function moleView(
  mole: Pick<WhackMole, 'upAtMs' | 'stayMs'>,
  elapsedMs: number,
  hitAtMs: number | null
): Omit<MoleHoleView, 'swing'> {
  const t = elapsedMs - mole.upAtMs;
  if (t < 0) return { rise: 0, hit: false, timeLeft: 0 };
  if (hitAtMs !== null) {
    const sunk = (elapsedMs - hitAtMs - MOLE_SQUASH_MS) / MOLE_SINK_MS;
    return { rise: Math.max(0, Math.min(1, 1 - sunk)), hit: true, timeLeft: 0 };
  }
  if (t < MOLE_RISE_MS) return { rise: easeOutBack(t / MOLE_RISE_MS), hit: false, timeLeft: 1 };
  const rise = Math.max(0, Math.min(1, 1 - (t - mole.stayMs) / MOLE_SINK_MS));
  return { rise, hit: false, timeLeft: Math.max(0, 1 - t / mole.stayMs) };
}

/** Can this mole still be whacked at `elapsedMs`? */
export function moleIsUp(mole: Pick<WhackMole, 'upAtMs' | 'stayMs'>, elapsedMs: number, graceMs = 0): boolean {
  const t = elapsedMs - mole.upAtMs;
  return t >= 0 && t <= mole.stayMs + graceMs;
}

/** All nine holes as the stage shows them */
export function stageHoleView(runtime: WhackMoleRuntimeState | null, hole: number, elapsedMs: number): MoleHoleView {
  if (!runtime || runtime.phase !== 'playing') return EMPTY_HOLE_VIEW;
  let view: MoleHoleView = EMPTY_HOLE_VIEW;
  let swingAt: number | null = runtime.lastMiss?.hole === hole ? runtime.lastMiss.atMs : null;
  for (const mole of runtime.moles) {
    if (mole.hole !== hole) continue;
    const hitAt = mole.result === 'whacked' ? mole.resolvedAtMs ?? null : null;
    const v = moleView(mole, elapsedMs, hitAt);
    if (v.rise > view.rise) view = { ...v, swing: null };
    if (hitAt !== null && mole.by === 'operator' && (swingAt === null || hitAt > swingAt)) swingAt = hitAt;
  }
  if (swingAt === null) return view;
  const swing = (elapsedMs - swingAt) / MOLE_SWING_MS;
  return swing > 1 ? view : { ...view, swing: Math.max(0, swing) };
}

/**
 * Turns feet on the floor into stomps: a foot has to rest on a hole for a moment, and each mole is
 * only reported once.
 */
export class StompDetector {
  private onHoleSince = new Map<number, number>();
  private reported = new Set<string>();

  reset(): void {
    this.onHoleSince.clear();
    this.reported.clear();
  }

  /** Returns the ids of the moles that were just stomped. `elapsedMs` = time into the game. */
  update(
    feet: readonly Point[],
    moles: readonly WhackMole[],
    elapsedMs: number,
    config: Pick<WhackMoleCueSettings, 'holeSizePercent' | 'hitPaddingPercent'>
  ): string[] {
    const occupied = new Set<number>();
    for (const foot of feet) {
      const hole = moleHoleAt(foot, config.holeSizePercent, config.hitPaddingPercent);
      if (hole !== null) occupied.add(hole);
    }
    for (const hole of this.onHoleSince.keys()) if (!occupied.has(hole)) this.onHoleSince.delete(hole);
    for (const hole of occupied) if (!this.onHoleSince.has(hole)) this.onHoleSince.set(hole, elapsedMs);

    const stomped: string[] = [];
    for (const mole of moles) {
      if (mole.result !== 'up' || this.reported.has(mole.id)) continue;
      const since = this.onHoleSince.get(mole.hole);
      if (since === undefined || elapsedMs - since < MOLE_STOMP_DWELL_MS) continue;
      // Let it come all the way up first, so the audience sees what was stomped
      if (!moleIsUp(mole, elapsedMs) || elapsedMs - mole.upAtMs < MOLE_RISE_MS) continue;
      this.reported.add(mole.id);
      stomped.push(mole.id);
    }
    return stomped;
  }
}

/** Clean up shadow data that arrives over the network */
export function sanitizeShadows(raw: unknown): WhackMoleShadow[] {
  if (!Array.isArray(raw)) return [];
  const out: WhackMoleShadow[] = [];
  for (const person of raw.slice(0, 6)) {
    if (!Array.isArray(person?.feet)) continue;
    const feet = (person.feet as Array<Partial<Point> | null>)
      .slice(0, 2)
      .filter((p): p is Point => Number.isFinite(p?.x) && Number.isFinite(p?.y))
      .map((p) => ({ x: p.x, y: p.y }));
    if (feet.length > 0) out.push({ feet });
  }
  return out;
}
