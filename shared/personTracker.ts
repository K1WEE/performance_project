/**
 * Keeps a stable identity for each person seen by the camera across frames and
 * hands out object "slots" in order of arrival:
 *   1st person to enter -> slot 0, 2nd -> slot 1, ...
 * A person keeps their slot until they leave the frame; the freed slot then goes
 * to the next person who enters (lowest free slot first).
 */

export interface PersonDetection {
  /** Head-top position on the output screen, 0..1 */
  x: number;
  y: number;
  /** Position on the camera frame (for debug drawing), 0..1 */
  camX?: number;
  camY?: number;
}

export interface TrackedPerson {
  trackId: number;
  x: number;
  y: number;
  camX: number;
  camY: number;
  /** Index into the cue's follow objects, or null when every object is taken */
  slot: number | null;
  /** false while the person briefly drops out of detection (position is held) */
  seenThisFrame: boolean;
}

export interface PersonTrackerOptions {
  /** Max jump (normalized screen units) between frames still treated as the same person */
  maxMatchDistance: number;
  /** How long a person may go undetected before their slot is freed */
  lostAfterMs: number;
  /** Frames a new detection must persist before it gets a slot (filters flicker) */
  confirmFrames: number;
  /** 0..1, how much of each new detection is applied (lower = smoother) */
  smoothing: number;
}

interface Track {
  trackId: number;
  x: number;
  y: number;
  camX: number;
  camY: number;
  firstSeen: number;
  lastSeen: number;
  hits: number;
  slot: number | null;
}

const DEFAULT_OPTIONS: PersonTrackerOptions = {
  maxMatchDistance: 0.2,
  lostAfterMs: 900,
  confirmFrames: 3,
  smoothing: 0.6,
};

export class PersonTracker {
  private tracks: Track[] = [];
  private nextTrackId = 1;
  private readonly opts: PersonTrackerOptions;

  constructor(options?: Partial<PersonTrackerOptions>) {
    this.opts = { ...DEFAULT_OPTIONS, ...options };
  }

  public reset(): void {
    this.tracks = [];
  }

  public update(detections: PersonDetection[], now: number, slotCount: number): TrackedPerson[] {
    const matchedDetections = new Set<number>();
    const matchedTracks = new Set<number>();

    // Greedy nearest-pair matching: closest track/detection pairs are matched first
    const pairs: Array<{ t: number; d: number; dist: number }> = [];
    this.tracks.forEach((track, t) => {
      detections.forEach((det, d) => {
        const dist = Math.hypot(track.x - det.x, track.y - det.y);
        if (dist <= this.opts.maxMatchDistance) pairs.push({ t, d, dist });
      });
    });
    pairs.sort((a, b) => a.dist - b.dist);

    for (const { t, d } of pairs) {
      if (matchedTracks.has(t) || matchedDetections.has(d)) continue;
      matchedTracks.add(t);
      matchedDetections.add(d);
      const track = this.tracks[t];
      const det = detections[d];
      const a = this.opts.smoothing;
      track.x += (det.x - track.x) * a;
      track.y += (det.y - track.y) * a;
      track.camX = det.camX ?? track.camX;
      track.camY = det.camY ?? track.camY;
      track.lastSeen = now;
      track.hits += 1;
    }

    // Drop people who have been gone too long (frees their slot)
    this.tracks = this.tracks.filter((track) => now - track.lastSeen <= this.opts.lostAfterMs);

    detections.forEach((det, d) => {
      if (matchedDetections.has(d)) return;
      this.tracks.push({
        trackId: this.nextTrackId++,
        x: det.x,
        y: det.y,
        camX: det.camX ?? det.x,
        camY: det.camY ?? det.y,
        firstSeen: now,
        lastSeen: now,
        hits: 1,
        slot: null,
      });
    });

    this.assignSlots(now, slotCount);

    return this.tracks
      .filter((track) => track.hits >= this.opts.confirmFrames)
      .map((track) => ({
        trackId: track.trackId,
        x: track.x,
        y: track.y,
        camX: track.camX,
        camY: track.camY,
        slot: track.slot,
        seenThisFrame: track.lastSeen === now,
      }));
  }

  private assignSlots(now: number, slotCount: number): void {
    for (const track of this.tracks) {
      if (track.slot !== null && track.slot >= slotCount) track.slot = null;
    }
    const used = new Set(this.tracks.map((t) => t.slot).filter((s): s is number => s !== null));
    const freeSlots: number[] = [];
    for (let i = 0; i < slotCount; i++) {
      if (!used.has(i)) freeSlots.push(i);
    }
    if (freeSlots.length === 0) return;

    // Earliest arrival first; people confirmed together are ordered left -> right
    const waiting = this.tracks
      .filter((t) => t.slot === null && t.hits >= this.opts.confirmFrames && t.lastSeen === now)
      .sort((a, b) => a.firstSeen - b.firstSeen || a.x - b.x);

    for (const track of waiting) {
      const slot = freeSlots.shift();
      if (slot === undefined) break;
      track.slot = slot;
    }
  }
}
