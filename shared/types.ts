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
  /** Picture shown inside the choice (wall result card + phone button) */
  imageSrc?: string;
  /** Frame image stretched over the whole choice card (replaces the plain card look) */
  frameSrc?: string;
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

export type CueMode = 'lobby' | 'story' | 'vote' | 'fishing' | 'follow' | 'campfire' | 'adbreak' | 'whackmole' | 'ending';

/** One kind of object the audience can make fall during an ad break */
export interface AdDropObject {
  id: string;
  label: string;
  /** Image ('' = built-in coloured placeholder) */
  src: string;
  /** Width on screen, % of screen width */
  widthPercent: number;
}

/**
 * Ad-break cue ("โฆษณาคั่น"): a fake ad interrupts the show. The audience taps on their phones to
 * drop objects from the top of the screen; the performer catches them with their body (camera),
 * missed ones hit the ground. A yellow progress bar runs once from left to right, then a close (X)
 * button appears at the top right.
 */
export interface AdBreakCueSettings {
  display: 'wall' | 'floor';
  /** How long the yellow ad bar takes to run from left to right (seconds, no loop) */
  durationSec: number;
  /** Background image ('' = built-in ad look) */
  backgroundSrc: string;
  /** Objects that can fall (1..8) */
  objects: AdDropObject[];
  /** Audience phones: one square per object to pick (true) or one big button = random object (false) */
  audiencePicksObject: boolean;
  /** Fall time range from the top to the ground, seconds (a random value in between per object) */
  fallSecMin: number;
  fallSecMax: number;
  /** Most objects falling at the same time (protects the projector and the performer) */
  maxOnScreen: number;
  /** Most new objects per second, however fast the audience taps */
  maxDropsPerSec: number;
  /** Drop one by itself after this many seconds without taps (0 = never) */
  idleDropEverySec: number;
  /** Where objects land, 0 (top) .. 1 (bottom) of the screen */
  groundY: number;
  /** Extra catch margin around the performer's body, % of screen width */
  hitPaddingPercent: number;
  /** Draw the detected body on the screen (rehearsal aid) */
  showBodyOutline: boolean;
  /** Show the caught / missed counter */
  showScore: boolean;
  /** Clicking the X goes to the next cue */
  closeGoesToNextCue: boolean;
  /** Small label next to the timer, e.g. "โฆษณา" */
  adLabel: string;
}

export type AdBreakPhase = 'playing' | 'ended';

export interface AdBreakRuntimeState {
  cueId: string;
  /** Changes every time the ad (re)starts */
  runId: string;
  phase: AdBreakPhase;
  durationSec: number;
  /** ms since the ad started, measured on the server when this state was sent */
  elapsedMs: number;
  /** Taps received from the audience (all of them, also ones that did not drop anything) */
  taps: number;
  dropped: number;
  caught: number;
  missed: number;
}

/** One falling object, sent by the server when it is released */
export interface AdDrop {
  id: string;
  /** Index into AdBreakCueSettings.objects */
  objectIndex: number;
  /** Horizontal center, 0..1 */
  x: number;
  /** Time from the top of the screen to the ground, ms */
  fallMs: number;
  /** Wait this long after receiving before it starts falling (spreads a batch out) */
  delayMs: number;
  /** Rotation while falling, degrees per second (negative = anticlockwise) */
  spinDegPerSec: number;
}

/** A detected body, already mapped onto the screen (0..1) */
export interface AdScreenBody {
  points: Point[];
  bones: Array<[Point, Point]>;
}

/**
 * Whack-a-mole cue ("ตีตุ่น"): nine holes on the floor projector. A get-ready countdown, then moles
 * come up for a few seconds each. The performer stomps them (camera) or the Operator clicks them.
 * Audience phones play the same moles with their own score; it never affects the stage.
 */
