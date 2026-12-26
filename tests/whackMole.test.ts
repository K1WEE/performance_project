import { describe, expect, it } from 'vitest';
import {
  MOLE_HOLE_COUNT,
  StompDetector,
  createDefaultWhackMoleConfig,
  moleHoleAt,
  moleHoleCenter,
  normalizeWhackMoleConfig,
  sanitizeShadows,
  stageHoleView,
} from '../shared/whackMole';
import { WhackMoleSession } from '../server/whackMole';
import { ShowEngine } from '../server/showEngine';
import { DEFAULT_SHOW_SCRIPT } from '../shared/defaultShow';
import { peopleOnFloor } from '../client/src/lib/moleTracking';
import { IDENTITY_CORNERS, computeHomography } from '../shared/homography';
import type { TrackerFrameResult } from '../client/src/lib/cameraTracker';
import type { Point, WhackMole, WhackMoleCueSettings } from '../shared/types';

function makeSession(patch: Partial<WhackMoleCueSettings> = {}) {
  let now = 1000;
  const sfx: string[] = [];
  const phases: string[] = [];
  const session: WhackMoleSession = new WhackMoleSession(
    'cue-mole',
    normalizeWhackMoleConfig({ ...createDefaultWhackMoleConfig(), ...patch }),
    { onUpdate: () => {}, onPhaseChange: () => phases.push(session.getRuntime().phase), onSfx: (s) => sfx.push(s) },
    () => now,
    false
  );
  const advance = (ms: number, each?: () => void) => {
    for (let t = 0; t < ms; t += 100) {
      now += 100;
      session.tick();
      each?.();
    }
  };
  const up = () => session.getRuntime().moles.filter((m) => m.result === 'up');
  return { session, sfx, phases, advance, up };
}

describe('normalizeWhackMoleConfig', () => {
  it('defaults to one minute: 30s to get ready, 30s to play, moles up 3-5s', () => {
    const c = normalizeWhackMoleConfig(undefined);
    expect([c.prepSec, c.playSec, c.staySecMin, c.staySecMax]).toEqual([30, 30, 3, 5]);
  });

  it('keeps ranges sane', () => {
    const c = normalizeWhackMoleConfig({ playSec: 5, staySecMin: 12, staySecMax: 1, maxMoles: 99 });
    expect(c.staySecMin).toBe(2.5);
    expect(c.staySecMax).toBeGreaterThanOrEqual(c.staySecMin);
    expect(c.maxMoles).toBe(MOLE_HOLE_COUNT);
  });
});

describe('holes', () => {
  it('finds each hole at its center and nothing in between', () => {
    for (let h = 0; h < MOLE_HOLE_COUNT; h++) expect(moleHoleAt(moleHoleCenter(h), 15)).toBe(h);
    expect(moleHoleAt({ x: 0.35, y: 0.59 }, 15)).toBeNull();
  });
});

describe('WhackMoleSession', () => {
  it('runs 30s of getting ready, then 30s of play, then ends', () => {
    const { session, phases, sfx, advance } = makeSession();
    advance(29_900);
    expect(session.getRuntime().phase).toBe('prep');
    expect(session.getRuntime().moles).toEqual([]);
    expect(sfx).toEqual(['vote_tick', 'vote_tick', 'vote_tick']);
    advance(100);
    expect(phases).toEqual(['playing']);
    advance(29_900);
    expect(session.getRuntime().phase).toBe('playing');
    advance(100);
    expect(phases).toEqual(['playing', 'ended']);
  });

  it('never has too many moles, two in one hole, or a mole that is up for less than the minimum', () => {
    const { session, advance, up } = makeSession({ prepSec: 0 });
    const seen = new Map<string, WhackMole>();
    advance(30_000, () => {
      expect(up().length).toBeLessThanOrEqual(2);
      const holes = session.getRuntime().moles.map((m) => m.hole);
      expect(new Set(holes).size).toBe(holes.length);
      for (const m of session.getRuntime().moles) seen.set(m.id, m);
    });
    expect(seen.size).toBeGreaterThan(8);
    for (const m of seen.values()) {
      expect(m.stayMs).toBeGreaterThanOrEqual(3000);
      expect(m.stayMs).toBeLessThanOrEqual(5000);
      expect(m.upAtMs + m.stayMs).toBeLessThanOrEqual(30_000);
    }
    expect(session.getRuntime().missed).toBe(seen.size);
  });

  it('counts Operator whacks and stomps separately, each mole once', () => {
    const { session, advance, up } = makeSession({ prepSec: 0 });
    advance(1500);
    const [a, b] = up();
    expect(session.whackHole(a.hole)).toBe(true);
    expect(session.whackHole(a.hole)).toBe(false);
    expect(session.stompMole(a.id)).toBe(false);
    expect(session.stompMole(b.id)).toBe(true);
    const rt = session.getRuntime();
    expect([rt.whackedByOperator, rt.whackedByBody, rt.missed]).toEqual([1, 1, 0]);
  });

  it('keeps a whacked mole in the list until its own time is over, so phones can still hit it', () => {
    const { session, advance, up } = makeSession({ prepSec: 0 });
    advance(400);
    const mole = up()[0];
    session.whackHole(mole.hole);
    advance(2500);
    expect(session.getRuntime().moles.some((m) => m.id === mole.id)).toBe(true);
    advance(4000);
    expect(session.getRuntime().moles.some((m) => m.id === mole.id)).toBe(false);
  });

  it('shows the hammer on an empty hole without scoring', () => {
    const { session, advance } = makeSession({ prepSec: 0 });
    advance(100);
    expect(session.whackHole(4)).toBe(false);
    expect(stageHoleView(session.getRuntime(), 4, 150).swing).not.toBeNull();
    expect(session.whackHole(9)).toBe(false);
    expect(session.whackHole(NaN)).toBe(false);
    expect(session.getRuntime().whackedByOperator).toBe(0);
  });

  it('lets the Operator call up a mole, but not into a taken hole or before the start', () => {
    const { session, up } = makeSession();
    expect(session.popMole(4)).toBe(false);
    session.startPlayNow();
    expect(session.popMole(4)).toBe(true);
    expect(session.popMole(4)).toBe(false);
    expect(up().map((m) => m.hole)).toEqual([4]);
  });
});

