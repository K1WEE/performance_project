import { describe, expect, it } from 'vitest';
import {
  computeCssMatrix3d,
  computeHomography,
  IDENTITY_CORNERS,
  isPointInPolygon,
  projectPoint,
} from '../shared/homography';
import type { Point } from '../shared/types';

describe('4-Point Homography & Perspective Warping', () => {
  it('maps a trapezoid camera ROI accurately back to unit floor square (0..1)', () => {
    const cameraTrapezoid: [Point, Point, Point, Point] = [
      { x: 0.2, y: 0.15 },
      { x: 0.8, y: 0.15 },
      { x: 0.95, y: 0.9 },
      { x: 0.05, y: 0.9 },
    ];

    const H = computeHomography(cameraTrapezoid, IDENTITY_CORNERS);

    for (let i = 0; i < 4; i++) {
      const mapped = projectPoint(H, cameraTrapezoid[i]);
      expect(mapped.x).toBeCloseTo(IDENTITY_CORNERS[i].x, 5);
      expect(mapped.y).toBeCloseTo(IDENTITY_CORNERS[i].y, 5);
    }

    // Center point of top edge should map to (0.5, 0)
    const topMid = projectPoint(H, { x: 0.5, y: 0.15 });
    expect(topMid.x).toBeCloseTo(0.5, 5);
    expect(topMid.y).toBeCloseTo(0, 5);
  });

  it('produces a valid finite CSS matrix3d string for warped projector corners', () => {
    const warped: [Point, Point, Point, Point] = [
      { x: 0.05, y: 0.02 },
      { x: 0.96, y: 0.04 },
      { x: 0.98, y: 0.97 },
      { x: 0.02, y: 0.95 },
    ];

    const css = computeCssMatrix3d(1920, 1080, warped);
    expect(css.startsWith('matrix3d(')).toBe(true);
    expect(css.endsWith(')')).toBe(true);
    expect(css.includes('NaN')).toBe(false);
    expect(css.includes('Infinity')).toBe(false);

    const values = css
      .slice('matrix3d('.length, -1)
      .split(',')
      .map(Number);
    expect(values).toHaveLength(16);
    expect(values.every(Number.isFinite)).toBe(true);
  });

  it('accurately tests polygon containment for camera ROI filtering', () => {
    const poly: Point[] = [
      { x: 0.2, y: 0.2 },
      { x: 0.8, y: 0.2 },
      { x: 0.8, y: 0.8 },
      { x: 0.2, y: 0.8 },
    ];
    expect(isPointInPolygon({ x: 0.5, y: 0.5 }, poly)).toBe(true);
    expect(isPointInPolygon({ x: 0.1, y: 0.5 }, poly)).toBe(false);
    expect(isPointInPolygon({ x: 0.9, y: 0.9 }, poly)).toBe(false);
  });
});