export interface WhackMoleCueSettings {
  /** Get-ready countdown, seconds (0 = start right away) */
  prepSec: number;
  /** Game length, seconds */
  playSec: number;
  /** How long a mole stays up, seconds (a random value in between per mole) */
  staySecMin: number;
  staySecMax: number;
  /** Most moles up at the same time on stage */
  maxMoles: number;
  /** Pause before the next mole comes up, seconds */
  spawnGapSec: number;
  title: string;
  /** Floor background image ('' = built-in grass) */
  backgroundSrc: string;
  /** Mole image ('' = built-in drawing) */
  moleSrc: string;
  /** Image of a whacked mole ('' = the mole image, squashed) */
  moleHitSrc: string;
  /** Hole width, % of screen width */
  holeSizePercent: number;
  /** Extra stomp margin around a hole, % of screen width */
  hitPaddingPercent: number;
  /** Draw a shadow on the floor under every person the camera sees */
  showShadow: boolean;
  /** Shadow width, % of screen width */
  shadowSizePercent: number;
  /** Show countdown and score on the wall too */
  showWallPanel: boolean;
}

export type WhackMolePhase = 'prep' | 'playing' | 'ended';
export type WhackSource = 'operator' | 'body';

export interface WhackMole {
  id: string;
  /** 0..8, left to right, top to bottom */
  hole: number;
  /** ms into the game when it came up */
  upAtMs: number;
  stayMs: number;
  /** What happened to it on stage (phones ignore this and keep their own hits) */
  result: 'up' | 'whacked' | 'missed';
  resolvedAtMs?: number;
  by?: WhackSource;
}

export interface WhackMoleRuntimeState {
  cueId: string;
  /** Changes every time the game (re)starts */
  runId: string;
  phase: WhackMolePhase;
  prepSec: number;
  playSec: number;
  /** ms since this phase started, measured on the server when this state was sent */
  phaseElapsedMs: number;
  moles: WhackMole[];
  whackedByOperator: number;
  whackedByBody: number;
  missed: number;
  /** Latest Operator swing at an empty hole */
  lastMiss: { hole: number; atMs: number } | null;
}

/** Where one person stands on the floor screen (0..1): one point per foot */
export interface WhackMoleShadow {
  feet: Point[];
}

/**
 * Campfire cue ("ก่อไฟปิ้งปลา"): sweep an arm up to collect wood into a pile, the pile catches
 * fire, sweep the fish onto the fire, wait for it to grill (5 cooking stages), then move an arm
 * again to bite it away piece by piece. All positions are centers, 0..1 of the screen.
 */
export interface CampfireCueSettings {
  display: 'wall' | 'floor';
  /** Wood image for every piece ('' = built-in log drawing) */
  woodSrc: string;
  /** Width of each waiting wood piece, % of screen width */
  woodWidthPercent: number;
  /** Where each wood piece waits; the number of pieces = how many sweeps are needed */
  woodPositions: Point[];
  /** Where collected wood gathers */
  pileX: number;
  pileY: number;
  /** Width of each wood piece once it is in the pile, % of screen width */
  pileWidthPercent: number;
  /** Fire image, e.g. an animated GIF/WebP ('' = built-in animated flame) */
  fireSrc: string;
  fireX: number;
  fireY: number;
  fireWidthPercent: number;
  /** 5 cooking stages: [0] raw (shown when the fish appears) ... [4] perfectly cooked. '' = previous image, tinted */
  fishStages: string[];
  fishWidthPercent: number;
  /** Where the fish pops up (side of the screen) */
  fishStartX: number;
  fishStartY: number;
  /** Where the fish sits over the fire while it grills */
  fishGrillX: number;
  fishGrillY: number;
  /** Seconds between the fire lighting and the fish appearing */
  fishDelaySec: number;
  /** Grill countdown, seconds */
  grillSec: number;
  /** Arm moves (bites) needed to eat the whole fish */
  biteCount: number;
  /** 1 (needs a big fast sweep) .. 10 (a small sweep is enough) */
  swipeSensitivity: number;
  /** Show the step-by-step instruction text on screen */
  showHints: boolean;
}

