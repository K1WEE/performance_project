import { describe, expect, it } from 'vitest';
import {
  createDefaultFollowConfig,
  isFollowObjectInFrame,
  shouldHideFollowWhenOutOfFrame,
} from '../shared/follow';

describe('follow frame visibility helpers', () => {
  it('defaults hideWhenOutOfFrame to true unless explicitly disabled', () => {
    const cfg = createDefaultFollowConfig();
    expect(shouldHideFollowWhenOutOfFrame(cfg)).toBe(true);
    expect(shouldHideFollowWhenOutOfFrame({ ...cfg, hideWhenOutOfFrame: undefined })).toBe(true);
    expect(shouldHideFollowWhenOutOfFrame({ ...cfg, hideWhenOutOfFrame: false })).toBe(false);
  });

  it('detects when a follow object fits cleanly inside all 4 frame edges', () => {
    // Center of screen with 22% width and 10% height -> comfortably inside
    expect(
      isFollowObjectInFrame({ x: 0.5, y: 0.5, widthNorm: 0.22, heightNorm: 0.1, margin: 0.01 })
    ).toBe(true);

    // Near left edge: left = 0.10 - 0.11 = -0.01 < 0.01 -> about to clip!
    expect(
      isFollowObjectInFrame({ x: 0.1, y: 0.5, widthNorm: 0.22, heightNorm: 0.1, margin: 0.01 })
    ).toBe(false);

    // Near right edge: right = 0.90 + 0.11 = 1.01 > 0.99 -> about to clip!
    expect(
      isFollowObjectInFrame({ x: 0.9, y: 0.5, widthNorm: 0.22, heightNorm: 0.1, margin: 0.01 })
    ).toBe(false);

    // Near top edge: top = 0.09 - 0.10 = -0.01 < 0.01 -> about to clip!
    expect(
      isFollowObjectInFrame({ x: 0.5, y: 0.09, widthNorm: 0.22, heightNorm: 0.1, margin: 0.01 })
    ).toBe(false);

    // Near bottom edge: bottom = 0.995 > 0.99 -> about to clip!
    expect(
      isFollowObjectInFrame({ x: 0.5, y: 0.995, widthNorm: 0.22, heightNorm: 0.1, margin: 0.01 })
    ).toBe(false);
  });
});
