import type {
  CampfireCueSettings,
  CampfireGesture,
  CampfirePhase,
  CampfireRuntimeState,
  Point,
} from './types';

/** Cooking stages of the fish: [0] raw ... [4] perfectly cooked (never burnt) */
export const CAMPFIRE_STAGE_COUNT = 5;
export const CAMPFIRE_STAGE_LABELS = ['ดิบ', 'เริ่มสุก', 'สุกครึ่งตัว', 'เกือบสุก', 'สุกพอดี'];
export const CAMPFIRE_MAX_WOOD = 8;
export const CAMPFIRE_MAX_BITES = 12;
export const CAMPFIRE_GRILL_SEC_MIN = 3;
export const CAMPFIRE_GRILL_SEC_MAX = 300;

/**
 * Tint used when a cooking stage has no image of its own: the nearest earlier image is shown with
 * the filter for the missing steps. The last step stays golden brown (brightness never below 0.8).
 */
export const CAMPFIRE_COOK_FILTERS = [
  'none',
  'sepia(0.3) saturate(1.15) brightness(0.97)',
  'sepia(0.55) saturate(1.35) brightness(0.93) hue-rotate(-6deg)',
  'sepia(0.75) saturate(1.55) brightness(0.88) hue-rotate(-10deg)',
  'sepia(0.9) saturate(1.75) brightness(0.84) hue-rotate(-12deg) contrast(1.05)',
];

export const CAMPFIRE_PHASE_ORDER: CampfirePhase[] = ['collect', 'fire', 'fish', 'grill', 'cooked', 'eating', 'done'];

export const CAMPFIRE_PHASE_LABELS: Record<CampfirePhase, string> = {
  collect: 'เก็บฟืน',
  fire: 'ไฟติด',
  fish: 'ปลาโผล่ — รอลากมาปิ้ง',
  grill: 'กำลังปิ้ง (นับถอยหลัง)',
  cooked: 'ปลาสุก — รอกิน',
  eating: 'กำลังกิน',
  done: 'กินหมด — เฟดออก',
};

export function createDefaultCampfireConfig(): CampfireCueSettings {
  return {
    display: 'wall',
    woodSrc: '',
    woodWidthPercent: 11,
    woodPositions: [
      { x: 0.1, y: 0.5 },
      { x: 0.9, y: 0.5 },
      { x: 0.2, y: 0.84 },
      { x: 0.8, y: 0.84 },
    ],
    pileX: 0.5,
    pileY: 0.84,
    pileWidthPercent: 10,
    fireSrc: '',
    fireX: 0.5,
    fireY: 0.7,
    fireWidthPercent: 13,
    fishStages: ['', '', '', '', ''],
    fishWidthPercent: 18,
    fishStartX: 0.84,
    fishStartY: 0.34,
    fishGrillX: 0.5,
    fishGrillY: 0.56,
    fishDelaySec: 2,
    grillSec: 15,
    biteCount: 5,
    swipeSensitivity: 5,
    showHints: true,
  };
}

const clampNum = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

const clampPoint = (p: Partial<Point> | undefined, fallback: Point): Point => ({
  x: clampNum(p?.x, 0, 1, fallback.x),
  y: clampNum(p?.y, 0, 1, fallback.y),
});

/** Fill in anything missing (older saves, hand-edited JSON) and keep every value in range */
export function normalizeCampfireConfig(raw: Partial<CampfireCueSettings> | undefined): CampfireCueSettings {
  const d = createDefaultCampfireConfig();
  const c = raw ?? {};
  const positions = Array.isArray(c.woodPositions) && c.woodPositions.length > 0 ? c.woodPositions : d.woodPositions;
  const stages = Array.from({ length: CAMPFIRE_STAGE_COUNT }, (_, i) =>
    typeof c.fishStages?.[i] === 'string' ? c.fishStages[i] : ''
  );
  return {
    display: c.display === 'floor' ? 'floor' : 'wall',
    woodSrc: typeof c.woodSrc === 'string' ? c.woodSrc : '',
    woodWidthPercent: clampNum(c.woodWidthPercent, 2, 50, d.woodWidthPercent),
    woodPositions: positions
      .slice(0, CAMPFIRE_MAX_WOOD)
      .map((p, i) => clampPoint(p, d.woodPositions[i % d.woodPositions.length])),
    pileX: clampNum(c.pileX, 0, 1, d.pileX),
    pileY: clampNum(c.pileY, 0, 1, d.pileY),
    pileWidthPercent: clampNum(c.pileWidthPercent, 2, 50, d.pileWidthPercent),
    fireSrc: typeof c.fireSrc === 'string' ? c.fireSrc : '',
    fireX: clampNum(c.fireX, 0, 1, d.fireX),
    fireY: clampNum(c.fireY, 0, 1, d.fireY),
    fireWidthPercent: clampNum(c.fireWidthPercent, 2, 60, d.fireWidthPercent),
    fishStages: stages,
    fishWidthPercent: clampNum(c.fishWidthPercent, 3, 60, d.fishWidthPercent),
    fishStartX: clampNum(c.fishStartX, 0, 1, d.fishStartX),
    fishStartY: clampNum(c.fishStartY, 0, 1, d.fishStartY),
    fishGrillX: clampNum(c.fishGrillX, 0, 1, d.fishGrillX),
    fishGrillY: clampNum(c.fishGrillY, 0, 1, d.fishGrillY),
    fishDelaySec: clampNum(c.fishDelaySec, 0, 30, d.fishDelaySec),
    grillSec: Math.round(clampNum(c.grillSec, CAMPFIRE_GRILL_SEC_MIN, CAMPFIRE_GRILL_SEC_MAX, d.grillSec)),
    biteCount: Math.round(clampNum(c.biteCount, 1, CAMPFIRE_MAX_BITES, d.biteCount)),
    swipeSensitivity: Math.round(clampNum(c.swipeSensitivity, 1, 10, d.swipeSensitivity)),
    showHints: c.showHints !== false,
  };
}