/** collect wood → fire lit → fish appears → grilling (countdown) → cooked → eating → done (faded out) */
export type CampfirePhase = 'collect' | 'fire' | 'fish' | 'grill' | 'cooked' | 'eating' | 'done';

/** Arm gesture seen by the camera: a fast sweep up, or a fast sweep sideways */
export type CampfireGesture = 'up' | 'side';

export interface CampfireRuntimeState {
  cueId: string;
  phase: CampfirePhase;
  woodCollected: number;
  woodTotal: number;
  grillSec: number;
  /** Whole seconds left on the grill countdown */
  remainingSec: number;
  /** 0 (raw) .. 4 (cooked) */
  cookStage: number;
  bites: number;
  biteTotal: number;
}

/** An image that follows one tracked person in a `follow` cue. */
export interface FollowObject {
  id: string;
  label: string;
  /** Uploaded image URL; '' renders a numbered placeholder */
  src: string;
  /** Start position (0..1 of the screen) of the object's bottom-center */
  homeX: number;
  homeY: number;
  /** Object width as % of screen width */
  widthPercent: number;
  /** Gap between the head top and the object's bottom, as a fraction of screen height (negative = higher) */
  offsetY: number;
  /** Shown when the cue starts (Operator can toggle it live) */
  visibleOnEnter: boolean;
}

/**
 * attach   = object flies from its start position onto the person's head and stays there
 * relative = object stays at its start position and moves by the same amount the person moves
 */
export type FollowStyle = 'attach' | 'relative';

export interface FollowCueSettings {
  display: 'wall' | 'floor';
  followStyle: FollowStyle;
  /** Auto-hide each object when nobody is tracked or the object is about to clip/leave the frame (default: true) */
  hideWhenOutOfFrame?: boolean;
  /** Ordered: 1st person to enter gets objects[0], 2nd gets objects[1], ... */
  objects: FollowObject[];
}

/** A tracked person assigned to a follow object, broadcast from the Operator camera loop */
export interface FollowPersonUpdate {
  objectId: string;
  trackId: number;
  x: number; // 0..1 head-top on screen
  y: number;
}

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

