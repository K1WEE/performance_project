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
import type { PersonDetection } from '@shared/personTracker';
import type { ArmPose } from '@shared/campfire';

export interface TrackerDebugPoint {
  id: string;
  camX: number; // 0..1 on camera frame (already mirrored if mirrorX)
  camY: number; // 0..1 on camera frame
  floorX: number; // 0..1 mapped to floor
  floorY: number; // 0..1 mapped to floor
  label: string;
}

/** Axis-aligned box on the camera frame, 0..1 (already mirrored if mirrorX) */
export interface CamBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One person's skeleton as seen by the pose model (camera coords, for the Operator view) */
export interface TrackerBody {
  box: CamBox;
  points: Point[];
  bones: Array<[Point, Point]>;
  /** Where the visible feet touch the ground, one point per foot */
  feet: Point[];
}

export interface TrackerFace {
  box: CamBox;
  /** 0..1 detector confidence */
  score: number;
  /** Eyes, nose, mouth, ears (camera coords) */
  keypoints: Point[];
}

export interface TrackerFrameResult {
  pointers: TrackingPointer[];
  debugPoints: TrackerDebugPoint[];
  /** Every person the pose model sees (pose modes only) */
  bodies: TrackerBody[];
  /** Head-top of every person found (pose modes only), mapped to the screen like pointers */
  people: PersonDetection[];
  /** Faces found (only when face detection is on) */
  faces: TrackerFace[];
  /** Wrists / shoulders / hips of every person (pose modes only, camera coords) — for arm gestures */
  arms: ArmPose[];
  statusMessage?: string;
}

const emptyResult = (statusMessage?: string): TrackerFrameResult => ({
  pointers: [],
  debugPoints: [],
  bodies: [],
  people: [],
  faces: [],
  arms: [],
  ...(statusMessage ? { statusMessage } : {}),
});

/** Installed @mediapipe/tasks-vision version, for the CDN fallback when local WASM is missing */
const MEDIAPIPE_VERSION = '0.10.35';
const POSE_MODEL_LOCAL = '/mediapipe/pose_landmarker_lite.task';
const POSE_MODEL_REMOTE =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const FACE_MODEL_LOCAL = '/mediapipe/blaze_face_short_range.tflite';
const FACE_MODEL_REMOTE =
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const MEDIAPIPE_WASM_REMOTE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;

/** MediaPipe Pose landmark pairs drawn as bones (arms, torso, legs, face) */
const MEDIAPIPE_BONES: Array<[number, number]> = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
  [0, 2], [0, 5], [2, 7], [5, 8],
];

/** MoveNet keypoint-name pairs drawn as bones */
const MOVENET_BONES: Array<[string, string]> = [
  ['left_shoulder', 'right_shoulder'], ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'],
  ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'],
  ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'], ['left_hip', 'right_hip'],
  ['left_hip', 'left_knee'], ['left_knee', 'left_ankle'], ['right_hip', 'right_knee'], ['right_knee', 'right_ankle'],
  ['nose', 'left_eye'], ['nose', 'right_eye'], ['left_eye', 'left_ear'], ['right_eye', 'right_ear'],
];

/** True when a file in client/public is really there (the dev/prod servers answer missing paths with index.html). */
async function publicFileExists(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok && !(res.headers.get('content-type') ?? '').includes('text/html');
  } catch {
    return false;
  }
}

interface MediaPipeSource {
  /** 'local' = everything from client/public (fully offline) */
  source: 'local' | 'cdn';
  wasm: string;
  model: string;
}

/**
 * Where to load a MediaPipe task from: the offline copies made by `npm run setup:mediapipe`
 * when present, otherwise the CDN for whatever is missing.
 */
async function resolveMediaPipeSources(localModel: string, remoteModel: string): Promise<MediaPipeSource[]> {
  const [hasLocalWasm, hasLocalModel] = await Promise.all([
    publicFileExists('/mediapipe/wasm/vision_wasm_internal.js'),
    publicFileExists(localModel),
  ]);
  const sources: MediaPipeSource[] = [];
  if (hasLocalWasm && hasLocalModel) {
    sources.push({ source: 'local', wasm: '/mediapipe/wasm', model: localModel });
  }
  sources.push({
    source: 'cdn',
    wasm: hasLocalWasm ? '/mediapipe/wasm' : MEDIAPIPE_WASM_REMOTE,
    model: hasLocalModel ? localModel : remoteModel,
  });
  return sources;
}

