import { describe, expect, it } from 'vitest';
import {
  getBoxStyle,
  getStatBarStyle,
  hasAnyBoxStyle,
  normalizeBoxScale,
  patchBoxStyle,
  resolveBoxScale,
  patchStatBarStyle,
  resolveTextTone,
} from '../shared/boxStyles';

describe('box styles', () => {
  it('returns empty styles for cues without settings', () => {
    expect(getBoxStyle({}, 'telemetry')).toEqual({});
    expect(getStatBarStyle({ boxStyles: {} }, 'hp')).toEqual({});
    expect(hasAnyBoxStyle(undefined)).toBe(false);
  });

  it('patches a box and drops cleared values', () => {
    let styles = patchBoxStyle(undefined, 'vote', { frameSrc: '/media/frame.png' });
    expect(styles.boxes?.vote).toEqual({ frameSrc: '/media/frame.png' });

    styles = patchBoxStyle(styles, 'vote', { hidden: true });
    expect(styles.boxes?.vote).toEqual({ frameSrc: '/media/frame.png', hidden: true });

    styles = patchBoxStyle(styles, 'vote', { hidden: false, frameSrc: undefined });
    expect(styles.boxes?.vote).toBeUndefined();
    expect(hasAnyBoxStyle(styles)).toBe(false);
  });

  it('patches stat bars independently of boxes', () => {
    let styles = patchBoxStyle(undefined, 'clock', { hidden: true });
    styles = patchStatBarStyle(styles, 'arsenic', { fillSrc: '/media/bar.png' });
    expect(styles.boxes?.clock).toEqual({ hidden: true });
    expect(getStatBarStyle({ boxStyles: styles }, 'arsenic').fillSrc).toBe('/media/bar.png');
    expect(hasAnyBoxStyle(styles)).toBe(true);
  });

  it('uses light text on frames unless set', () => {
    expect(resolveTextTone({})).toBe('dark');
    expect(resolveTextTone({ frameSrc: '/media/f.png' })).toBe('light');
    expect(resolveTextTone({ frameSrc: '/media/f.png', textTone: 'dark' })).toBe('dark');
  });

  it('resolves and stores box sizes', () => {
    expect(resolveBoxScale({})).toBe(1);
    expect(resolveBoxScale({ scale: 1.25 })).toBe(1.25);
    expect(resolveBoxScale({ scale: 9 })).toBe(2);
    expect(resolveBoxScale({ scale: 0.1 })).toBe(0.5);
    expect(resolveBoxScale({ scale: Number.NaN })).toBe(1);

    expect(normalizeBoxScale(1)).toBeUndefined();
    expect(normalizeBoxScale(undefined)).toBeUndefined();
    expect(normalizeBoxScale(1.234)).toBe(1.23);
    expect(normalizeBoxScale(3)).toBe(2);

    let styles = patchBoxStyle(undefined, 'telemetry', { scale: normalizeBoxScale(1.5) });
    expect(styles.boxes?.telemetry).toEqual({ scale: 1.5 });
    styles = patchBoxStyle(styles, 'telemetry', { scale: normalizeBoxScale(1) });
    expect(styles.boxes?.telemetry).toBeUndefined();
  });
});
