import { describe, expect, it } from 'vitest';
import {
  TapBucket,
  adDropPosition,
  adDropTouchesBody,
  createDefaultAdBreakConfig,
  normalizeAdBreakConfig,
} from '../shared/adBreak';
import { AdBreakSession } from '../server/adBreak';
import type { AdDrop } from '../shared/types';

function makeSession(patch: Partial<ReturnType<typeof createDefaultAdBreakConfig>> = {}) {
  let now = 1000;
  const drops: AdDrop[] = [];
  const caught: string[] = [];
  let phaseChanges = 0;
  const session = new AdBreakSession(
    'cue-ad',
    normalizeAdBreakConfig({ ...createDefaultAdBreakConfig(), idleDropEverySec: 0, ...patch }),
    {
      onDrops: (_runId, d) => drops.push(...d),
      onCaught: (_runId, id) => caught.push(id),
      onCounters: () => {},
      onPhaseChange: () => {
        phaseChanges += 1;
      },
      onSfx: () => {},
    },
    () => now,
    false
  );
  return {
    session,
    drops,
    caught,
    phaseChanges: () => phaseChanges,
    advance: (ms: number, stepMs = 100) => {
      for (let t = 0; t < ms; t += stepMs) {
        now += stepMs;
        session.tick();
      }
    },
  };
}

describe('normalizeAdBreakConfig', () => {
  it('fills defaults and clamps values', () => {
    const c = normalizeAdBreakConfig({ durationSec: 1, fallSecMin: 5, fallSecMax: 2, objects: [] });
    expect(c.durationSec).toBe(5);
    expect(c.fallSecMax).toBeGreaterThanOrEqual(c.fallSecMin);
    expect(c.objects.length).toBe(4);
  });

  it('keeps at most 8 objects', () => {
    const objects = Array.from({ length: 12 }, (_, i) => ({ id: `o${i}`, label: '', src: '', widthPercent: 8 }));
    expect(normalizeAdBreakConfig({ objects }).objects.length).toBe(8);
  });
});

describe('TapBucket', () => {
  it('allows a burst then a steady rate', () => {
    const b = new TapBucket(8, 6, 0);
    expect(b.take(100, 0)).toBe(8);
    expect(b.take(100, 0)).toBe(0);
    expect(b.take(100, 1000)).toBe(6);
  });
});

describe('adDropPosition', () => {
  it('starts above the screen and lands on the ground line', () => {
    const drop = { x: 0.5, fallMs: 2000 };
    expect(adDropPosition(drop, 0, 9, 0.9).y).toBeLessThan(0);
    const end = adDropPosition(drop, 2000, 9, 0.9);
    expect(end.landed).toBe(true);
    expect(end.y).toBeLessThan(0.9);
    expect(end.y).toBeGreaterThan(0.7);
  });
});

describe('adDropTouchesBody', () => {
  const body = { points: [{ x: 0.5, y: 0.3 }], bones: [[{ x: 0.5, y: 0.3 }, { x: 0.5, y: 0.8 }]] as [any, any][] };

  it('hits when the object overlaps an arm / body line', () => {
    expect(adDropTouchesBody({ x: 0.52, y: 0.5 }, 9, [body], 0)).toBe(true);
  });

  it('misses when the object is far away', () => {
    expect(adDropTouchesBody({ x: 0.9, y: 0.5 }, 9, [body], 0)).toBe(false);
    expect(adDropTouchesBody({ x: 0.9, y: 0.5 }, 9, [], 20)).toBe(false);
  });
});

describe('AdBreakSession', () => {
  it('caps taps from one phone that taps like mad', () => {
    const { session } = makeSession();
    let accepted = 0;
    for (let i = 0; i < 50; i++) accepted += session.addTaps('phone-1', { random: 20 });
    expect(accepted).toBe(8);
  });

  it('never releases more than maxDropsPerSec or maxOnScreen', () => {
    const { session, drops, advance } = makeSession({ maxDropsPerSec: 2, maxOnScreen: 3, fallSecMin: 10, fallSecMax: 10 });
    for (let i = 0; i < 30; i++) session.addTaps(`phone-${i}`, { random: 8 });
    advance(1000);
    expect(drops.length).toBeLessThanOrEqual(3);
    expect(session.activeCount).toBeLessThanOrEqual(3);
    expect(session.pendingCount).toBeLessThanOrEqual(40);
  });

  it('drops the object the phone picked', () => {
    const { session, drops, advance } = makeSession();
    session.addTaps('p', { byObject: { 2: 1 } });
    advance(200);
    expect(drops[0]?.objectIndex).toBe(2);
  });

  it('ignores object indexes that do not exist', () => {
    const { session } = makeSession();
    expect(session.addTaps('p', { byObject: { 99: 3, '-1': 2 } })).toBe(0);
  });

  it('counts catches once and misses after landing', () => {
    const { session, drops, caught, advance } = makeSession({ fallSecMin: 1, fallSecMax: 1 });
    session.forceDrop(2);
    expect(drops.length).toBe(2);
    expect(session.catchDrop(drops[0].id)).toBe(true);
    expect(session.catchDrop(drops[0].id)).toBe(false);
    expect(caught).toEqual([drops[0].id]);
    advance(2000);
    const rt = session.getRuntime();
    expect(rt.caught).toBe(1);
    expect(rt.missed).toBe(1);
    expect(session.catchDrop(drops[1].id)).toBe(false);
  });

  it('stops dropping once the ad has ended', () => {
    const { session, drops, advance, phaseChanges } = makeSession();
    session.endNow();
    expect(phaseChanges()).toBe(1);
    expect(session.getRuntime().phase).toBe('ended');
    expect(session.addTaps('p', { random: 5 })).toBe(0);
    session.forceDrop(3);
    advance(500);
    expect(drops.length).toBe(0);
  });
});
