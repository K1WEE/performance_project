import type { FishClickResult, FloorCatchTextStyle, FloorRiverLayout } from './types';

export const FLOOR_TEXT_FONT_MIN = 12;
export const FLOOR_TEXT_FONT_MAX = 160;

export const DEFAULT_FLOOR_TEXT: Record<FishClickResult, FloorCatchTextStyle> = {
  catch: { text: '+1 FISH!', color: '#fde047', fontSize: 32 },
  miss: { text: 'MISS!', color: '#f87171', fontSize: 32 },
};

/** The catch / miss text style with defaults filled in for anything not set */
export function resolveFloorText(
  layout: Pick<FloorRiverLayout, 'catchText' | 'missText'>,
  kind: FishClickResult
): FloorCatchTextStyle {
  const base = DEFAULT_FLOOR_TEXT[kind];
  const custom = kind === 'catch' ? layout.catchText : layout.missText;
  const size = Number(custom?.fontSize);
  return {
    // An empty string is a valid choice: show no text, keep the splash
    text: typeof custom?.text === 'string' ? custom.text : base.text,
    color: typeof custom?.color === 'string' && custom.color ? custom.color : base.color,
    fontSize: Number.isFinite(size)
      ? Math.max(FLOOR_TEXT_FONT_MIN, Math.min(FLOOR_TEXT_FONT_MAX, Math.round(size)))
      : base.fontSize,
  };
}
