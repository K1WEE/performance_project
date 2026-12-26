import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ArmSwipeDetector,
  CAMPFIRE_COOK_FILTERS,
  biteShape,
  cookStageForProgress,
  createDefaultCampfireConfig,
  normalizeCampfireConfig,
  resolveFishStage,
  type ArmPose,
} from '../shared/campfire';
import { ShowEngine } from '../server/showEngine';
import { DEFAULT_SHOW_SCRIPT } from '../shared/defaultShow';
import type { SceneCue, ShowScript } from '../shared/types';

/** Standing person: shoulders at y=0.3, hips at y=0.55 (torso = 0.25), right wrist where given */
const pose = (rightWrist?: { x: number; y: number }): ArmPose => ({
  leftShoulder: { x: 0.45, y: 0.3 },
  rightShoulder: { x: 0.55, y: 0.3 },
  leftHip: { x: 0.46, y: 0.55 },
  rightHip: { x: 0.54, y: 0.55 },
  leftWrist: { x: 0.42, y: 0.56 },
  rightWrist,
});

/** Feed the wrist path at 30fps, return every gesture seen */
function run(detector: ArmSwipeDetector, path: Array<{ x: number; y: number }>, sensitivity = 5, start = 0) {
  return path
    .map((p, i) => detector.update(pose(p), start + i * 33, sensitivity))
    .filter((e): e is NonNullable<typeof e> => e !== null);
}

const lerpPath = (from: { x: number; y: number }, to: { x: number; y: number }, frames: number) =>
  Array.from({ length: frames + 1 }, (_, i) => ({
    x: from.x + ((to.x - from.x) * i) / frames,
    y: from.y + ((to.y - from.y) * i) / frames,
  }));

describe('ArmSwipeDetector', () => {
  it('counts a fast sweep up to above the shoulder once', () => {
    const d = new ArmSwipeDetector();
    const events = run(d, lerpPath({ x: 0.6, y: 0.56 }, { x: 0.62, y: 0.12 }, 9)); // ~0.3s
    expect(events).toEqual([{ gesture: 'up', hand: 'right' }]);
  });

  it('ignores a slow raise of the same arm', () => {
    const d = new ArmSwipeDetector();
    expect(run(d, lerpPath({ x: 0.6, y: 0.56 }, { x: 0.62, y: 0.12 }, 60))).toEqual([]); // ~2s
  });

  it('ignores a fast move that stays low (below the shoulders)', () => {
    const d = new ArmSwipeDetector();
    expect(run(d, lerpPath({ x: 0.6, y: 0.75 }, { x: 0.6, y: 0.45 }, 6))).toEqual([]);
  });

  it('sees a fast sideways sweep', () => {
    const d = new ArmSwipeDetector();
    const events = run(d, lerpPath({ x: 0.85, y: 0.42 }, { x: 0.45, y: 0.4 }, 8));
    expect(events).toEqual([{ gesture: 'side', hand: 'right' }]);
  });

  it('a higher sensitivity accepts a smaller sweep', () => {
    const small = lerpPath({ x: 0.6, y: 0.4 }, { x: 0.6, y: 0.26 }, 6);
    expect(run(new ArmSwipeDetector(), small, 2)).toEqual([]);
    expect(run(new ArmSwipeDetector(), small, 10)).toHaveLength(1);
  });

  it('waits out the cooldown before the next sweep', () => {
    const d = new ArmSwipeDetector(650);
    const sweep = lerpPath({ x: 0.6, y: 0.56 }, { x: 0.62, y: 0.12 }, 9);
    expect(run(d, sweep, 5, 0)).toHaveLength(1); // counted at ~165ms → cooldown until ~815ms
    expect(run(d, sweep, 5, 400)).toHaveLength(0); // mostly inside the cooldown
    expect(run(d, sweep, 5, 1200)).toHaveLength(1);
  });

  it('does nothing without shoulders to size the body', () => {
    const d = new ArmSwipeDetector();
    expect(d.update({ rightWrist: { x: 0.5, y: 0.5 } }, 0, 5)).toBeNull();
  });
});

describe('cooking stages', () => {
  it('moves through 5 stages and is cooked exactly at the end', () => {
    expect([0, 0.24, 0.25, 0.5, 0.75, 0.99, 1].map(cookStageForProgress)).toEqual([0, 0, 1, 2, 3, 3, 4]);
  });

  it('uses each stage image, or tints the nearest earlier one', () => {
    const stages = ['/raw.png', '', '/half.png', '', ''];
    expect(resolveFishStage(stages, 0, 'b')).toEqual({ src: '/raw.png', filter: 'none' });
    expect(resolveFishStage(stages, 1, 'b')).toEqual({ src: '/raw.png', filter: CAMPFIRE_COOK_FILTERS[1] });
    expect(resolveFishStage(stages, 2, 'b')).toEqual({ src: '/half.png', filter: 'none' });
    expect(resolveFishStage(stages, 4, 'b')).toEqual({ src: '/half.png', filter: CAMPFIRE_COOK_FILTERS[2] });
    expect(resolveFishStage(['', '', '', '', ''], 4, 'builtin')).toEqual({
      src: 'builtin',
      filter: CAMPFIRE_COOK_FILTERS[4],
    });
  });

  it('never tints the fish dark enough to look burnt', () => {
    for (const f of CAMPFIRE_COOK_FILTERS) {
      const b = /brightness\(([\d.]+)\)/.exec(f);
      if (b) expect(Number(b[1])).toBeGreaterThanOrEqual(0.8);
    }
  });
});

