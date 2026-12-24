/**
 * Blood splatter for the "hit" effect, painted once per variant and then only faded in and out.
 *
 * Drops are added up as a height field and cut at one level, so drops that touch run together like
 * liquid. The same field gives the thickness: the more blood in one place, the darker it is.
 */

/** Different pictures, so hits in a row do not look like the same stamp */
export const BLOOD_VARIANTS = 4;

/** Height at which a lone drop is cut to exactly its own radius (see `heightField`) */
const LEVEL = 0.371;
/** How far a drop's field reaches beyond its radius: this is what joins neighbours */
const REACH = 1.6;

interface Drop {
  /** Centre, in picture heights (x runs 0..aspect, y 0..1) */
  x: number;
  y: number;
  r: number;
  /** Length relative to width, along `angle` */
  stretch: number;
  angle: number;
}

/** Small seeded generator: the wall and the Operator monitor must paint the same picture */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `wet` is the fresh blood on top; `faint` is the thin, see-through smear behind it */
function layoutDrops(seed: number, aspect: number): { wet: Drop[]; faint: Drop[] } {
  const rand = seededRandom(seed * 7919 + 17);
  const between = (min: number, max: number) => min + rand() * (max - min);
  const wet: Drop[] = [];
  const faint: Drop[] = [];

  const splat = (into: Drop[], x: number, y: number, size: number) => {
    const inward = Math.atan2(0.5 - y, aspect / 2 - x);
    into.push({ x, y, r: size, stretch: between(1, 1.4), angle: between(0, Math.PI) });

    // Uneven body: many small lobes, so the outline is ragged instead of round
    const lobes = 9 + Math.floor(rand() * 9);
    for (let k = 0; k < lobes; k++) {
      const a = between(0, Math.PI * 2);
      const d = size * between(0.6, 1.25);
      into.push({
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d,
        r: size * between(0.1, 0.42),
        stretch: between(1, 2.2),
        angle: a,
      });
    }

    // Thin spikes shooting out, each ending in a droplet
    const spikes = 2 + Math.floor(rand() * 5);
    for (let k = 0; k < spikes; k++) {
      const a = inward + (rand() + rand() - 1) * 2.2;
      const reach = size * between(1.5, 2.6);
      const width = size * between(0.07, 0.14);
      for (let d = size * 0.7; d < reach; d += width * 1.1) {
        const thin = 1 - (0.65 * (d - size * 0.7)) / (reach - size * 0.7);
        into.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, r: width * thin, stretch: 1.6, angle: a });
      }
      const tip = reach + width * between(1, 4);
      into.push({ x: x + Math.cos(a) * tip, y: y + Math.sin(a) * tip, r: width * between(0.8, 1.5), stretch: 1.3, angle: a });
    }

    // Droplets thrown off towards the middle: smaller and longer the further they fly
    const thrown = 26 + Math.floor(rand() * 30);
    for (let k = 0; k < thrown; k++) {
      const a = inward + (rand() + rand() - 1) * 2.4;
      const fly = rand() ** 1.5;
      const d = size * (1.3 + fly * 5.5);
      into.push({
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d,
        r: size * (0.025 + rand() ** 3 * 0.2) * (1 - fly * 0.4),
        stretch: 1 + fly * between(0, 1.3),
        angle: a,
      });
    }
  };

  /** A spot on the border; `corner` 1 is right in a corner, 0 is the middle of a side */
  const borderSpot = (corner: number, inset: number): [number, number] => {
    const along = (corner * 0.5 + 0.5) * (rand() < 0.5 ? 1 : -1) * 0.5 + 0.5;
    const near = rand() < 0.5 ? inset : 1 - inset;
    return rand() < 0.58
      ? [along * aspect, near]
      : [near < 0.5 ? near : aspect - (1 - near), along];
  };

  // Heaviest in the corners, and sizes far apart: a few big hits among many small ones
  for (let corner = 0; corner < 4; corner++) {
    const cx = corner % 2 === 0 ? 0 : aspect;
    const cy = corner < 2 ? 0 : 1;
    const inX = cx === 0 ? 1 : -1;
    const inY = cy === 0 ? 1 : -1;
    const count = 3 + Math.floor(rand() * 3);
    for (let i = 0; i < count; i++) {
      const spread = rand() < 0.5 ? [0.34, 0.09] : [0.09, 0.3];
      splat(wet, cx + inX * rand() * spread[0], cy + inY * rand() * spread[1], between(0.018, 0.05));
    }
    splat(faint, cx + inX * between(0, 0.2), cy + inY * between(0, 0.16), between(0.07, 0.11));
  }
  for (let i = 0; i < 26; i++) {
    const [x, y] = borderSpot(rand() ** 0.8, between(-0.015, 0.075));
    splat(wet, x, y, 0.006 + rand() ** 2.2 * 0.034);
  }
  for (let i = 0; i < 16; i++) {
    const [x, y] = borderSpot(rand(), between(-0.02, 0.13));
    splat(faint, x, y, between(0.015, 0.06));
  }

  // Fine spray: dense at the border, almost nothing over the middle of the scene
  for (let i = 0; i < 5200; i++) {
    const x = between(0, aspect);
    const y = rand();
    const edge = Math.min(x, aspect - x, y, 1 - y);
    if (rand() > Math.exp(-edge * 10) + 0.012) continue;
    (rand() < 0.35 ? faint : wet).push({
      x,
      y,
      r: 0.0007 + rand() ** 7 * 0.0085,
      stretch: between(1, 1.5),
      angle: between(0, Math.PI),
    });
  }
  return { wet, faint };
}

