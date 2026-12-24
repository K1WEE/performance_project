import { useEffect, useState } from 'react';
import type { Point, WhackMoleRuntimeState, WhackMoleShadow } from '@shared/types';
import { projectPoint } from '@shared/homography';
import type { TrackerFrameResult } from './cameraTracker';

/** performance.now() at which the current phase of the current game started, as best we know it */
let anchor: { key: string; startAt: number } | null = null;

const phaseKey = (rt: WhackMoleRuntimeState) => `${rt.runId}:${rt.phase}`;

/** Called for every game state as it arrives, so every view on this page shares one clock */
export function noteMoleRuntime(rt: WhackMoleRuntimeState): void {
  const startAt = performance.now() - rt.phaseElapsedMs;
  const key = phaseKey(rt);
  if (anchor?.key === key && Math.abs(anchor.startAt - startAt) < 400) {
    // Network delay only ever makes the start look later: the earliest estimate is the best one
    anchor.startAt = Math.min(anchor.startAt, startAt);
  } else {
    anchor = { key, startAt };
  }
}

/** ms since the current phase started */
export function moleElapsed(rt: WhackMoleRuntimeState): number {
  return anchor?.key === phaseKey(rt) ? performance.now() - anchor.startAt : rt.phaseElapsedMs;
}

/** Whole seconds left in the current phase; re-renders only when the number changes */
export function useMoleSecondsLeft(rt: WhackMoleRuntimeState | null): number {
  const read = () => {
    if (!rt || rt.phase === 'ended') return 0;
    const total = rt.phase === 'prep' ? rt.prepSec : rt.playSec;
    return Math.max(0, Math.ceil(total - moleElapsed(rt) / 1000));
  };
  const [, setShown] = useState(read);
  useEffect(() => {
    setShown(read());
    const timer = window.setInterval(() => setShown(read()), 100);
    return () => window.clearInterval(timer);
  }, [rt]);
  return read();
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Where everyone stands on the floor screen. Feet lie on the calibrated floor plane, so they map
 * exactly; a body whose feet are out of sight falls back to the bottom of what is visible. Colour /
 * motion tracking (ceiling cameras) has no skeleton: the tracked point is where the person is.
 */
export function peopleOnFloor(result: TrackerFrameResult, H: readonly number[]): WhackMoleShadow[] {
  if (result.bodies.length === 0) {
    return result.pointers.map((p) => ({ feet: [{ x: round3(p.x), y: round3(p.y) }] }));
  }
  const people: WhackMoleShadow[] = [];
  for (const body of result.bodies) {
    const camFeet: Point[] =
      body.feet.length > 0 ? body.feet : [{ x: body.box.x + body.box.w / 2, y: body.box.y + body.box.h }];
    const feet = camFeet
      .map((p) => projectPoint(H, p))
      .filter((p) => p.x > -0.1 && p.x < 1.1 && p.y > -0.1 && p.y < 1.1)
      .map((p) => ({ x: round3(p.x), y: round3(p.y) }));
    if (feet.length > 0) people.push({ feet });
  }
  return people;
}