describe('StompDetector', () => {
  const config = { holeSizePercent: 15, hitPaddingPercent: 0 };
  const mole: WhackMole = { id: 'm1', hole: 4, upAtMs: 1000, stayMs: 3000, result: 'up' };
  const onHole = [moleHoleCenter(4)];

  it('reports a foot that rests on a mole, once', () => {
    const d = new StompDetector();
    expect(d.update(onHole, [mole], 1500, config)).toEqual([]);
    expect(d.update(onHole, [mole], 1600, config)).toEqual(['m1']);
    expect(d.update(onHole, [mole], 1700, config)).toEqual([]);
  });

  it('ignores feet elsewhere, a one-frame flicker, and moles that are not up yet', () => {
    const d = new StompDetector();
    expect(d.update([{ x: 0.35, y: 0.59 }], [mole], 1500, config)).toEqual([]);
    expect(d.update(onHole, [mole], 1530, config)).toEqual([]);
    expect(d.update([], [mole], 1560, config)).toEqual([]);
    expect(d.update(onHole, [mole], 1620, config)).toEqual([]);
    const early = new StompDetector();
    early.update(onHole, [mole], 500, config);
    expect(early.update(onHole, [mole], 1100, config)).toEqual([]);
  });
});

describe('peopleOnFloor', () => {
  // The floor fills the middle half of the camera picture
  const corners: [Point, Point, Point, Point] = [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 }, { x: 0.75, y: 0.75 }, { x: 0.25, y: 0.75 }];
  const H = computeHomography(corners, IDENTITY_CORNERS);
  const empty: TrackerFrameResult = { pointers: [], debugPoints: [], bodies: [], people: [], faces: [], arms: [] };
  const body = (feet: Array<{ x: number; y: number }>) => ({ box: { x: 0.45, y: 0.1, w: 0.1, h: 0.4 }, points: [], bones: [], feet });

  it('maps the feet of every person through the calibration and leaves out people off the floor', () => {
    const people = peopleOnFloor({ ...empty, bodies: [body([{ x: 0.5, y: 0.5 }, { x: 0.55, y: 0.5 }]), body([{ x: 0.02, y: 0.9 }])] }, H);
    expect(people).toEqual([{ feet: [{ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.5 }] }]);
  });

  it('falls back to the bottom of the body, or to the tracked point without a skeleton', () => {
    expect(peopleOnFloor({ ...empty, bodies: [body([])] }, H)).toEqual([{ feet: [{ x: 0.5, y: 0.5 }] }]);
    const pointers = [{ id: 'motion-blob', x: 0.2, y: 0.3, source: 'motion' as const }];
    expect(peopleOnFloor({ ...empty, pointers }, H)).toEqual([{ feet: [{ x: 0.2, y: 0.3 }] }]);
  });
});

describe('sanitizeShadows', () => {
  it('drops anything that is not a foot position', () => {
    expect(sanitizeShadows('x')).toEqual([]);
    expect(sanitizeShadows([null, { feet: [{ x: 'a', y: 1 }, null] }, { feet: [{ x: 0.5, y: 0.5, z: 1 }] }])).toEqual([
      { feet: [{ x: 0.5, y: 0.5 }] },
    ]);
  });
});

describe('ShowEngine with a whack-a-mole cue', () => {
  it('starts the game with the cue and drops it when leaving', () => {
    const script = structuredClone(DEFAULT_SHOW_SCRIPT);
    script.cues[1].mode = 'whackmole';
    const engine = new ShowEngine({ script });
    expect(engine.getState().whackMole).toBeNull();
    engine.goToCueByIndex(1);
    const runId = engine.getState().whackMole?.runId;
    expect(engine.getState().whackMole?.phase).toBe('prep');
    engine.moleStartNow();
    expect(engine.getState().whackMole?.phase).toBe('playing');
    expect(engine.moleStomp('other-run', ['x'])).toBe(0);
    engine.moleRestart();
    expect(engine.getState().whackMole?.runId).not.toBe(runId);
    engine.goToCueByIndex(0);
    expect(engine.getState().whackMole).toBeNull();
    engine.destroy();
  });
});
