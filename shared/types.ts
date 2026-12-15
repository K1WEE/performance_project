export interface Point {
  x: number;
  y: number;
}

export interface GameStats {
  hp: number;       // 0 - 100
  water: number;    // 0 - 100
  hunger: number;   // 0 - 100
  health: number;   // 0 - 100
  arsenic: number;  // 0 - 100 (contamination / toxicity exposure)
}

export type StatKey = keyof GameStats;

export interface VoteOption {
  id: string;
  label: string;
  sublabel?: string;
  imageUrl?: string; // Optional image URL (uploaded /media/... or external URL)
  color: string; // Hex color for Kahoot-style button & bar
  statDelta: Partial<GameStats>;
  nextCueId?: string;
  resultMessage?: string;
}

export interface VoteConfig {
  question: string;
  durationSec: number;
  options: VoteOption[];
}

export type WallBuiltinPreset = 'lobby' | 'day1' | 'day2' | 'day3' | 'ending';

export interface WallMediaConfig {
  type: 'builtin' | 'image' | 'video';
  src: string;
  builtinPreset?: WallBuiltinPreset;
}

export type CueMode = 'lobby' | 'story' | 'vote' | 'fishing' | 'ending';

export interface FloorCueSettings {
  riverContamination: number; // 0 (clear) -> 100 (toxic crimson)
  fishCount: number;
  fishingActive: boolean;
  fishRewardDelta: Partial<GameStats>;
}

export interface AudioCueSettings {
  bgmSrc?: string;
  sfxOnEnter?: SfxName;
}

export type SfxName =
  | 'splash'
  | 'catch'
  | 'vote_start'
  | 'vote_tick'
  | 'vote_lock'
  | 'warning'
  | 'heartbeat'
  | 'transition'
  | 'ending';

export interface SceneCue {
  id: string;
  title: string;
  day: 0 | 1 | 2 | 3;
  timeLabel: string;
  mode: CueMode;
  wallMedia: WallMediaConfig;
  overlayText: {
    headline?: string;
    subtitle?: string;
    alertLevel?: 'none' | 'warning' | 'danger';
  };
  floorSettings: FloorCueSettings;
  audio: AudioCueSettings;
  voteConfig?: VoteConfig;
  statDeltaOnEnter?: Partial<GameStats>;
}

export interface ShowScript {
  title: string;
  subtitle: string;
  initialStats: GameStats;
  cues: SceneCue[];
}

export type VoteStatus = 'idle' | 'active' | 'locked';

export interface VoteRuntimeState {
  roundId: string;
  cueId: string;
  status: VoteStatus;
  question: string;
  options: VoteOption[];
  counts: Record<string, number>;
  percentages: Record<string, number>;
  totalVotes: number;
  durationSec: number;
  remainingSec: number;
  winnerOptionId?: string;
  resultMessage?: string;
}

export interface StatDeltaEvent {
  id: string;
  delta: Partial<GameStats>;
  label?: string;
  timestamp: number;
}

export type TrackingMode = 'ml5' | 'mediapipe' | 'color' | 'motion';
export type PoseTarget = 'hands' | 'feet' | 'both' | 'torso';

export interface TrackingPointer {
  id: string;
  x: number; // Normalized 0..1 on floor surface
  y: number; // Normalized 0..1 on floor surface
  source: TrackingMode | 'manual';
  label?: string;
}

export interface WarpConfig {
  /** Normalized 0..1 destination corners: [topLeft, topRight, bottomRight, bottomLeft] */
  corners: [Point, Point, Point, Point];
  showGrid: boolean;
}

export interface FloorRiverLayout {
  leftPercent: number;  // 0..80
  widthPercent: number; // 15..100
  flowSpeed: number;    // 0.2..3.0
  fishHitRadius: number; // 0.04..0.16 (normalized floor radius)
}

export interface CameraCalibrationConfig {
  mode: TrackingMode;
  poseTarget: PoseTarget;
  targetHex: string;
  tolerance: number;     // 10..150 (color distance)
  sensitivity: number;   // 10..100 (motion threshold inverse)
  minBlobArea: number;   // 5..400 pixels in 320x240 buffer
  mirrorX: boolean;
  /** Normalized 0..1 camera ROI corners mapping to floor [TL, TR, BR, BL] */
  corners: [Point, Point, Point, Point];
}

export interface CalibrationConfig {
  wallWarp: WarpConfig;
  floorWarp: WarpConfig;
  floorRiverLayout: FloorRiverLayout;
  cameraCalibration: CameraCalibrationConfig;
}

export interface NetworkInfo {
  lanIp: string;
  port: number;
  localUrl: string;
  publicUrl: string;
  activeVoteUrl: string;
}

export interface MediaAsset {
  filename: string;
  url: string;
  kind: 'image' | 'video' | 'audio';
  size: number;
  uploadedAt: number;
}

export interface ConnectedClientsInfo {
  operators: number;
  walls: number;
  floors: number;
  voters: number;
}

export type AudioTarget = 'wall' | 'operator' | 'muted';

export interface ShowRuntimeState {
  currentCueIndex: number;
  currentCue: SceneCue;
  stats: GameStats;
  lastStatEvent: StatDeltaEvent | null;
  vote: VoteRuntimeState | null;
  fishCaughtCount: number;
  fishCaughtTotal: number;
  blackout: boolean;
  showQrBadge: boolean;
  audioTarget: AudioTarget;
  masterVolume: number; // 0..1
  clients: ConnectedClientsInfo;
  network: NetworkInfo;
  calibration: CalibrationConfig;
  script: ShowScript;
}
