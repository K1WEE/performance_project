import type { Point } from './types';

/**
 * Default identity corners: [Top-Left, Top-Right, Bottom-Right, Bottom-Left]
 */
export const IDENTITY_CORNERS: [Point, Point, Point, Point] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/**
 * Solve an N x N linear system Ax = b via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    // Find pivot
    let maxRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        maxRow = row;
      }
    }

    if (maxVal < 1e-10) {
      return null;
    }

    if (maxRow !== col) {
      const tmp = M[col];
      M[col] = M[maxRow];
      M[maxRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Computes a 3x3 projective homography matrix H (returned as 9-element row-major array)
 * mapping 4 source points -> 4 destination points.
 * Order: [Top-Left, Top-Right, Bottom-Right, Bottom-Left].
 */
export function computeHomography(
  src: readonly [Point, Point, Point, Point],
  dst: readonly [Point, Point, Point, Point]
): number[] {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;

    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const h = solveLinearSystem(A, b);
  if (!h || h.some((v) => !Number.isFinite(v))) {
    // Fallback to identity matrix
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }

  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

/**
 * Projects a single 2D point through a 3x3 homography matrix H.
 */
export function projectPoint(H: readonly number[], p: Point): Point {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  if (Math.abs(w) < 1e-9) {
    return { x: p.x, y: p.y };
  }
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) / w,
    y: (H[3] * p.x + H[4] * p.y + H[5]) / w,
  };
}

/**
 * Computes a CSS `matrix3d(...)` transform string that maps an element of size
 * (width x height) with `transform-origin: 0 0` onto the 4 normalized destination
 * corners (0..1 range) within its container.
 */
export function computeCssMatrix3d(
  width: number,
  height: number,
  dstNormalized: readonly [Point, Point, Point, Point]
): string {
  if (width <= 0 || height <= 0) {
    return 'matrix3d(1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1)';
  }

  const src: [Point, Point, Point, Point] = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];

  const dst: [Point, Point, Point, Point] = [
    { x: dstNormalized[0].x * width, y: dstNormalized[0].y * height },
    { x: dstNormalized[1].x * width, y: dstNormalized[1].y * height },
    { x: dstNormalized[2].x * width, y: dstNormalized[2].y * height },
    { x: dstNormalized[3].x * width, y: dstNormalized[3].y * height },
  ];

  const H = computeHomography(src, dst);

  // CSS matrix3d uses column-major 4x4 matrix:
  // [ H0  H1  0  H2 ]
  // [ H3  H4  0  H5 ]
  // [  0   0  1   0 ]
  // [ H6  H7  0  H8 ]
  const colMajor = [
    H[0], H[3], 0, H[6],
    H[1], H[4], 0, H[7],
    0,    0,    1, 0,
    H[2], H[5], 0, H[8],
  ];

  const formatted = colMajor.map((v) => (Math.abs(v) < 1e-10 ? '0' : v.toFixed(8)));
  return `matrix3d(${formatted.join(',')})`;
}

/**
 * Checks whether a point lies inside a convex/simple polygon using ray-casting.
 */
export function isPointInPolygon(p: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
