import { describe, expect, it } from 'vitest';
import { PersonTracker } from '../shared/personTracker';

const FRAME_MS = 33;

/** Feed the same detections for `frames` frames, returning the last result and the new clock. */
function run(
  tracker: PersonTracker,
  detections: Array<{ x: number; y: number }>,
  frames: number,
  start: number,
  slots = 3
) {
  let now = start;
  let result = tracker.update(detections, now, slots);
  for (let i = 1; i < frames; i++) {
    now += FRAME_MS;
    result = tracker.update(detections, now, slots);
  }
  return { result, now: now + FRAME_MS };
}

const slotAt = (people: ReturnType<PersonTracker['update']>, x: number) =>
  people.find((p) => Math.abs(p.x - x) < 0.05)?.slot;

describe('PersonTracker', () => {
  it('gives objects in order of arrival, not screen position', () => {
    const tracker = new PersonTracker();
    // Person A enters on the right first, then B on the left, then C in the middle
    let t = run(tracker, [{ x: 0.8, y: 0.3 }], 5, 0);
    t = run(tracker, [{ x: 0.8, y: 0.3 }, { x: 0.2, y: 0.3 }], 5, t.now);
    t = run(tracker, [{ x: 0.8, y: 0.3 }, { x: 0.2, y: 0.3 }, { x: 0.5, y: 0.3 }], 5, t.now);

    expect(slotAt(t.result, 0.8)).toBe(0);
    expect(slotAt(t.result, 0.2)).toBe(1);
    expect(slotAt(t.result, 0.5)).toBe(2);
  });

  it('keeps each person on their object while they walk around', () => {
    const tracker = new PersonTracker();
    let t = run(tracker, [{ x: 0.2, y: 0.3 }], 5, 0);
    t = run(tracker, [{ x: 0.2, y: 0.3 }, { x: 0.8, y: 0.3 }], 5, t.now);

    // Walk toward each other in small steps
    let now = t.now;
    let result = t.result;
    for (let i = 1; i <= 10; i++) {
      result = tracker.update([{ x: 0.2 + i * 0.02, y: 0.3 }, { x: 0.8 - i * 0.02, y: 0.3 }], now, 3);
      now += FRAME_MS;
    }
    expect(slotAt(result, 0.4)).toBe(0);
    expect(slotAt(result, 0.6)).toBe(1);
  });

  it('holds a slot through a brief detection dropout', () => {
    const tracker = new PersonTracker({ lostAfterMs: 900 });
    let t = run(tracker, [{ x: 0.5, y: 0.3 }], 5, 0);
    const id = t.result[0].trackId;

    t = run(tracker, [], 10, t.now); // ~330ms with nobody detected
    expect(t.result).toHaveLength(1);
    expect(t.result[0].seenThisFrame).toBe(false);

    t = run(tracker, [{ x: 0.52, y: 0.3 }], 2, t.now);
    expect(t.result[0].trackId).toBe(id);
    expect(t.result[0].slot).toBe(0);
  });

  it('frees the slot when a person leaves and gives it to the next arrival', () => {
    const tracker = new PersonTracker({ lostAfterMs: 500 });
    let t = run(tracker, [{ x: 0.2, y: 0.3 }], 5, 0);
    t = run(tracker, [{ x: 0.2, y: 0.3 }, { x: 0.8, y: 0.3 }], 5, t.now);

    // First person leaves for good
    t = run(tracker, [{ x: 0.8, y: 0.3 }], 30, t.now);
    expect(t.result).toHaveLength(1);
    expect(slotAt(t.result, 0.8)).toBe(1);

    // A newcomer takes the freed first object
    t = run(tracker, [{ x: 0.8, y: 0.3 }, { x: 0.5, y: 0.3 }], 5, t.now);
    expect(slotAt(t.result, 0.5)).toBe(0);
    expect(slotAt(t.result, 0.8)).toBe(1);
  });

  it('ignores one-frame flickers and leaves extra people without an object', () => {
    const tracker = new PersonTracker({ confirmFrames: 3 });
    let t = run(tracker, [{ x: 0.5, y: 0.3 }], 1, 0, 1);
    expect(t.result).toHaveLength(0); // not confirmed yet

    t = run(tracker, [{ x: 0.5, y: 0.3 }], 4, t.now, 1);
    t = run(tracker, [{ x: 0.5, y: 0.3 }, { x: 0.1, y: 0.3 }], 5, t.now, 1);
    expect(slotAt(t.result, 0.5)).toBe(0);
    expect(slotAt(t.result, 0.1)).toBeNull();
  });

  it('after a reset, people already in frame are ordered left to right', () => {
    const tracker = new PersonTracker();
    let t = run(tracker, [{ x: 0.8, y: 0.3 }], 5, 0);
    t = run(tracker, [{ x: 0.8, y: 0.3 }, { x: 0.2, y: 0.3 }], 5, t.now);
    expect(slotAt(t.result, 0.8)).toBe(0);

    tracker.reset();
    t = run(tracker, [{ x: 0.8, y: 0.3 }, { x: 0.2, y: 0.3 }], 5, t.now);
    expect(slotAt(t.result, 0.2)).toBe(0);
    expect(slotAt(t.result, 0.8)).toBe(1);
  });
});
