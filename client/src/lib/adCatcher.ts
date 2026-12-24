import type { Socket } from 'socket.io-client';
import type { AdBreakCueSettings, AdDrop, AdScreenBody, Point } from '@shared/types';
import { AD_CATCH_GRACE_MS, adDropPosition, adDropTouchesBody } from '@shared/adBreak';
import { projectPoint } from '@shared/homography';
import type { TrackerBody } from './cameraTracker';

interface TrackedDrop {
  drop: AdDrop;
  /** performance.now() when it starts to fall */
  startAt: number;
  reported: boolean;
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Map camera-frame skeletons onto the screen through the calibration homography */
export function bodiesToScreen(bodies: readonly TrackerBody[], H: readonly number[]): AdScreenBody[] {
  const map = (p: Point): Point | null => {
    const q = projectPoint(H, p);
    return Number.isFinite(q.x) && Number.isFinite(q.y) ? { x: round3(q.x), y: round3(q.y) } : null;
  };
  return bodies.map((b) => ({
    points: b.points.map(map).filter((p): p is Point => p !== null),
    bones: b.bones
      .map(([a, c]) => [map(a), map(c)] as const)
      .filter((pair): pair is readonly [Point, Point] => pair[0] !== null && pair[1] !== null)
      .map(([a, c]) => [a, c] as [Point, Point]),
  }));
}

/**
 * Runs in the Operator camera loop during an ad break: follows the falling objects the server
 * sends and reports the ones that touch the performer's body (each one once).
 */
export class AdCatcher {
  private runId: string | null = null;
  private drops = new Map<string, TrackedDrop>();
  private socket: Socket | null = null;

  private onDrops = (payload: { runId: string; drops: AdDrop[] }) => {
    if (payload.runId !== this.runId) {
      this.runId = payload.runId;
      this.drops.clear();
    }
    const now = performance.now();
    for (const drop of payload.drops ?? []) {
      this.drops.set(drop.id, { drop, startAt: now + drop.delayMs, reported: false });
    }
  };

  private onCaught = (payload: { runId: string; dropId: string }) => {
    if (payload.runId === this.runId) this.drops.delete(payload.dropId);
  };

  attach(socket: Socket): () => void {
    this.socket = socket;
    socket.on('ad:drops', this.onDrops);
    socket.on('ad:caught', this.onCaught);
    return () => {
      socket.off('ad:drops', this.onDrops);
      socket.off('ad:caught', this.onCaught);
      this.socket = null;
    };
  }

  /** Check every falling object against the bodies; returns the ids that were just caught */
  update(screenBodies: readonly AdScreenBody[], config: AdBreakCueSettings, runId: string | null, now: number): string[] {
    // Drops of another run (just restarted) expire by themselves; never report them
    if (!runId || runId !== this.runId) return [];
    const caught: string[] = [];
    for (const [id, d] of this.drops) {
      const t = now - d.startAt;
      if (t > d.drop.fallMs + AD_CATCH_GRACE_MS) {
        this.drops.delete(id);
        continue;
      }
      if (t < 0 || d.reported || screenBodies.length === 0) continue;
      const obj = config.objects[d.drop.objectIndex] ?? config.objects[0];
      const widthPercent = obj?.widthPercent ?? 9;
      const pos = adDropPosition(d.drop, t, widthPercent, config.groundY);
      if (pos.y < 0) continue;
      if (adDropTouchesBody(pos, widthPercent, screenBodies, config.hitPaddingPercent)) {
        d.reported = true;
        caught.push(id);
      }
    }
    if (caught.length > 0) this.socket?.emit('ad:catch', { runId, dropIds: caught });
    return caught;
  }

  /** Falling objects right now (for drawing on the camera view) */
  activePositions(config: AdBreakCueSettings, now: number): Array<{ x: number; y: number }> {
    const out: Array<{ x: number; y: number }> = [];
    for (const d of this.drops.values()) {
      const t = now - d.startAt;
      if (t < 0 || d.reported) continue;
      const obj = config.objects[d.drop.objectIndex] ?? config.objects[0];
      out.push(adDropPosition(d.drop, t, obj?.widthPercent ?? 9, config.groundY));
    }
    return out;
  }
}