describe('biteShape', () => {
  it.each([1, 2, 5, 12])('%i bites together cover the whole picture', (total) => {
    const w = 200;
    const h = 90;
    const circles = Array.from({ length: total }, (_, i) => biteShape(i, total, w, h)[0]);
    for (let x = 0; x <= w; x += 5) {
      for (let y = 0; y <= h; y += 5) {
        expect(circles.some((c) => Math.hypot(x - c.x, y - c.y) <= c.r)).toBe(true);
      }
    }
  });

  it('eats from one end: earlier bites leave the far side untouched', () => {
    const [first] = biteShape(0, 5, 200, 90);
    expect(Math.hypot(0 - first.x, 45 - first.y)).toBeGreaterThan(first.r);
  });
});

describe('normalizeCampfireConfig', () => {
  it('fills missing fields and clamps values', () => {
    const cfg = normalizeCampfireConfig({ grillSec: 9999, biteCount: 0, fishStages: ['/a.png'] });
    expect(cfg.grillSec).toBe(300);
    expect(cfg.biteCount).toBe(1);
    expect(cfg.fishStages).toEqual(['/a.png', '', '', '', '']);
    expect(cfg.woodPositions).toHaveLength(4);
  });
});

describe('ShowEngine campfire cue', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const campfireScript = (): ShowScript => {
    const base = structuredClone(DEFAULT_SHOW_SCRIPT);
    const cue: SceneCue = {
      ...structuredClone(base.cues[1]),
      id: 'cue-campfire',
      mode: 'campfire',
      voteConfig: undefined,
      campfireConfig: { ...createDefaultCampfireConfig(), grillSec: 10, fishDelaySec: 2, biteCount: 3 },
    };
    return { ...base, cues: [base.cues[0], cue] };
  };

  it('runs wood → fire → fish → grill → cooked → eaten', () => {
    const sfx: string[] = [];
    const engine = new ShowEngine({ script: campfireScript(), callbacks: { onSfxTrigger: (s) => sfx.push(s) } });
    engine.goToCueById('cue-campfire');
    expect(engine.getState().campfire).toMatchObject({ phase: 'collect', woodCollected: 0, woodTotal: 4 });

    // A sideways sweep doesn't collect wood
    expect(engine.handleCampfireGesture('side')).toBe(false);
    for (let i = 0; i < 4; i++) expect(engine.handleCampfireGesture('up')).toBe(true);
    expect(engine.getState().campfire?.phase).toBe('fire');

    // Gestures don't skip the wait for the fish
    expect(engine.handleCampfireGesture('up')).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(engine.getState().campfire?.phase).toBe('fish');

    expect(engine.handleCampfireGesture('side')).toBe(true);
    expect(engine.getState().campfire).toMatchObject({ phase: 'grill', remainingSec: 10, cookStage: 0 });

    vi.advanceTimersByTime(5100);
    expect(engine.getState().campfire).toMatchObject({ phase: 'grill', remainingSec: 5, cookStage: 2 });
    vi.advanceTimersByTime(5000);
    expect(engine.getState().campfire).toMatchObject({ phase: 'cooked', remainingSec: 0, cookStage: 4 });

    expect(engine.handleCampfireGesture('side')).toBe(false);
    engine.handleCampfireGesture('up');
    engine.handleCampfireGesture('up');
    expect(engine.getState().campfire).toMatchObject({ phase: 'eating', bites: 2 });
    engine.handleCampfireGesture('up');
    expect(engine.getState().campfire).toMatchObject({ phase: 'done', bites: 3 });
    expect(engine.handleCampfireGesture('up')).toBe(false);

    expect(sfx).toEqual(expect.arrayContaining(['whoosh', 'ignite', 'splash', 'sizzle', 'ding', 'bite']));
    engine.destroy();
  });

  it('lets the Operator step through by hand and start over', () => {
    const engine = new ShowEngine({ script: campfireScript() });
    engine.goToCueById('cue-campfire');
    for (let i = 0; i < 4; i++) engine.handleCampfireGesture('manual');
    engine.handleCampfireGesture('manual'); // fish now, no waiting
    engine.handleCampfireGesture('manual'); // onto the fire
    engine.handleCampfireGesture('manual'); // skip the countdown
    expect(engine.getState().campfire?.phase).toBe('cooked');
    engine.resetCampfire();
    expect(engine.getState().campfire).toMatchObject({ phase: 'collect', woodCollected: 0 });
    engine.destroy();
  });

  it('stops the countdown when the cue changes', () => {
    const engine = new ShowEngine({ script: campfireScript() });
    engine.goToCueById('cue-campfire');
    for (let i = 0; i < 6; i++) engine.handleCampfireGesture('manual');
    expect(engine.getState().campfire?.phase).toBe('grill');
    engine.goToCueByIndex(0);
    expect(engine.getState().campfire).toBeNull();
    vi.advanceTimersByTime(20000);
    expect(engine.getState().campfire).toBeNull();
    engine.destroy();
  });
});
