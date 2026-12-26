import { describe, expect, it } from 'vitest';
import { DEFAULT_FLOOR_TEXT, FLOOR_TEXT_FONT_MAX, resolveFloorText } from '../shared/fishing';

describe('floor catch / miss text', () => {
  it('falls back to the defaults', () => {
    expect(resolveFloorText({}, 'catch')).toEqual(DEFAULT_FLOOR_TEXT.catch);
    expect(resolveFloorText({}, 'miss')).toEqual(DEFAULT_FLOOR_TEXT.miss);
  });

  it('uses custom text, colour and clamped size per kind', () => {
    const layout = {
      catchText: { text: 'ได้ปลา!', color: '#22c55e', fontSize: 999 },
      missText: { fontSize: 48 },
    };
    expect(resolveFloorText(layout, 'catch')).toEqual({
      text: 'ได้ปลา!',
      color: '#22c55e',
      fontSize: FLOOR_TEXT_FONT_MAX,
    });
    expect(resolveFloorText(layout, 'miss')).toEqual({ ...DEFAULT_FLOOR_TEXT.miss, fontSize: 48 });
  });

  it('keeps an empty text (no floating text)', () => {
    expect(resolveFloorText({ catchText: { text: '' } }, 'catch').text).toBe('');
  });
});