export function createCampfireRuntime(cueId: string, config: CampfireCueSettings): CampfireRuntimeState {
  return {
    cueId,
    phase: 'collect',
    woodCollected: 0,
    woodTotal: config.woodPositions.length,
    grillSec: config.grillSec,
    remainingSec: config.grillSec,
    cookStage: 0,
    bites: 0,
    biteTotal: config.biteCount,
  };
}

/**
 * Cooking stage for grill progress 0..1: the four in-between stages share the countdown evenly
 * and the last stage (cooked) arrives exactly when the countdown reaches 0.
 */
export function cookStageForProgress(progress: number): number {
  if (!Number.isFinite(progress) || progress <= 0) return 0;
  if (progress >= 1) return CAMPFIRE_STAGE_COUNT - 1;
  return Math.min(CAMPFIRE_STAGE_COUNT - 2, Math.floor(progress * (CAMPFIRE_STAGE_COUNT - 1)));
}

/** Image + tint for a cooking stage: its own image, else the nearest earlier one tinted for the missing steps */
export function resolveFishStage(
  stages: readonly string[],
  stage: number,
  builtinSrc: string
): { src: string; filter: string } {
  const target = Math.max(0, Math.min(CAMPFIRE_STAGE_COUNT - 1, Math.round(stage)));
  for (let j = target; j >= 0; j--) {
    if (stages[j]) return { src: stages[j], filter: CAMPFIRE_COOK_FILTERS[target - j] };
  }
  return { src: builtinSrc, filter: CAMPFIRE_COOK_FILTERS[target] };
}

/** Whether the camera gesture does anything in this phase */
export function campfireAcceptsGesture(phase: CampfirePhase, gesture: CampfireGesture): boolean {
  if (phase === 'collect' || phase === 'cooked' || phase === 'eating') return gesture === 'up';
  return phase === 'fish';
}

/** On-screen instruction for the audience / performer (null = nothing to say) */
export function campfireHint(state: CampfireRuntimeState): string | null {
  switch (state.phase) {
    case 'collect':
      return `กวาดมือขึ้นเร็วๆ เพื่อเก็บฟืน (${state.woodCollected}/${state.woodTotal})`;
    case 'fire':
      return 'ไฟติดแล้ว!';
    case 'fish':
      return 'กวาดมือ ลากปลามาปิ้งบนไฟ';
    case 'grill':
      return 'กำลังปิ้งปลา... รอให้สุก';
    case 'cooked':
      return 'ปลาสุกแล้ว! ขยับแขนเพื่อกินได้เลย';
    case 'eating':
      return `กินต่อเลย! (${state.bites}/${state.biteTotal} คำ)`;
    default:
      return null;
  }
}

/** Where a piece of wood sits inside the pile: offset (in its own size) and tilt, so logs cross like a campfire */
export function pileSlot(index: number): { dx: number; dy: number; rotateDeg: number } {
  const layer = Math.floor(index / 2);
  const side = index % 2 === 0 ? -1 : 1;
  const spread = [0.14, 0.06, 0.2, 0.02][layer % 4];
  return { dx: side * spread, dy: -layer * 0.32, rotateDeg: side * (24 + (layer % 2) * 8) };
}

export interface BiteCircle {
  x: number;
  y: number;
  r: number;
}

/**
 * Circles to cut out for bite `index` (0-based) of `total` on a w×h image, eating from right to left.
 * [0] is the bite itself; the rest are small tooth notches on its rim. Together, all `total` bites
 * are guaranteed to cover the whole image.
 */
export function biteShape(index: number, total: number, w: number, h: number): BiteCircle[] {
  const n = Math.max(1, Math.round(total));
  if (n === 1) return [{ x: w / 2, y: h / 2, r: (Math.hypot(w, h) / 2) * 1.02 }];
  const i = Math.max(0, Math.min(n - 1, index));
  const step = w / (n - 1);
  // Small, repeatable up/down wobble so the bites don't look machine-made
  const wobble = (((i * 37) % 7) / 6 - 0.5) * 0.24;
  const main = {
    x: w - i * step,
    y: h * (0.5 + wobble),
    r: Math.hypot(step / 2, h * 0.62) * 1.04,
  };
  if (i === n - 1) return [main];
  const toothR = main.r * 0.13;
  const teeth = [-0.9, -0.3, 0.3, 0.9].map((a) => ({
    x: main.x + Math.cos(Math.PI + a) * main.r * 0.98,
    y: main.y + Math.sin(Math.PI + a) * main.r * 0.98,
    r: toothR,
  }));
  return [main, ...teeth];
}

