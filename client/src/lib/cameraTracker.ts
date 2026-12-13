import type {
  CameraCalibrationConfig,
  Point,
  PoseTarget,
  TrackingMode,
  TrackingPointer,
} from '@shared/types';
import {
  computeHomography,
  IDENTITY_CORNERS,
  isPointInPolygon,
  projectPoint,
} from '@shared/homography';

export interface TrackerDebugPoint {
  id: string;
  camX: number; // 0..1 on camera frame (already mirrored if mirrorX)
  camY: number; // 0..1 on camera frame
  floorX: number; // 0..1 mapped to floor
  floorY: number; // 0..1 mapped to floor
  label: string;
}

export interface TrackerFrameResult {
  pointers: TrackingPointer[];
  debugPoints: TrackerDebugPoint[];
  skeletonPoints: Array<{ x: number; y: number }>;
  statusMessage?: string;
}

interface Ml5Keypoint {
  x: number;
  y: number;
  confidence?: number;
  score?: number;
  name?: string;
}

interface Ml5Pose {
  keypoints: Ml5Keypoint[];
}

interface Ml5BodyPoseModel {
  detect?: (
    input: HTMLVideoElement | HTMLCanvasElement,
    cb?: (results: Ml5Pose[]) => void
  ) => Promise<Ml5Pose[]> | void;
  detectStart?: (input: HTMLVideoElement, cb: (results: Ml5Pose[]) => void) => void;
  detectStop?: () => void;
}

