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
    objects: [0, 1, 2].map((i) => createFollowObject(i, 3)),
  };
}

export function isFollowObjectVisible(
  obj: FollowObject,
  overrides: Record<string, boolean> | undefined
): boolean {
  return overrides?.[obj.id] ?? obj.visibleOnEnter;
}
