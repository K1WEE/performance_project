import type {
  CueBoxStyles,
  SceneCue,
  StatBarStyle,
  StatKey,
  WallBoxKey,
  WallBoxStyle,
} from './types';

export const WALL_BOX_META: Array<{ key: WallBoxKey; label: string; hint: string }> = [
  { key: 'telemetry', label: 'กล่องค่าสถานะ (ซ้ายบน)', hint: 'HP / Water / Hunger' },
  { key: 'clock', label: 'กล่อง Day + เวลา (ขวาบน)', hint: 'รวมหลอดสารหนู' },
  { key: 'qrBadge', label: 'กล่อง QR เล็ก (ขวาบน)', hint: 'แสดงเมื่อเปิด QR มุมจอ' },
  { key: 'vote', label: 'กล่องผลโหวต (กลางจอ)', hint: 'ซ่อนแล้วมือถือยังโหวตได้' },
  { key: 'banner', label: 'กล่องข้อความ (ล่าง)', hint: 'Headline / Subtitle' },
];

export const STAT_BAR_META: Array<{ key: StatKey; label: string }> = [
  { key: 'hp', label: 'HP' },
  { key: 'water', label: 'Water' },
  { key: 'hunger', label: 'Hunger' },
  { key: 'arsenic', label: 'สารหนู (Arsenic)' },
];

export function getBoxStyle(cue: Pick<SceneCue, 'boxStyles'>, key: WallBoxKey): WallBoxStyle {
  return cue.boxStyles?.boxes?.[key] ?? {};
}

export function getStatBarStyle(cue: Pick<SceneCue, 'boxStyles'>, key: StatKey): StatBarStyle {
  return cue.boxStyles?.statBars?.[key] ?? {};
}

export const BOX_SCALE_MIN = 0.5;
export const BOX_SCALE_MAX = 2;

/** The box size multiplier, clamped; 1 when not set */
export function resolveBoxScale(style: WallBoxStyle): number {
  const s = Number(style.scale);
  if (!Number.isFinite(s) || s <= 0) return 1;
  return Math.max(BOX_SCALE_MIN, Math.min(BOX_SCALE_MAX, s));
}

/** Value to store for a chosen size: undefined for the normal size so saved scripts stay small */
export function normalizeBoxScale(scale: number | undefined): number | undefined {
  if (scale === undefined || !Number.isFinite(scale)) return undefined;
  const clamped = Math.max(BOX_SCALE_MIN, Math.min(BOX_SCALE_MAX, Math.round(scale * 100) / 100));
  return Math.abs(clamped - 1) < 0.001 ? undefined : clamped;
}

/** Light text by default on a framed box (frames are usually dark art), dark text on the plain panel */
export function resolveTextTone(style: WallBoxStyle): 'dark' | 'light' {
  return style.textTone ?? (style.frameSrc ? 'light' : 'dark');
}

/** Drops empty values so saved scripts stay small and "no setting" stays undefined */
function compact<T extends object>(obj: T): T | undefined {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === '' || v === false) continue;
    out[k] = v;
  }
  return Object.keys(out).length > 0 ? (out as T) : undefined;
}

export function patchBoxStyle(
  styles: CueBoxStyles | undefined,
  key: WallBoxKey,
  patch: Partial<WallBoxStyle>
): CueBoxStyles {
  const boxes = { ...(styles?.boxes ?? {}) };
  const next = compact({ ...(boxes[key] ?? {}), ...patch });
  if (next) boxes[key] = next;
  else delete boxes[key];
  return { ...styles, boxes };
}

export function patchStatBarStyle(
  styles: CueBoxStyles | undefined,
  key: StatKey,
  patch: Partial<StatBarStyle>
): CueBoxStyles {
  const statBars = { ...(styles?.statBars ?? {}) };
  const next = compact({ ...(statBars[key] ?? {}), ...patch });
  if (next) statBars[key] = next;
  else delete statBars[key];
  return { ...styles, statBars };
}

export function hasAnyBoxStyle(styles: CueBoxStyles | undefined): boolean {
  return Boolean(
    styles &&
      (Object.keys(styles.boxes ?? {}).length > 0 || Object.keys(styles.statBars ?? {}).length > 0)
  );
}