/** Arm keypoints of one person on the camera frame, 0..1 (already mirrored like the preview) */
export interface ArmPose {
  leftWrist?: Point;
  rightWrist?: Point;
  leftShoulder?: Point;
  rightShoulder?: Point;
  leftHip?: Point;
  rightHip?: Point;
}

export interface SwipeThresholds {
  /** Distance the wrist must travel, in torso lengths */
  minTravel: number;
  /** ...within this time */
  windowMs: number;
}

/** Sensitivity 1 (big fast sweep) .. 10 (small sweep) → travel/time thresholds */
export function swipeThresholds(sensitivity: number): SwipeThresholds {
  const s = Math.max(1, Math.min(10, Number.isFinite(sensitivity) ? sensitivity : 5));
  return { minTravel: 1.25 - 0.09 * s, windowMs: 350 + 25 * s };
}

/** Body size used to scale the thresholds, so near and far performers need the same motion */
export function bodyUnit(pose: ArmPose): number | null {
  const shoulders = [pose.leftShoulder, pose.rightShoulder].filter((p): p is Point => !!p);
  const hips = [pose.leftHip, pose.rightHip].filter((p): p is Point => !!p);
  if (shoulders.length > 0 && hips.length > 0) {
    const sy = shoulders.reduce((s, p) => s + p.y, 0) / shoulders.length;
    const sx = shoulders.reduce((s, p) => s + p.x, 0) / shoulders.length;
    const hy = hips.reduce((s, p) => s + p.y, 0) / hips.length;
    const hx = hips.reduce((s, p) => s + p.x, 0) / hips.length;
    const torso = Math.hypot(hx - sx, hy - sy);
    if (torso > 0.03) return torso;
  }
  if (pose.leftShoulder && pose.rightShoulder) {
    const width = Math.hypot(pose.leftShoulder.x - pose.rightShoulder.x, pose.leftShoulder.y - pose.rightShoulder.y);
    if (width > 0.02) return width * 1.4;
  }
  return null;
}

interface WristSample {
  t: number;
  x: number;
  y: number;
}

export interface SwipeEvent {
  gesture: CampfireGesture;
  hand: 'left' | 'right';
}

/**
 * Turns per-frame wrist positions into "fast sweep" events:
 * - up:   the wrist rises quickly and ends at about shoulder height or above
 * - side: the wrist moves quickly sideways
 * One sweep gives one event (a short cooldown follows, and both arms together count once).
 */
export class ArmSwipeDetector {
  private history: Record<'left' | 'right', WristSample[]> = { left: [], right: [] };
  private cooldownUntil = 0;

  constructor(private readonly cooldownMs = 650) {}

  public reset(): void {
    this.history = { left: [], right: [] };
    this.cooldownUntil = 0;
  }

  public update(pose: ArmPose | null, now: number, sensitivity: number): SwipeEvent | null {
    const unit = pose ? bodyUnit(pose) : null;
    if (!pose || unit === null) {
      this.history = { left: [], right: [] };
      return null;
    }
    if (now < this.cooldownUntil) {
      this.history = { left: [], right: [] };
      return null;
    }

    const { minTravel, windowMs } = swipeThresholds(sensitivity);
    const shoulderYs = [pose.leftShoulder, pose.rightShoulder].filter((p): p is Point => !!p).map((p) => p.y);
    const shoulderY = shoulderYs.length > 0 ? Math.min(...shoulderYs) : null;

    let found: SwipeEvent | null = null;
    for (const hand of ['left', 'right'] as const) {
      const wrist = hand === 'left' ? pose.leftWrist : pose.rightWrist;
      if (!wrist) {
        this.history[hand] = [];
        continue;
      }
      const samples = this.history[hand].filter((s) => now - s.t <= windowMs);
      samples.push({ t: now, x: wrist.x, y: wrist.y });
      this.history[hand] = samples;
      if (found) continue;

      for (const s of samples) {
        const rise = s.y - wrist.y; // camera y grows downward
        const dx = wrist.x - s.x;
        const endsHigh = shoulderY === null || wrist.y <= shoulderY + unit * 0.2;
        if (rise >= minTravel * unit && rise >= Math.abs(dx) * 0.8 && endsHigh) {
          found = { gesture: 'up', hand };
          break;
        }
        if (Math.abs(dx) >= minTravel * unit * 1.1 && Math.abs(dx) >= Math.abs(rise) * 1.5) {
          found = { gesture: 'side', hand };
          break;
        }
      }
    }

    if (found) {
      this.cooldownUntil = now + this.cooldownMs;
      this.history = { left: [], right: [] };
    }
    return found;
  }
}
