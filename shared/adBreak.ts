import type { AdBreakCueSettings, AdDrop, AdDropObject, AdScreenBody, Point } from './types';

export const AD_MAX_OBJECTS = 8;
export const AD_DURATION_SEC_MIN = 5;
export const AD_DURATION_SEC_MAX = 600;
/** Screen shape used to turn widths (% of screen width) into round hit areas */
export const AD_SCREEN_ASPECT = 16 / 9;
/** Where a drop starts: its center this far above the top edge */
export const AD_DROP_START_Y = -0.12;
/** How long a landed (missed) object stays on the ground before it fades away */
export const AD_LANDED_LINGER_MS = 900;
/** A catch reported a little after landing still counts (network / camera lag) */
export const AD_CATCH_GRACE_MS = 350;

/** Placeholder colours for objects without an image */
export const AD_PLACEHOLDER_COLORS = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#eab308'];

/** Images shipped in server/data/media for a fresh ad cue */
const DEFAULT_OBJECTS: Array<Pick<AdDropObject, 'label' | 'src'>> = [
  { label: 'ปลากระป๋อง', src: '/media/ad-item-can.svg' },
  { label: 'บะหมี่ถ้วย', src: '/media/ad-item-noodle.svg' },
  { label: 'น้ำอัดลม', src: '/media/ad-item-soda.svg' },
  { label: 'เหรียญทอง', src: '/media/ad-item-coin.svg' },
];

