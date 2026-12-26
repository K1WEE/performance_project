import { describe, expect, it } from 'vitest';
import { BLOOD_VARIANTS, paintBlood } from '../client/src/lib/bloodArt';

const W = 320;
const H = 180;

/** Share of pixels with blood inside a rectangle given in 0..1 */
function coverage(px: Uint8ClampedArray, x0: number, y0: number, x1: number, y1: number): number {
  let hit = 0;
  let total = 0;
  for (let y = Math.floor(y0 * H); y < y1 * H; y++) {
    for (let x = Math.floor(x0 * W); x < x1 * W; x++) {
      total++;
      if (px[(y * W + x) * 4 + 3] > 100) hit++;
    }
  }
  return hit / total;
}

describe('blood splatter', () => {
  it('covers every side but leaves the middle of the scene readable', () => {
    for (let v = 0; v < BLOOD_VARIANTS; v++) {
      const px = paintBlood(v, W, H);
      const sides = [
        coverage(px, 0, 0, 1, 0.12),
        coverage(px, 0, 0.88, 1, 1),
        coverage(px, 0, 0, 0.08, 1),
        coverage(px, 0.92, 0, 1, 1),
      ];
      for (const side of sides) expect(side).toBeGreaterThan(0.12);
      expect(coverage(px, 0.3, 0.3, 0.7, 0.7)).toBeLessThan(0.05);
    }
  });

  it('paints the same picture on every screen, and a different one per variant', () => {
    expect(paintBlood(1, W, H)).toEqual(paintBlood(1, W, H));
    expect(paintBlood(1, W, H)).not.toEqual(paintBlood(2, W, H));
  });
});
