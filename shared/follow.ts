import type { FollowCueSettings, FollowObject } from './types';

/** Placeholder colors for objects that have no image yet (by order) */
export const FOLLOW_PLACEHOLDER_COLORS = ['#7c3aed', '#0284c7', '#059669', '#ea580c', '#db2777', '#ca8a04'];

/** Most people a single follow cue can track at once */
export const MAX_FOLLOW_OBJECTS = 6;

export function createFollowObject(index: number, total = index + 1): FollowObject {
  return {
    id: `follow-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: `ตัวละคร ${index + 1}`,
    src: '',
    homeX: (index + 1) / (total + 1),
    homeY: 0.3,
    widthPercent: 12,
    offsetY: -0.02,
    visibleOnEnter: true,
  };
}

export function createDefaultFollowConfig(): FollowCueSettings {
  return {
    display: 'wall',
    followStyle: 'attach',
    hideWhenOutOfFrame: true,
    objects: [0, 1, 2].map((i) => createFollowObject(i, 3)),
  };
}

export function isFollowObjectVisible(
  obj: FollowObject,
  overrides: Record<string, boolean> | undefined
): boolean {
  return overrides?.[obj.id] ?? obj.visibleOnEnter;
}

/** Auto-hide when untracked or nearing frame edges (enabled by default unless explicitly false). */
export function shouldHideFollowWhenOutOfFrame(config: FollowCueSettings | undefined): boolean {
  return config?.hideWhenOutOfFrame !== false;
}

/**
 * Checks whether a follow object anchored at bottom-center (x, y) fits completely inside the frame
 * with at least `margin` clearance on all 4 edges (prevents clipping as a person approaches the edge).
 */
export function isFollowObjectInFrame(params: {
  x: number;
  y: number;
  widthNorm: number;
  heightNorm: number;
  margin?: number;
}): boolean {
  const margin = params.margin ?? 0.01;
  const halfW = params.widthNorm / 2;
  const left = params.x - halfW;
  const right = params.x + halfW;
  const top = params.y - params.heightNorm;
  const bottom = params.y;
  return (
    left >= margin &&
    right <= 1 - margin &&
    top >= margin &&
    bottom <= 1 - margin
  );
}