/** One press of the Operator's hit button: blood splatter on the wall, no change to the stats */
export interface DamageFlashEvent {
  /** Counts up per hit; also picks which splatter picture is shown */
  id: number;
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
  | 'ending'
  | 'whoosh'
  | 'ignite'
  | 'sizzle'
  | 'ding'
  | 'bite'
  | 'pop'
  | 'thud'
  | 'bonk';

/** The boxes drawn on the wall HUD that can be hidden or re-skinned per cue */
export type WallBoxKey = 'telemetry' | 'clock' | 'qrBadge' | 'vote' | 'banner';

export interface WallBoxStyle {
  hidden?: boolean;
  /** Frame image stretched to the box size; replaces the default white panel */
  frameSrc?: string;
  /** Text colour inside the box. Default: light when a frame is set, dark otherwise */
  textTone?: 'dark' | 'light';
  /** Size of the whole box and its contents: 1 = normal, 0.5..2 */
  scale?: number;
}

export interface StatBarStyle {
  hidden?: boolean;
  /** Replaces the icon next to the stat name */
  iconSrc?: string;
  /** Image used for the filled part of the bar (revealed as the value grows) */
  fillSrc?: string;
  /** Image used for the empty bar behind the fill */
  trackSrc?: string;
  /** Solid fill colour (used when there is no fill image) */
  fillColor?: string;
}

export interface CueBoxStyles {
  boxes?: Partial<Record<WallBoxKey, WallBoxStyle>>;
  statBars?: Partial<Record<StatKey, StatBarStyle>>;
}

/** A movable item authored in the Scene Builder. Coordinates are relative to its container (0..1). */
export type SceneItemKind = 'fire' | 'image' | 'video' | 'text';

export interface SceneItem {
  id: string;
  label: string;
  kind: SceneItemKind;
  /** Required for image/video items; ignored by the built-in fire item. */
  src?: string;
  /** Used by a text item. */
  text?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotationDeg?: number;
  opacity?: number;
  visible?: boolean;
}

/** A freely positioned overlay group for a Cue's wall output. */
export interface SceneContainer {
  id: string;
  label: string;
  target: 'wall';
  x: number;
  y: number;
  width: number;
  height: number;
  visible?: boolean;
  locked?: boolean;
  /** Set when this container came from (or was saved into) a stored group. */
  group?: SceneGroupTag;
  items: SceneItem[];
}

/** Marks scene content that belongs together because it was inserted from, or saved as, one group. */
export interface SceneGroupTag {
  /** Unique per insertion, so the same group can be placed twice in one scene. */
  instanceId: string;
  /** The stored SceneFolder this copy came from. */
  folderId: string;
}

/** Fine warp on top of the 4 corners, for curved or uneven objects. */
export interface SceneMesh {
  /** Number of cells; the lattice has (cols + 1) x (rows + 1) points, row by row. */
  cols: number;
  rows: number;
  /** Displacement of each lattice point in surface space (0..1 across the surface). Corners stay 0. */
  offsets: Point[];
  /** true = curved between points, false = straight folds */
  smooth: boolean;
}

/** Cuts a surface to the outline of the real object. */
export interface SceneMask {
  /** Polygon in normalized wall coordinates; ignored until it has 3 points. */
  points: Point[];
  /** Soft edge as a fraction of wall height */
  feather: number;
  invert: boolean;
}

/** One projected surface, showing either an imported file or a composition of containers. */
export interface SceneMappingSurface {
  id: string;
  label: string;
  /** Imported image/video stretched over the surface. When set, containerIds is not rendered. */
  src?: string;
  mediaKind?: 'image' | 'video';
  /** Containers rendered together into this surface before perspective warping. */
  containerIds: string[];
  /** Top-left, top-right, bottom-right, bottom-left in normalized wall coordinates. */
  corners: [Point, Point, Point, Point];
  /** Only applied to imported files. */
  mesh?: SceneMesh;
  mask?: SceneMask;
  opacity?: number;
  visible?: boolean;
  locked?: boolean;
  group?: SceneGroupTag;
}

/** A freehand stroke on the shared annotation canvas; it is not a Scene Builder layer. */
export interface SceneInkStroke {
  id: string;
  points: Point[];
  color: string;
  width: number;
}

/** A short text note written on the shared annotation canvas; it is not a container item. */
export interface SceneInkNote {
  id: string;
  text: string;
  x: number;
  y: number;
  color: string;
  size: number;
}

export interface SceneMapping {
  surfaces: SceneMappingSurface[];
  strokes: SceneInkStroke[];
  notes: SceneInkNote[];
}

/** Unsaved Scene Builder state sent to the wall while aligning; it is never stored. */
export interface ScenePreview {
  cueId: string;
  containers: SceneContainer[];
  mapping: SceneMapping;
  /** true = the wall shows only this scene on black with guide lines, whatever cue is live */
  align: boolean;
  /** Replace surface content with an alignment grid */
  testPattern: boolean;
  selectedSurfaceId: string | null;
}

/**
 * A named, reusable group (files + warps), stored in this show file.
 * Using it in a scene makes an independent copy.
 */
export interface SceneFolder {
  id: string;
  name: string;
  containers: SceneContainer[];
  mapping: SceneMapping;
  updatedAt: number;
}

/** Optional cue trigger sent to a local Ghost Arcade OSC listener. */
export interface GhostArcadeCueLink {
  enabled: boolean;
  host: string;
  port: number;
  /** e.g. /ghost/vj/a/layer/1/clip/1 */
  address: string;
  /** Trigger values are normally 1.0 in Ghost Arcade's VJ OSC map. */
  value: number;
}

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
  followConfig?: FollowCueSettings;
  campfireConfig?: CampfireCueSettings;
  adBreakConfig?: AdBreakCueSettings;
  whackMoleConfig?: WhackMoleCueSettings;
  /** Per-cue look of the wall boxes, stat bars (hide / frame images) */
  boxStyles?: CueBoxStyles;
  /** Optional movable overlays rendered above the wall background. */
  sceneContainers?: SceneContainer[];
  /** Optional 4-corner surfaces and one shared drawing canvas for the Wall overlay. */
  sceneMapping?: SceneMapping;
  /** Disabled by default; used only when Ghost Arcade OSC integration is configured. */
  ghostArcadeLink?: GhostArcadeCueLink;
  statDeltaOnEnter?: Partial<GameStats>;
}