/** Add the drops up as heights; cut at LEVEL, a lone drop comes out at exactly its own radius */
function heightField(drops: Drop[], width: number, height: number): Float32Array {
  const field = new Float32Array(width * height);
  for (const drop of drops) {
    // Never below about half a pixel, so the spray also survives on the small monitor
    const r = Math.max(drop.r * height, 0.5);
    const long = r * REACH * drop.stretch;
    const short = r * REACH;
    const cx = drop.x * height;
    const cy = drop.y * height;
    const cos = Math.cos(drop.angle);
    const sin = Math.sin(drop.angle);
    // Ragged outline: the border of a drop moves in and out as you go around it
    const wobble = Math.min(0.2, drop.r * 14);
    const phase = drop.x * 97 + drop.y * 61;

    const box = long * 1.25 + 1;
    const x0 = Math.max(0, Math.floor(cx - box));
    const x1 = Math.min(width - 1, Math.ceil(cx + box));
    const y0 = Math.max(0, Math.floor(cy - box));
    const y1 = Math.min(height - 1, Math.ceil(cy + box));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const u = (dx * cos + dy * sin) / long;
        const v = (dy * cos - dx * sin) / short;
        let d2 = u * u + v * v;
        if (d2 > 1.6) continue;
        if (wobble > 0.04) {
          const a = Math.atan2(v, u);
          d2 *=
            1 +
            wobble *
              (Math.sin(a * 3 + phase) + 0.7 * Math.sin(a * 7 + phase * 2.3) + 0.45 * Math.sin(a * 13 + phase * 4.1));
        }
        if (d2 < 1) field[y * width + x] += (1 - d2) * (1 - d2);
      }
    }
  }
  return field;
}

/** RGBA pixels of one splatter picture (not premultiplied) */
export function paintBlood(variant: number, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const { wet, faint } = layoutDrops(variant, width / height);
  const wetField = heightField(wet, width, height);
  const faintField = heightField(faint, width, height);

  /** Slope per pixel, which turns a height into a distance to the outline */
  const slopeAt = (field: Float32Array, x: number, y: number): number => {
    const i = y * width + x;
    const gx = (x < width - 1 ? field[i + 1] : field[i]) - (x > 0 ? field[i - 1] : field[i]);
    const gy = (y < height - 1 ? field[i + width] : field[i]) - (y > 0 ? field[i - width] : field[i]);
    return Math.max(Math.hypot(gx, gy) / 2, 0.004);
  };

  const px = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const w = wetField[i];
      const f = faintField[i];
      if (w < LEVEL * 0.3 && f < LEVEL * 0.3) continue;

      let wetAlpha = 0;
      let dark = 0;
      if (w >= LEVEL * 0.3) {
        const inside = (w - LEVEL) / slopeAt(wetField, x, y);
        // Blood lies flat: a slow drift in thickness, and a thin darker line where it dries at the rim
        const u = x / height;
        const v = y / height;
        const drift = 0.5 + 0.25 * (Math.sin(u * 31 + v * 17 + variant) + Math.sin(v * 43 - u * 23));
        const thick = 1 - Math.exp(-Math.max(0, w - LEVEL) * 0.55);
        const rim = Math.max(0, 1 - Math.abs(inside - height * 0.0016) / (height * 0.0022));
        dark = Math.min(1, thick * (0.35 + 0.5 * drift) + rim * 0.28);
        wetAlpha = Math.min(1, Math.max(0, inside + 0.5)) * (0.74 + 0.2 * thick);
      }
      const faintAlpha =
        f < LEVEL * 0.3 ? 0 : Math.min(1, Math.max(0, (f - LEVEL) / slopeAt(faintField, x, y) + 0.5)) * 0.4;

      const alpha = wetAlpha + faintAlpha * (1 - wetAlpha);
      if (alpha === 0) continue;
      const share = wetAlpha / alpha;
      px[i * 4] = (188 - 92 * dark) * share + 176 * (1 - share);
      px[i * 4 + 1] = (10 - 8 * dark) * share + 12 * (1 - share);
      px[i * 4 + 2] = (18 - 11 * dark) * share + 22 * (1 - share);
      px[i * 4 + 3] = 255 * alpha;
    }
  }
  return px;
}

const cache = new Map<string, HTMLCanvasElement>();

/** Painted once, then reused: painting takes up to a third of a second, too slow on the hit itself */
export function getBloodPicture(variant: number, width: number, height: number): HTMLCanvasElement {
  const key = `${variant}-${width}x${height}`;
  let canvas = cache.get(key);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')?.putImageData(new ImageData(paintBlood(variant, width, height), width, height), 0, 0);
    cache.set(key, canvas);
  }
  return canvas;
}