export function createAdDropObject(index: number, preset?: Pick<AdDropObject, 'label' | 'src'>): AdDropObject {
  return {
    id: `ad-obj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    label: preset?.label ?? `ของชิ้นที่ ${index + 1}`,
    src: preset?.src ?? '',
    widthPercent: 9,
  };
}

export function createDefaultAdBreakConfig(): AdBreakCueSettings {
  return {
    display: 'wall',
    durationSec: 60,
    backgroundSrc: '/media/ad-bg.svg',
    objects: DEFAULT_OBJECTS.map((preset, i) => createAdDropObject(i, preset)),
    audiencePicksObject: true,
    fallSecMin: 2.6,
    fallSecMax: 4.2,
    maxOnScreen: 8,
    maxDropsPerSec: 3,
    idleDropEverySec: 4,
    groundY: 0.93,
    hitPaddingPercent: 2,
    showBodyOutline: false,
    showScore: true,
    closeGoesToNextCue: true,
    adLabel: 'โฆษณา',
  };
}

const clampNum = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

/** Fill in anything missing (older saves, hand-edited JSON) and keep every value in range */
export function normalizeAdBreakConfig(raw: Partial<AdBreakCueSettings> | undefined): AdBreakCueSettings {
  const d = createDefaultAdBreakConfig();
  const c = raw ?? {};
  const rawObjects = Array.isArray(c.objects) && c.objects.length > 0 ? c.objects : d.objects;
  const objects = rawObjects.slice(0, AD_MAX_OBJECTS).map((o, i) => ({
    id: typeof o?.id === 'string' && o.id ? o.id : `ad-obj-${i}`,
    label: typeof o?.label === 'string' ? o.label : `ของชิ้นที่ ${i + 1}`,
    src: typeof o?.src === 'string' ? o.src : '',
    widthPercent: clampNum(o?.widthPercent, 2, 40, 9),
  }));
  const fallSecMin = clampNum(c.fallSecMin, 0.6, 15, d.fallSecMin);
  const fallSecMax = Math.max(fallSecMin, clampNum(c.fallSecMax, 0.6, 15, d.fallSecMax));
  return {
    display: c.display === 'floor' ? 'floor' : 'wall',
    durationSec: Math.round(clampNum(c.durationSec, AD_DURATION_SEC_MIN, AD_DURATION_SEC_MAX, d.durationSec)),
    backgroundSrc: typeof c.backgroundSrc === 'string' ? c.backgroundSrc : d.backgroundSrc,
    objects,
    audiencePicksObject: c.audiencePicksObject !== false,
    fallSecMin,
    fallSecMax,
    maxOnScreen: Math.round(clampNum(c.maxOnScreen, 1, 40, d.maxOnScreen)),
    maxDropsPerSec: clampNum(c.maxDropsPerSec, 0.2, 20, d.maxDropsPerSec),
    idleDropEverySec: clampNum(c.idleDropEverySec, 0, 60, d.idleDropEverySec),
    groundY: clampNum(c.groundY, 0.3, 1, d.groundY),
    hitPaddingPercent: clampNum(c.hitPaddingPercent, 0, 15, d.hitPaddingPercent),
    showBodyOutline: c.showBodyOutline === true,
    showScore: c.showScore !== false,
    closeGoesToNextCue: c.closeGoesToNextCue !== false,
    adLabel: typeof c.adLabel === 'string' ? c.adLabel.slice(0, 40) : d.adLabel,
  };
}

/** Height of an object on screen (0..1 of screen height), treating it as roughly square */
export function adObjectHeightNorm(widthPercent: number): number {
  return (widthPercent / 100) * AD_SCREEN_ASPECT;
}

/** Fraction of the fall done (0..1, eased so it speeds up like gravity) */
export function adFallProgress(elapsedMs: number, fallMs: number): number {
  if (fallMs <= 0) return 1;
  const t = Math.max(0, Math.min(1, elapsedMs / fallMs));
  return 0.5 * t + 0.5 * t * t;
}

/**
 * Where a drop's center is `elapsedMs` after it started falling (not counting its delay).
 * `landed` once it reached the ground.
 */
export function adDropPosition(
  drop: Pick<AdDrop, 'x' | 'fallMs'>,
  elapsedMs: number,
  widthPercent: number,
  groundY: number
): { x: number; y: number; landed: boolean } {
  const endY = groundY - adObjectHeightNorm(widthPercent) / 2;
  const p = adFallProgress(elapsedMs, drop.fallMs);
  return { x: drop.x, y: AD_DROP_START_Y + (endY - AD_DROP_START_Y) * p, landed: elapsedMs >= drop.fallMs };
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Does an object centered at `center` (0..1 screen coords) touch any detected body?
 * Works in screen-height units so circles stay round on a 16:9 screen.
 */
export function adDropTouchesBody(
  center: Point,
  widthPercent: number,
  bodies: readonly AdScreenBody[],
  hitPaddingPercent: number
): boolean {
  const toUnits = (p: Point): Point => ({ x: p.x * AD_SCREEN_ASPECT, y: p.y });
  const c = toUnits(center);
  // 80% of the half-width: images usually have some empty space around them
  const radius = (widthPercent / 100) * AD_SCREEN_ASPECT * 0.4 + (hitPaddingPercent / 100) * AD_SCREEN_ASPECT;
  for (const body of bodies) {
    for (const [a, b] of body.bones) {
      if (distToSegment(c, toUnits(a), toUnits(b)) <= radius) return true;
    }
    for (const pt of body.points) {
      const u = toUnits(pt);
      if (Math.hypot(c.x - u.x, c.y - u.y) <= radius) return true;
    }
  }
  return false;
}

/**
 * Per-sender tap limiter (token bucket): a phone can burst a little, then is held to a steady rate.
 * Extra taps are simply not counted, so spam never piles up on the server.
 */
export class TapBucket {
  private tokens: number;
  private last: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSec: number,
    now: number
  ) {
    this.tokens = capacity;
    this.last = now;
  }

  /** Take up to `want` taps; returns how many were allowed */
  take(want: number, now: number): number {
    const elapsed = Math.max(0, now - this.last) / 1000;
    this.last = now;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSec);
    const allowed = Math.max(0, Math.min(Math.floor(this.tokens), Math.floor(want)));
    this.tokens -= allowed;
    return allowed;
  }
}

/** mm:ss for the ad timer */
export function formatAdTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
