import { describe, expect, it } from 'vitest';
import {
  getBoxStyle,
  getStatBarStyle,
  hasAnyBoxStyle,
  patchBoxStyle,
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
});