interface MediaPipePoseLandmarker {
  detectForVideo: (
    video: HTMLVideoElement,
    timestampMs: number
  ) => {
    landmarks?: Array<Array<{ x: number; y: number; visibility?: number }>>;
  };
  close?: () => void;
}

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
    if (existing) {
      if (existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [255, 46, 99];
}

/**
 * 4-Mode Stage Camera Tracking Engine:
 * 1. ml5       -> ml5.js bodyPose (MoveNet)
 * 2. mediapipe -> @mediapipe/tasks-vision PoseLandmarker (100% offline local WASM + .task)
 * 3. color     -> RGB Color Blob centroid tracking (for colored prop / spear tip)
 * 4. motion    -> Frame-differencing centroid tracking (for overhead 90° camera)
 */
export class StageCameraTracker {
  private procCanvas: HTMLCanvasElement;
  private procCtx: CanvasRenderingContext2D;
  private prevFrame: Uint8ClampedArray | null = null;
  private smoothedMap = new Map<string, Point>();

  // MediaPipe Offline state
  private mpLandmarker: MediaPipePoseLandmarker | null = null;
  private mpLoading = false;
  private mpError: string | null = null;

  // ml5.js BodyPose state
  private ml5Model: Ml5BodyPoseModel | null = null;
  private ml5Loading = false;
  private ml5Error: string | null = null;
  private ml5LatestPoses: Ml5Pose[] = [];
  private ml5DetectBusy = false;

  private readonly procW = 320;
  private readonly procH = 240;

  constructor() {
    this.procCanvas = document.createElement('canvas');
    this.procCanvas.width = this.procW;
    this.procCanvas.height = this.procH;
    const ctx = this.procCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not initialize offscreen tracking canvas');
    }
    this.procCtx = ctx;
  }

  public async ensureModelReady(mode: TrackingMode): Promise<string> {
    if (mode === 'mediapipe') {
      if (this.mpLandmarker) return 'MediaPipe Offline พร้อมใช้งาน';
      if (this.mpLoading) return 'กำลังโหลด MediaPipe Pose (Offline)...';
      this.mpLoading = true;
      this.mpError = null;
      try {
        const vision = await import('@mediapipe/tasks-vision');
        const fileset = await vision.FilesetResolver.forVisionTasks('/mediapipe/wasm');
        const landmarker = await vision.PoseLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: '/mediapipe/pose_landmarker_lite.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
        this.mpLandmarker = landmarker as unknown as MediaPipePoseLandmarker;
        this.mpLoading = false;
        return 'MediaPipe Offline พร้อมใช้งาน';
      } catch (err) {
        // Retry with CPU delegate if GPU WebGL delegate unavailable
        try {
          const vision = await import('@mediapipe/tasks-vision');
          const fileset = await vision.FilesetResolver.forVisionTasks('/mediapipe/wasm');
          const landmarker = await vision.PoseLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: '/mediapipe/pose_landmarker_lite.task',
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numPoses: 1,
          });
          this.mpLandmarker = landmarker as unknown as MediaPipePoseLandmarker;
          this.mpLoading = false;
          return 'MediaPipe Offline (CPU) พร้อมใช้งาน';
        } catch (cpuErr) {
          this.mpLoading = false;
          this.mpError =
            cpuErr instanceof Error
              ? cpuErr.message
              : err instanceof Error
              ? err.message
              : 'โหลด MediaPipe ไม่สำเร็จ';
          return `MediaPipe Error: ${this.mpError}`;
        }
      }
    }

    if (mode === 'ml5') {
      if (this.ml5Model) return 'ml5.js BodyPose (MoveNet) พร้อมใช้งาน';
      if (this.ml5Loading) return 'กำลังโหลด ml5.js BodyPose (MoveNet)...';
      this.ml5Loading = true;
      this.ml5Error = null;
      try {
        const win = window as unknown as {
          ml5?: {
            bodyPose?: (
              modelName: string,
              options?: Record<string, unknown>
            ) => Promise<Ml5BodyPoseModel>;
          };
        };
        if (!win.ml5) {
          try {
            await loadScriptOnce('/ml5/ml5.min.js');
          } catch {
            // Fallback to CDN if local bundle wasn't downloaded yet
            await loadScriptOnce('https://unpkg.com/ml5@1/dist/ml5.min.js');
          }
        }
        const bodyPoseFn = win.ml5?.bodyPose;
        if (typeof bodyPoseFn !== 'function') {
          throw new Error('ไม่พบ ml5.bodyPose (โปรดรัน npm run setup:mediapipe)');
        }
        const model = await bodyPoseFn('MoveNet', {
          modelType: 'SINGLEPOSE_LIGHTNING',
          flipped: false,
        });
        this.ml5Model = model;
        this.ml5Loading = false;
        return 'ml5.js BodyPose (MoveNet) พร้อมใช้งาน';
      } catch (err) {
        this.ml5Loading = false;
        this.ml5Error = err instanceof Error ? err.message : 'โหลด ml5.js ไม่สำเร็จ';
        return `ml5.js Error: ${this.ml5Error}`;
      }
    }

    return mode === 'color' ? 'Color Blob Tracking พร้อมใช้งาน' : 'Motion Tracking พร้อมใช้งาน';
  }

  public getStatus(mode: TrackingMode): string {
    if (mode === 'mediapipe') {
      if (this.mpLandmarker) return 'MediaPipe Offline: Ready';
      if (this.mpLoading) return 'MediaPipe Offline: Loading...';
      if (this.mpError) return `MediaPipe Error: ${this.mpError}`;
      return 'MediaPipe Offline: Idle';
    }
    if (mode === 'ml5') {
      if (this.ml5Model) return 'ml5.js BodyPose: Ready';
      if (this.ml5Loading) return 'ml5.js BodyPose: Loading MoveNet...';
      if (this.ml5Error) return `ml5.js Error: ${this.ml5Error}`;
      return 'ml5.js BodyPose: Idle';
    }
    return mode === 'color' ? 'Color Blob: Active (30fps)' : 'Motion Diff: Active (30fps)';
  }

  public sampleColorAt(video: HTMLVideoElement, normX: number, normY: number, mirrorX: boolean): string {
    if (video.videoWidth === 0 || video.videoHeight === 0) return '#ff2e63';
    this.drawVideoToBuffer(video, mirrorX);
    const px = Math.max(0, Math.min(this.procW - 1, Math.round(normX * this.procW)));
    const py = Math.max(0, Math.min(this.procH - 1, Math.round(normY * this.procH)));
    const data = this.procCtx.getImageData(px, py, 1, 1).data;
    const toHex = (n: number) => n.toString(16).padStart(2, '0');
    return `#${toHex(data[0])}${toHex(data[1])}${toHex(data[2])}`;
  }

  public processFrame(
    video: HTMLVideoElement,
    config: CameraCalibrationConfig,
    timestampMs: number
  ): TrackerFrameResult {
    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return { pointers: [], debugPoints: [], skeletonPoints: [] };
    }

    const H = computeHomography(config.corners, IDENTITY_CORNERS);

    if (config.mode === 'mediapipe') {
      return this.processMediaPipe(video, config, H, timestampMs);
    }
    if (config.mode === 'ml5') {
      return this.processMl5(video, config, H);
    }
    if (config.mode === 'color') {
      return this.processColorBlob(video, config, H);
    }
    return this.processMotionDiff(video, config, H);
  }

  public reset(): void {
    this.prevFrame = null;
    this.smoothedMap.clear();
    this.ml5LatestPoses = [];
  }

  public dispose(): void {
    this.reset();
    try {
      this.mpLandmarker?.close?.();
    } catch {
      // ignore
    }
    this.mpLandmarker = null;
    this.ml5Model = null;
  }

  private drawVideoToBuffer(video: HTMLVideoElement, mirrorX: boolean): void {
    this.procCtx.save();
    if (mirrorX) {
      this.procCtx.translate(this.procW, 0);
      this.procCtx.scale(-1, 1);
    }
    this.procCtx.drawImage(video, 0, 0, this.procW, this.procH);
    this.procCtx.restore();
  }

  private mapAndSmooth(
    id: string,
    rawCamPt: Point,
    label: string,
    source: TrackingMode,
    corners: readonly Point[],
    H: readonly number[]
  ): { pointer: TrackingPointer; debug: TrackerDebugPoint } | null {
    if (!isPointInPolygon(rawCamPt, corners)) {
      return null;
    }
    const projected = projectPoint(H, rawCamPt);
    const clampedX = Math.max(0, Math.min(1, projected.x));
    const clampedY = Math.max(0, Math.min(1, projected.y));

    const prev = this.smoothedMap.get(id);
    const alpha = 0.42;
    const smoothX = prev ? prev.x + (clampedX - prev.x) * alpha : clampedX;
    const smoothY = prev ? prev.y + (clampedY - prev.y) * alpha : clampedY;
    this.smoothedMap.set(id, { x: smoothX, y: smoothY });

    return {
      pointer: { id, x: smoothX, y: smoothY, source, label },
      debug: { id, camX: rawCamPt.x, camY: rawCamPt.y, floorX: smoothX, floorY: smoothY, label },
    };
  }

  private processMediaPipe(
    video: HTMLVideoElement,
    config: CameraCalibrationConfig,
    H: readonly number[],
    timestampMs: number
  ): TrackerFrameResult {
    if (!this.mpLandmarker) {
      return {
        pointers: [],
        debugPoints: [],
        skeletonPoints: [],
        statusMessage: this.getStatus('mediapipe'),
      };
    }

    const result = this.mpLandmarker.detectForVideo(video, timestampMs);
    const pose = result.landmarks?.[0];
    if (!pose || pose.length < 29) {
      return { pointers: [], debugPoints: [], skeletonPoints: [] };
    }

    const toCam = (lm: { x: number; y: number }): Point => ({
      x: config.mirrorX ? 1 - lm.x : lm.x,
      y: lm.y,
    });

    const skeletonPoints = pose
      .filter((lm) => (lm.visibility ?? 1) > 0.35)
      .map((lm) => toCam(lm));

    const targets = this.selectMediaPipeTargets(pose, config.poseTarget, toCam);
    const pointers: TrackingPointer[] = [];
    const debugPoints: TrackerDebugPoint[] = [];

    for (const t of targets) {
      const mapped = this.mapAndSmooth(t.id, t.pt, t.label, 'mediapipe', config.corners, H);
      if (mapped) {
        pointers.push(mapped.pointer);
        debugPoints.push(mapped.debug);
      }
    }

    return { pointers, debugPoints, skeletonPoints };
  }

  private selectMediaPipeTargets(
    pose: Array<{ x: number; y: number; visibility?: number }>,
    poseTarget: PoseTarget,
    toCam: (lm: { x: number; y: number }) => Point
  ): Array<{ id: string; label: string; pt: Point }> {
    const out: Array<{ id: string; label: string; pt: Point }> = [];
    const add = (idx: number, id: string, label: string) => {
      const lm = pose[idx];
      if (lm && (lm.visibility ?? 1) > 0.4) {
        out.push({ id, label, pt: toCam(lm) });
      }
    };

    if (poseTarget === 'hands' || poseTarget === 'both') {
      add(15, 'mp-left-hand', 'L Hand');
      add(16, 'mp-right-hand', 'R Hand');
    }
    if (poseTarget === 'feet' || poseTarget === 'both') {
      add(27, 'mp-left-foot', 'L Foot');
      add(28, 'mp-right-foot', 'R Foot');
    }
    if (poseTarget === 'torso') {
      const ls = pose[11];
      const rs = pose[12];
      if (ls && rs) {
        out.push({
          id: 'mp-torso',
          label: 'Torso',
          pt: toCam({ x: (ls.x + rs.x) * 0.5, y: (ls.y + rs.y) * 0.5 }),
        });
      }
    }
    return out;
  }

  private processMl5(
    video: HTMLVideoElement,
    config: CameraCalibrationConfig,
    H: readonly number[]
  ): TrackerFrameResult {
    if (!this.ml5Model) {
      return {
        pointers: [],
        debugPoints: [],
        skeletonPoints: [],
        statusMessage: this.getStatus('ml5'),
      };
    }

    // Trigger asynchronous non-blocking MoveNet detection on the latest frame
    if (!this.ml5DetectBusy && typeof this.ml5Model.detect === 'function') {
      this.ml5DetectBusy = true;
      try {
        const maybePromise = this.ml5Model.detect(video, (results) => {
          if (Array.isArray(results)) {
            this.ml5LatestPoses = results;
          }
          this.ml5DetectBusy = false;
        });
        if (maybePromise && typeof (maybePromise as Promise<Ml5Pose[]>).then === 'function') {
          (maybePromise as Promise<Ml5Pose[]>)
            .then((results) => {
              if (Array.isArray(results)) {
                this.ml5LatestPoses = results;
              }
            })
            .catch(() => {})
            .finally(() => {
              this.ml5DetectBusy = false;
            });
        }
      } catch {
        this.ml5DetectBusy = false;
      }
    }

    const pose = this.ml5LatestPoses[0];
    if (!pose || !Array.isArray(pose.keypoints)) {
      return { pointers: [], debugPoints: [], skeletonPoints: [] };
    }

    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const toCam = (kp: Ml5Keypoint): Point => {
      const nx = kp.x / vw;
      const ny = kp.y / vh;
      return { x: config.mirrorX ? 1 - nx : nx, y: ny };
    };

    const skeletonPoints = pose.keypoints
      .filter((kp) => (kp.confidence ?? kp.score ?? 1) > 0.3)
      .map(toCam);

    const findKp = (name: string) =>
      pose.keypoints.find((k) => k.name === name && (k.confidence ?? k.score ?? 0) > 0.35);

    const targets: Array<{ id: string; label: string; pt: Point }> = [];
    if (config.poseTarget === 'hands' || config.poseTarget === 'both') {
      const lw = findKp('left_wrist');
      const rw = findKp('right_wrist');
      if (lw) targets.push({ id: 'ml5-l-hand', label: 'L Hand', pt: toCam(lw) });
      if (rw) targets.push({ id: 'ml5-r-hand', label: 'R Hand', pt: toCam(rw) });
    }
    if (config.poseTarget === 'feet' || config.poseTarget === 'both') {
      const la = findKp('left_ankle');
      const ra = findKp('right_ankle');
      if (la) targets.push({ id: 'ml5-l-foot', label: 'L Foot', pt: toCam(la) });
      if (ra) targets.push({ id: 'ml5-r-foot', label: 'R Foot', pt: toCam(ra) });
    }
    if (config.poseTarget === 'torso') {
      const ls = findKp('left_shoulder');
      const rs = findKp('right_shoulder');
      const nose = findKp('nose');
      if (ls && rs) {
        const a = toCam(ls);
        const b = toCam(rs);
        targets.push({ id: 'ml5-torso', label: 'Torso', pt: { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 } });
      } else if (nose) {
        targets.push({ id: 'ml5-torso', label: 'Head', pt: toCam(nose) });
      }
    }

    const pointers: TrackingPointer[] = [];
    const debugPoints: TrackerDebugPoint[] = [];
    for (const t of targets) {
      const mapped = this.mapAndSmooth(t.id, t.pt, t.label, 'ml5', config.corners, H);
      if (mapped) {
        pointers.push(mapped.pointer);
        debugPoints.push(mapped.debug);
      }
    }

    return { pointers, debugPoints, skeletonPoints };
  }

  private processColorBlob(
    video: HTMLVideoElement,
    config: CameraCalibrationConfig,
    H: readonly number[]
  ): TrackerFrameResult {
    this.drawVideoToBuffer(video, config.mirrorX);
    const frame = this.procCtx.getImageData(0, 0, this.procW, this.procH).data;
    const [tr, tg, tb] = hexToRgb(config.targetHex);
    const tolSq = config.tolerance * config.tolerance;

    let sumX = 0;
    let sumY = 0;
    let count = 0;

    // Sample every 2px for ultra-low CPU cost (~1ms)
    for (let y = 0; y < this.procH; y += 2) {
      const ny = y / this.procH;
      for (let x = 0; x < this.procW; x += 2) {
        const idx = (y * this.procW + x) * 4;
        const dr = frame[idx] - tr;
        const dg = frame[idx + 1] - tg;
        const db = frame[idx + 2] - tb;
        if (dr * dr + dg * dg + db * db <= tolSq) {
          const nx = x / this.procW;
          if (isPointInPolygon({ x: nx, y: ny }, config.corners)) {
            sumX += nx;
            sumY += ny;
            count += 1;
          }
        }
      }
    }

    if (count * 4 < config.minBlobArea) {
      return { pointers: [], debugPoints: [], skeletonPoints: [] };
    }

    const rawPt = { x: sumX / count, y: sumY / count };
    const mapped = this.mapAndSmooth('color-blob', rawPt, 'Prop Color', 'color', config.corners, H);
    if (!mapped) {
      return { pointers: [], debugPoints: [], skeletonPoints: [] };
    }
    return {
      pointers: [mapped.pointer],
      debugPoints: [mapped.debug],
      skeletonPoints: [],
    };
  }

  private processMotionDiff(
    video: HTMLVideoElement,
    config: CameraCalibrationConfig,
    H: readonly number[]
  ): TrackerFrameResult {
    this.drawVideoToBuffer(video, config.mirrorX);
    const curr = this.procCtx.getImageData(0, 0, this.procW, this.procH).data;

    if (!this.prevFrame) {
      this.prevFrame = new Uint8ClampedArray(curr);
      return { pointers: [], debugPoints: [], skeletonPoints: [] };
    }

    // Higher sensitivity => lower pixel diff threshold
    const threshold = Math.max(12, 115 - config.sensitivity);
    let sumX = 0;
    let sumY = 0;
    let count = 0;

    for (let y = 0; y < this.procH; y += 2) {
      const ny = y / this.procH;
      for (let x = 0; x < this.procW; x += 2) {
        const idx = (y * this.procW + x) * 4;
        const diff =
          (Math.abs(curr[idx] - this.prevFrame[idx]) +
            Math.abs(curr[idx + 1] - this.prevFrame[idx + 1]) +
            Math.abs(curr[idx + 2] - this.prevFrame[idx + 2])) /
          3;
        if (diff > threshold) {
          const nx = x / this.procW;
          if (isPointInPolygon({ x: nx, y: ny }, config.corners)) {
            sumX += nx;
            sumY += ny;
            count += 1;
          }
        }
      }
    }

    // Smooth background update
    this.prevFrame.set(curr);

    if (count * 4 < config.minBlobArea) {
      return { pointers: [], debugPoints: [], skeletonPoints: [] };
    }

    const rawPt = { x: sumX / count, y: sumY / count };
    const mapped = this.mapAndSmooth('motion-blob', rawPt, 'Motion', 'motion', config.corners, H);
    if (!mapped) {
      return { pointers: [], debugPoints: [], skeletonPoints: [] };
    }
    return {
      pointers: [mapped.pointer],
      debugPoints: [mapped.debug],
      skeletonPoints: [],
    };
  }
}