function midPoint(a: Point | null, b: Point | null): Point | null {
  return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a ?? b;
}

function boxAround(points: Point[]): CamBox {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/**
 * Convert a MediaPipe face box (video pixels) to 0..1 camera coords, mirrored like the preview.
 */
export function normalizeFaceBox(
  box: { originX: number; originY: number; width: number; height: number },
  videoW: number,
  videoH: number,
  mirrorX: boolean
): CamBox {
  const w = box.width / videoW;
  const h = box.height / videoH;
  const x = box.originX / videoW;
  return { x: mirrorX ? 1 - x - w : x, y: box.originY / videoH, w, h };
}

/** Most people the pose models look for in one frame */
const MAX_PEOPLE = 6;

interface HeadKeypoints {
  nose?: Point;
  leftEye?: Point;
  rightEye?: Point;
  leftEar?: Point;
  rightEar?: Point;
  leftShoulder?: Point;
  rightShoulder?: Point;
}

/** Estimate the top of a person's head (camera coords) from face/shoulder keypoints. */
export function estimateHeadTop(k: HeadKeypoints): Point | null {
  const face = [k.nose, k.leftEye, k.rightEye, k.leftEar, k.rightEar].filter((p): p is Point => !!p);
  const shoulderWidth =
    k.leftShoulder && k.rightShoulder ? Math.hypot(k.leftShoulder.x - k.rightShoulder.x, k.leftShoulder.y - k.rightShoulder.y) : 0;
  const earWidth = k.leftEar && k.rightEar ? Math.hypot(k.leftEar.x - k.rightEar.x, k.leftEar.y - k.rightEar.y) : 0;
  // Rough head radius: ears are ~1 head wide, shoulders ~3 heads wide
  const headRadius = earWidth > 0 ? earWidth * 0.75 : shoulderWidth > 0 ? shoulderWidth * 0.28 : 0.05;

  if (face.length > 0) {
    const cx = face.reduce((sum, p) => sum + p.x, 0) / face.length;
    const cy = face.reduce((sum, p) => sum + p.y, 0) / face.length;
    return { x: cx, y: cy - headRadius };
  }
  if (k.leftShoulder && k.rightShoulder) {
    // Facing away: head sits above the middle of the shoulders
    return {
      x: (k.leftShoulder.x + k.rightShoulder.x) / 2,
      y: (k.leftShoulder.y + k.rightShoulder.y) / 2 - shoulderWidth * 0.9,
    };
  }
  return null;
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

/**
 * ml5.js v1 MoveNet rescales video keypoints by (video.width / video.videoWidth, video.height / video.videoHeight).
 * A hidden <video> without width/height attributes has width=0, height=0, collapsing every keypoint to (0, 0).
 */
export function syncMl5VideoDimensions(video: {
  videoWidth: number;
  videoHeight: number;
  width: number;
  height: number;
}): { vw: number; vh: number } {
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 480;
  if (video.width !== vw) video.width = vw;
  if (video.height !== vh) video.height = vh;
  return { vw, vh };
}

interface Ml5BodyPoseModel {
  ready?: Promise<unknown>;
  detect?: (
    input: HTMLVideoElement | HTMLCanvasElement,
    cb?: (results: Ml5Pose[]) => void
  ) => Promise<Ml5Pose[]> | void;
  detectStart?: (input: HTMLVideoElement, cb: (results: Ml5Pose[]) => void) => void;
  detectStop?: () => void;
}

interface MediaPipeFaceDetector {
  detectForVideo: (
    video: HTMLVideoElement,
    timestampMs: number
  ) => {
    detections?: Array<{
      categories?: Array<{ score?: number }>;
      boundingBox?: { originX: number; originY: number; width: number; height: number };
      keypoints?: Array<{ x: number; y: number }>;
    }>;
  };
  close?: () => void;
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
  private mpSource: 'local' | 'cdn' | null = null;
  private mpDelegate: 'GPU' | 'CPU' | null = null;

  // MediaPipe Face Detector state (independent of the tracking mode)
  private faceDetector: MediaPipeFaceDetector | null = null;
  private faceLoading = false;
  private faceError: string | null = null;
  private faceSource: 'local' | 'cdn' | null = null;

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
      if (this.mpLandmarker) return this.getStatus('mediapipe');
      if (this.mpLoading) return 'กำลังโหลด MediaPipe Pose...';
      this.mpLoading = true;
      this.mpError = null;
      const sources = await resolveMediaPipeSources(POSE_MODEL_LOCAL, POSE_MODEL_REMOTE);
      // Each source with the GPU delegate first, CPU if WebGL is unavailable
      for (const src of sources) {
        for (const delegate of ['GPU', 'CPU'] as const) {
          try {
            const vision = await import('@mediapipe/tasks-vision');
            const fileset = await vision.FilesetResolver.forVisionTasks(src.wasm);
            const landmarker = await vision.PoseLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: src.model, delegate },
              runningMode: 'VIDEO',
              numPoses: MAX_PEOPLE,
              minPoseDetectionConfidence: 0.45,
              minPosePresenceConfidence: 0.45,
              minTrackingConfidence: 0.45,
            });
            this.mpLandmarker = landmarker as unknown as MediaPipePoseLandmarker;
            this.mpSource = src.source;
            this.mpDelegate = delegate;
            this.mpError = null;
            this.mpLoading = false;
            return this.getStatus('mediapipe');
          } catch (err) {
            this.mpError = err instanceof Error ? err.message : 'โหลด MediaPipe ไม่สำเร็จ';
          }
        }
      }
      this.mpLoading = false;
      return this.getStatus('mediapipe');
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
          modelType: 'MULTIPOSE_LIGHTNING',
          flipped: false,
        });
        if (model?.ready && typeof model.ready.then === 'function') {
          await model.ready;
        }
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

  /**
   * Load the BlazeFace face detector: offline files first (npm run setup:mediapipe),
   * then the jsDelivr / Google model CDN if they are missing.
   */
  public async ensureFaceReady(): Promise<string> {
    if (this.faceDetector) return this.getFaceStatus();
    if (this.faceLoading) return this.getFaceStatus();
    this.faceLoading = true;
    this.faceError = null;
    const sources = await resolveMediaPipeSources(FACE_MODEL_LOCAL, FACE_MODEL_REMOTE);
    for (const src of sources) {
      try {
        const vision = await import('@mediapipe/tasks-vision');
        const fileset = await vision.FilesetResolver.forVisionTasks(src.wasm);
        const detector = await vision.FaceDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: src.model, delegate: 'CPU' },
          runningMode: 'VIDEO',
          minDetectionConfidence: 0.5,
        });
        this.faceDetector = detector as unknown as MediaPipeFaceDetector;
        this.faceSource = src.source;
        this.faceError = null;
        break;
      } catch (err) {
        this.faceError = err instanceof Error ? err.message : 'โหลดโมเดลใบหน้าไม่สำเร็จ';
      }
    }
    this.faceLoading = false;
    return this.getFaceStatus();
  }

  public getFaceStatus(): string {
    if (this.faceDetector) {
      return this.faceSource === 'cdn'
        ? 'Face: Ready (โหลดจากอินเทอร์เน็ต — รัน npm run setup:mediapipe เพื่อใช้แบบ Offline)'
        : 'Face: Ready (Offline)';
    }
    if (this.faceLoading) return 'Face: กำลังโหลดโมเดลใบหน้า...';
    if (this.faceError) return `Face Error: ${this.faceError} — รัน npm run setup:mediapipe`;
    return 'Face: ปิดอยู่';
  }

  private detectFaces(video: HTMLVideoElement, mirrorX: boolean, timestampMs: number): TrackerFace[] {
    if (!this.faceDetector) return [];
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    let detections: ReturnType<MediaPipeFaceDetector['detectForVideo']>['detections'];
    try {
      detections = this.faceDetector.detectForVideo(video, timestampMs).detections;
    } catch {
      return [];
    }
    const faces: TrackerFace[] = [];
    for (const d of detections ?? []) {
      if (!d.boundingBox) continue;
      faces.push({
        box: normalizeFaceBox(d.boundingBox, vw, vh, mirrorX),
        score: d.categories?.[0]?.score ?? 0,
        keypoints: (d.keypoints ?? []).map((k) => ({ x: mirrorX ? 1 - k.x : k.x, y: k.y })),
      });
    }
    return faces;
  }

  public getStatus(mode: TrackingMode): string {
    if (mode === 'mediapipe') {
      if (this.mpLandmarker) {
        return this.mpSource === 'cdn'
          ? `MediaPipe Pose (${this.mpDelegate}): พร้อมใช้งาน — โหลดจากอินเทอร์เน็ต (รัน npm run setup:mediapipe เพื่อใช้แบบ Offline)`
          : `MediaPipe Pose Offline (${this.mpDelegate}): พร้อมใช้งาน`;
      }
      if (this.mpLoading) return 'MediaPipe Pose: Loading...';
      if (this.mpError) return `MediaPipe Error: ${this.mpError} — รัน npm run setup:mediapipe`;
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
      return emptyResult();
    }

    const H = computeHomography(config.corners, IDENTITY_CORNERS);

    const result =
      config.mode === 'mediapipe'
        ? this.processMediaPipe(video, config, H, timestampMs)
        : config.mode === 'ml5'
        ? this.processMl5(video, config, H)
        : config.mode === 'color'
        ? this.processColorBlob(video, config, H)
        : this.processMotionDiff(video, config, H);

    if (config.detectFaces) {
      result.faces = this.detectFaces(video, config.mirrorX, timestampMs);
    }
    return result;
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
    try {
      this.faceDetector?.close?.();
    } catch {
      // ignore
    }
    this.faceDetector = null;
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

  /** Map a camera-space head-top to the screen through the same 4-corner calibration as pointers. */
  private mapPerson(camPt: Point, H: readonly number[]): PersonDetection | null {
    const projected = projectPoint(H, camPt);
    // Allow heads a little outside the calibrated area (e.g. above a floor ROI), then clamp
    const margin = 0.25;
    if (
      !Number.isFinite(projected.x) ||
      !Number.isFinite(projected.y) ||
      projected.x < -margin ||
      projected.x > 1 + margin ||
      projected.y < -margin ||
      projected.y > 1 + margin
    ) {
      return null;
    }
    return {
      x: Math.max(0, Math.min(1, projected.x)),
      y: Math.max(0, Math.min(1, projected.y)),
      camX: camPt.x,
      camY: camPt.y,
    };
  }

  private processMediaPipe(
    video: HTMLVideoElement,
    config: CameraCalibrationConfig,
    H: readonly number[],
    timestampMs: number
  ): TrackerFrameResult {
    if (!this.mpLandmarker) {
      return emptyResult(this.getStatus('mediapipe'));
    }

    const result = this.mpLandmarker.detectForVideo(video, timestampMs);
    const poses = (result.landmarks ?? []).filter((p) => p.length >= 29);
    const pose = poses[0];
    if (!pose) {
      return emptyResult();
    }

    const toCam = (lm: { x: number; y: number }): Point => ({
      x: config.mirrorX ? 1 - lm.x : lm.x,
      y: lm.y,
    });

    const bodies: TrackerBody[] = [];
    for (const p of poses) {
      const seen = (idx: number) => (p[idx] && (p[idx].visibility ?? 1) > 0.35 ? toCam(p[idx]) : null);
      const points = p.filter((lm) => (lm.visibility ?? 1) > 0.35).map((lm) => toCam(lm));
      if (points.length < 3) continue;
      const bones: Array<[Point, Point]> = [];
      for (const [a, b] of MEDIAPIPE_BONES) {
        const pa = seen(a);
        const pb = seen(b);
        if (pa && pb) bones.push([pa, pb]);
      }
      // Heel + toes are on the ground; the ankle is the fallback. [ankle, heel, toes] per side
      const feet = [[27, 29, 31], [28, 30, 32]]
        .map(([ankle, heel, toes]) => midPoint(seen(heel), seen(toes)) ?? seen(ankle))
        .filter((f): f is Point => f !== null);
      bodies.push({ box: boxAround(points), points, bones, feet });
    }

    const people: PersonDetection[] = [];
    const arms: ArmPose[] = [];
    for (const p of poses) {
      const pick = (idx: number) => {
        const lm = p[idx];
        return lm && (lm.visibility ?? 1) > 0.5 ? toCam(lm) : undefined;
      };
      const headTop = estimateHeadTop({
        nose: pick(0),
        leftEye: pick(2),
        rightEye: pick(5),
        leftEar: pick(7),
        rightEar: pick(8),
        leftShoulder: pick(11),
        rightShoulder: pick(12),
      });
      const mappedPerson = headTop ? this.mapPerson(headTop, H) : null;
      if (mappedPerson) people.push(mappedPerson);
      arms.push({
        leftWrist: pick(15),
        rightWrist: pick(16),
        leftShoulder: pick(11),
        rightShoulder: pick(12),
        leftHip: pick(23),
        rightHip: pick(24),
      });
    }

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

    return { pointers, debugPoints, bodies, people, faces: [], arms };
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
      return emptyResult(this.getStatus('ml5'));
    }

    const { vw, vh } = syncMl5VideoDimensions(video);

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

    const poses = this.ml5LatestPoses.filter((p) => p && Array.isArray(p.keypoints));
    const pose = poses[0];
    if (!pose) {
      return emptyResult();
    }

    const toCam = (kp: Ml5Keypoint): Point => {
      const nx = kp.x / vw;
      const ny = kp.y / vh;
      return { x: config.mirrorX ? 1 - nx : nx, y: ny };
    };

    const bodies: TrackerBody[] = [];
    for (const p of poses) {
      const visible = p.keypoints.filter((kp) => (kp.confidence ?? kp.score ?? 1) > 0.3);
      if (visible.length < 3) continue;
      const byName = new Map(visible.filter((kp) => kp.name).map((kp) => [kp.name as string, toCam(kp)]));
      const bones: Array<[Point, Point]> = [];
      for (const [a, b] of MOVENET_BONES) {
        const pa = byName.get(a);
        const pb = byName.get(b);
        if (pa && pb) bones.push([pa, pb]);
      }
      const points = visible.map(toCam);
      const feet = ['left_ankle', 'right_ankle'].map((n) => byName.get(n)).filter((f): f is Point => f !== undefined);
      bodies.push({ box: boxAround(points), points, bones, feet });
    }

    const people: PersonDetection[] = [];
    const arms: ArmPose[] = [];
    for (const p of poses) {
      const pick = (name: string) => {
        const kp = p.keypoints.find((k) => k.name === name && (k.confidence ?? k.score ?? 0) > 0.3);
        return kp ? toCam(kp) : undefined;
      };
      const headTop = estimateHeadTop({
        nose: pick('nose'),
        leftEye: pick('left_eye'),
        rightEye: pick('right_eye'),
        leftEar: pick('left_ear'),
        rightEar: pick('right_ear'),
        leftShoulder: pick('left_shoulder'),
        rightShoulder: pick('right_shoulder'),
      });
      const mappedPerson = headTop ? this.mapPerson(headTop, H) : null;
      if (mappedPerson) people.push(mappedPerson);
      arms.push({
        leftWrist: pick('left_wrist'),
        rightWrist: pick('right_wrist'),
        leftShoulder: pick('left_shoulder'),
        rightShoulder: pick('right_shoulder'),
        leftHip: pick('left_hip'),
        rightHip: pick('right_hip'),
      });
    }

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

    return { pointers, debugPoints, bodies, people, faces: [], arms };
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
      return emptyResult();
    }

    const rawPt = { x: sumX / count, y: sumY / count };
    const mapped = this.mapAndSmooth('color-blob', rawPt, 'Prop Color', 'color', config.corners, H);
    if (!mapped) {
      return emptyResult();
    }
    return {
      pointers: [mapped.pointer],
      debugPoints: [mapped.debug],
      bodies: [],
      people: [],
      faces: [],
      arms: [],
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
      return emptyResult();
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
      return emptyResult();
    }

    const rawPt = { x: sumX / count, y: sumY / count };
    const mapped = this.mapAndSmooth('motion-blob', rawPt, 'Motion', 'motion', config.corners, H);
    if (!mapped) {
      return emptyResult();
    }
    return {
      pointers: [mapped.pointer],
      debugPoints: [mapped.debug],
      bodies: [],
      people: [],
      faces: [],
      arms: [],
    };
  }
}