export interface ShowScript {
  title: string;
  subtitle: string;
  initialStats: GameStats;
  cues: SceneCue[];
  /** Reusable Scene Builder folders, local to this show file. */
  sceneFolders?: SceneFolder[];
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

export type FishStylePreset = 'mekong' | 'catfish' | 'koi' | 'neon' | 'custom';

export interface FishSnapshot {
  id: number;
  x: number;     // 0..1
  y: number;     // 0..1
  angle: number; // radians
  size: number;  // base size
  hue: number;
  scared: boolean;
}

/** What the Operator's click on a fish does: count it (+1) or show a miss */
export type FishClickResult = 'catch' | 'miss';

/** Broadcast to every floor canvas when the Operator clicks a fish */
export interface FishClickEvent {
  x: number; // 0..1 on the floor
  y: number; // 0..1 on the floor
  /** Id of the clicked fish (matches the Floor Projector's fish when live-synced) */
  fishId?: number;
  result: FishClickResult;
  timestamp: number;
}

/** Floating text shown on the floor when a fish is caught or missed */
export interface FloorCatchTextStyle {
  text: string;
  color: string;
  /** Pixels on the Floor Projector (previews scale it down) */
  fontSize: number;
}

export interface FloorRiverLayout {
  leftPercent: number;  // 0..80
  widthPercent: number; // 15..100
  flowSpeed: number;    // 0.2..3.0
  fishHitRadius: number; // 0.04..0.16 (normalized floor radius)
  fishStyle?: FishStylePreset;
  fishScale?: number; // 0.5..2.5
  fishImageSrc?: string;
  /** Degrees to rotate custom fish image so head aligns with swimming direction */
  fishImageRotationDeg?: number;
  /** Floating text on a catch (default "+1 FISH!") */
  catchText?: Partial<FloorCatchTextStyle>;
  /** Floating text on a miss (default "MISS!") */
  missText?: Partial<FloorCatchTextStyle>;
}

export interface CameraCalibrationConfig {
  mode: TrackingMode;
  poseTarget: PoseTarget;
  targetHex: string;
  tolerance: number;     // 10..150 (color distance)
  sensitivity: number;   // 10..100 (motion threshold inverse)
  minBlobArea: number;   // 5..400 pixels in 320x240 buffer
  mirrorX: boolean;
  /** Also look for faces (shown on the Operator camera view only) */
  detectFaces?: boolean;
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

export type TransitionType = 'cut' | 'fade' | 'fade_to_black';

export interface TransitionConfig {
  type: TransitionType;
  durationMs: number;
}

export interface ActiveTransitionEvent extends TransitionConfig {
  seq: number;
  startedAt: number;
}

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
  /** Default transition used when switching cues */
  transition: TransitionConfig;
  /** Latest triggered transition event for Wall & Floor visual effects */
  lastTransition: ActiveTransitionEvent | null;
  /** Live show/hide overrides for the current cue's follow objects (objectId -> visible) */
  followVisibility: Record<string, boolean>;
  /** Progress of the current campfire cue (null on other cues) */
  campfire: CampfireRuntimeState | null;
  /** Progress of the current ad-break cue (null on other cues) */
  adBreak: AdBreakRuntimeState | null;
  /** Progress of the current whack-a-mole cue (null on other cues) */
  whackMole: WhackMoleRuntimeState | null;
  clients: ConnectedClientsInfo;
  network: NetworkInfo;
  calibration: CalibrationConfig;
  script: ShowScript;
}
