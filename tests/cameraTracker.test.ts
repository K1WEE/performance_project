import { describe, expect, it } from 'vitest';
import { estimateHeadTop, normalizeFaceBox, syncMl5VideoDimensions } from '../client/src/lib/cameraTracker';

describe('normalizeFaceBox', () => {
  const box = { originX: 64, originY: 48, width: 128, height: 96 };

  it('converts video pixels to 0..1 camera coords', () => {
    expect(normalizeFaceBox(box, 640, 480, false)).toEqual({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 });
  });

  it('mirrors the box like the mirrored camera preview', () => {
    const mirrored = normalizeFaceBox(box, 640, 480, true);
    expect(mirrored.x).toBeCloseTo(0.7);
    expect(mirrored.w).toBeCloseTo(0.2);
    expect(mirrored.y).toBeCloseTo(0.1);
  });
});

describe('estimateHeadTop', () => {
  it('puts the head top above the face keypoints', () => {
    const top = estimateHeadTop({
      nose: { x: 0.5, y: 0.3 },
      leftEar: { x: 0.45, y: 0.3 },
      rightEar: { x: 0.55, y: 0.3 },
    });
    expect(top).not.toBeNull();
    expect(top!.x).toBeCloseTo(0.5);
    expect(top!.y).toBeLessThan(0.3);
  });

  it('falls back to shoulders when the face is not visible', () => {
    const top = estimateHeadTop({
      leftShoulder: { x: 0.4, y: 0.5 },
      rightShoulder: { x: 0.6, y: 0.5 },
    });
    expect(top!.x).toBeCloseTo(0.5);
    expect(top!.y).toBeLessThan(0.5);
  });

  it('returns null with no usable keypoints', () => {
    expect(estimateHeadTop({})).toBeNull();
  });
});

describe('syncMl5VideoDimensions', () => {
  it('sets video.width and video.height from intrinsic videoWidth/videoHeight so ml5 does not zero keypoints', () => {
    const video = { videoWidth: 640, videoHeight: 480, width: 0, height: 0 };
    expect(syncMl5VideoDimensions(video)).toEqual({ vw: 640, vh: 480 });
    expect(video.width).toBe(640);
    expect(video.height).toBe(480);
  });
});
