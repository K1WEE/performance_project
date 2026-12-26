import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  Camera,
  CameraOff,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Droplet,
  Droplets,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Fish,
  Flame,
  Grid,
  GripHorizontal,
  GripVertical,
  HeartPulse,
  Home,
  Image as ImageIcon,
  Layers,
  Monitor,
  Music2,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  ScanFace,
  Settings,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  Upload,
  Users,
  Video,
  Volume2,
  Megaphone,
  Hammer,
} from 'lucide-react';
import type {
  AudioTarget,
  CalibrationConfig,
  CueMode,
  FishClickEvent,
  FishClickResult,
  FishStylePreset,
  FollowPersonUpdate,
  GameStats,
  MediaAsset,
  Point,
  PoseTarget,
  SceneCue,
  SfxName,
  StatKey,
  TrackingMode,
  TransitionConfig,
  TransitionType,
  WallBoxKey,
} from '@shared/types';
import { IDENTITY_CORNERS, computeHomography } from '@shared/homography';
import { normalizeAdBreakConfig } from '@shared/adBreak';
import { AdCatcher, bodiesToScreen } from '../lib/adCatcher';
import { StompDetector, normalizeWhackMoleConfig } from '@shared/whackMole';
import { moleElapsed, peopleOnFloor } from '../lib/moleTracking';
import { PersonTracker } from '@shared/personTracker';
import { FOLLOW_PLACEHOLDER_COLORS, isFollowObjectVisible } from '@shared/follow';
import {
  ArmSwipeDetector,
  bodyUnit,
  campfireAcceptsGesture,
  normalizeCampfireConfig,
  type ArmPose,
} from '@shared/campfire';
import { getBoxStyle, patchBoxStyle, resolveBoxScale } from '@shared/boxStyles';
import { useShowSocket } from '../lib/socket';
import { stageAudio } from '../lib/audioEngine';
import { StageCameraTracker } from '../lib/cameraTracker';
import { drawDetections, drawTag } from '../lib/drawDetections';
import { CueEditorModal } from '../components/CueEditorModal';
import { BoxScaleSlider } from '../components/BoxStyleEditorSection';
import { FollowControlPanel } from '../components/FollowControlPanel';
import { CampfireControlPanel, type CampfireGestureLog } from '../components/CampfireControlPanel';
import { AdBreakControlPanel } from '../components/AdBreakControlPanel';
import { WhackMoleControlPanel } from '../components/WhackMoleControlPanel';
import {
  CameraDetectionSummary,
  EMPTY_DETECTION_SUMMARY,
  type DetectionSummary,
} from '../components/CameraDetectionSummary';
import { StageMonitorPreview, type MonitorFeed } from '../components/StageMonitorPreview';
import { ObsAudioMixer } from '../components/ObsAudioMixer';
import { FloorRiverCanvas } from '../components/FloorRiverCanvas';
import { FloorTextStyleEditor } from '../components/FloorTextStyleEditor';

type SourcesTab = 'layers' | 'vote' | 'follow' | 'campfire' | 'ad' | 'mole' | 'floor';
type MixerTab = 'mixer' | 'stats' | 'sfx';
type SetupTab = 'transition' | 'camera' | 'warp' | 'network';
type PreviewFeed = MonitorFeed | 'camera';

interface SourceListItem {
  id: string;
  label: string;
  sublabel: string;
  icon: React.ReactNode;
  visible: boolean;
  canToggle: boolean;
  onToggle?: () => void;
  /** Wall HUD box behind this source: its size can be changed from the Properties strip */
  boxKey?: WallBoxKey;
}

const STAT_LIST: Array<{ key: StatKey; label: string; color: string; accent: string }> = [
  { key: 'hp', label: 'HP', color: 'text-rose-400', accent: 'accent-rose-500' },
  { key: 'water', label: 'Water', color: 'text-sky-400', accent: 'accent-sky-500' },
  { key: 'hunger', label: 'Hunger', color: 'text-amber-400', accent: 'accent-amber-500' },
  { key: 'arsenic', label: 'Arsenic', color: 'text-red-400', accent: 'accent-red-500' },
];

const MODE_BADGE: Record<CueMode, string> = {
  lobby: 'bg-sky-950/90 text-sky-300 border-sky-700/60',
  story: 'bg-indigo-950/90 text-indigo-300 border-indigo-700/60',
  vote: 'bg-amber-950/90 text-amber-300 border-amber-700/60',
  fishing: 'bg-emerald-950/90 text-emerald-300 border-emerald-700/60',
  follow: 'bg-violet-950/90 text-violet-300 border-violet-700/60',
  campfire: 'bg-orange-950/90 text-orange-300 border-orange-700/60',
  adbreak: 'bg-yellow-950/90 text-yellow-300 border-yellow-700/60',
  whackmole: 'bg-lime-950/90 text-lime-300 border-lime-700/60',
  ending: 'bg-rose-950/90 text-rose-300 border-rose-700/60',
};

const QUICK_SFX: Array<{ sfx: SfxName; label: string; icon: React.ReactNode }> = [
  { sfx: 'splash', label: 'Splash', icon: <Droplets className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" /> },
  { sfx: 'catch', label: 'Catch', icon: <Fish className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" /> },
  { sfx: 'warning', label: 'Warning', icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
  { sfx: 'heartbeat', label: 'Heartbeat', icon: <HeartPulse className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" /> },
  { sfx: 'vote_start', label: 'Vote', icon: <Bell className="w-3.5 h-3.5 text-violet-400" aria-hidden="true" /> },
  { sfx: 'ending', label: 'Ending', icon: <Music2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" /> },
];

/** The person nearest the camera (biggest body) — the one whose arm gestures count */
function pickPrimaryArms(arms: ArmPose[]): ArmPose | null {
  let best: ArmPose | null = null;
  let bestSize = 0;
  for (const a of arms) {
    const size = bodyUnit(a) ?? 0;
    if (size > bestSize) {
      best = a;
      bestSize = size;
    }
  }
  return best;
}

const GESTURE_FLASH: Record<'up' | 'side', string> = { up: 'SWEEP UP ↑', side: 'SWEEP ↔' };

const TRANSITION_LABELS: Record<TransitionType, string> = {
  cut: 'Cut',
  fade: 'Fade',
  fade_to_black: 'Fade to Black',
};

export const OperatorPage: React.FC = () => {
  const { socket, connected, state, lastSfx, floorPointers, syncedFish, lastFishClick } =
    useShowSocket('operator');
  const [uploadingFishImg, setUploadingFishImg] = useState(false);

  // OBS Studio Mode & Monitors
  const [studioMode, setStudioMode] = useState(true);
  const [previewCueIndex, setPreviewCueIndex] = useState<number>(0);
  const previewInitRef = useRef(false);
  const [previewFeed, setPreviewFeed] = useState<PreviewFeed>('wall');
  const [programFeed, setProgramFeed] = useState<MonitorFeed>('wall');
  const [tBarValue, setTBarValue] = useState<number>(0);

  // OBS Docks Tabs & Selected Source
  const [sourcesTab, setSourcesTab] = useState<SourcesTab>('layers');
  const [mixerTab, setMixerTab] = useState<MixerTab>('mixer');
  const [setupTab, setSetupTab] = useState<SetupTab>('transition');
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);

  // Resizable bottom dock height
  const [dockHeight, setDockHeight] = useState<number>(305);
  const resizingDockRef = useRef<{ startY: number; startH: number } | null>(null);

  // Existing Stage State
  const [warpTarget, setWarpTarget] = useState<'wall' | 'floor'>('floor');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [publicUrlInput, setPublicUrlInput] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [editingCueIndex, setEditingCueIndex] = useState<number | null>(null);
  const [dragCueIndex, setDragCueIndex] = useState<number | null>(null);
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>([]);

  // Camera Tracking State
  const [cameraActive, setCameraActive] = useState(false);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [trackerStatus, setTrackerStatus] = useState('กล้องยังไม่เปิด — กด Start Camera เพื่อเริ่ม Tracking');
  const [pickingColor, setPickingColor] = useState(false);
  const [draggingCamCorner, setDraggingCamCorner] = useState<number | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const camCanvasRef = useRef<HTMLCanvasElement>(null);
  const trackerRef = useRef<StageCameraTracker | null>(null);
  const personTrackerRef = useRef(new PersonTracker());
  const followCueIdRef = useRef<string | null>(null);
  const resetFollowOrderRef = useRef(false);
  const swipeDetectorRef = useRef(new ArmSwipeDetector());
  const campfireCueIdRef = useRef<string | null>(null);
  const adCatcherRef = useRef(new AdCatcher());
  const adCatchCountRef = useRef(0);
  const stompDetectorRef = useRef(new StompDetector());
  const gestureFlashRef = useRef<{ text: string; color: string; until: number } | null>(null);
  const [lastCampfireGesture, setLastCampfireGesture] = useState<CampfireGestureLog | null>(null);
  const detectionSummaryRef = useRef<DetectionSummary>(EMPTY_DETECTION_SUMMARY);
  const streamRef = useRef<MediaStream | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const lastSfxTsRef = useRef(0);
  const [manualPointer, setManualPointer] = useState<Point | null>(null);

  // Floor tab: what clicking a fish does, and the effect shown in its small river preview
  // (live clicks from the server + local "preview text" tests that never reach the floor)
  const [fishClickMode, setFishClickMode] = useState<FishClickResult>('catch');
  const [floorTabFishEvent, setFloorTabFishEvent] = useState<FishClickEvent | null>(null);
  const fishEventSeqRef = useRef(0);
  useEffect(() => {
    if (lastFishClick) setFloorTabFishEvent({ ...lastFishClick, timestamp: ++fishEventSeqRef.current });
  }, [lastFishClick]);

  const refreshMedia = async () => {
    try {
      const res = await fetch('/api/media');
      if (res.ok) {
        const list = (await res.json()) as MediaAsset[];
        setMediaAssets(list);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshMedia();
  }, []);

  // Initialize Preview cue to the next cue (or current if last) once state loads
  useEffect(() => {
    if (!state) return;
    const total = state.script.cues.length;
    if (!previewInitRef.current) {
      previewInitRef.current = true;
      setPreviewCueIndex(Math.min(state.currentCueIndex + 1, Math.max(0, total - 1)));
    } else if (previewCueIndex >= total) {
      setPreviewCueIndex(Math.max(0, total - 1));
    }
  }, [state?.script.cues.length, state?.currentCueIndex]);

  useEffect(() => {
    if (state?.network.publicUrl !== undefined && publicUrlInput === '') {
      setPublicUrlInput(state.network.publicUrl);
    }
  }, [state?.network.publicUrl]);

  useEffect(() => {
    const url = state?.network.activeVoteUrl;
    if (!url) return;
    void QRCode.toDataURL(url, { width: 280, margin: 1 }).then(setQrDataUrl);
  }, [state?.network.activeVoteUrl]);

  useEffect(() => {
    if (!state) return;
    const isOwner = state.audioTarget === 'operator';
    stageAudio.setVolume(state.masterVolume, !isOwner);
    if (isOwner) {
      stageAudio.setBgm(state.currentCue.audio.bgmSrc);
    } else {
      stageAudio.setBgm('');
    }
  }, [state?.audioTarget, state?.masterVolume, state?.currentCue.audio.bgmSrc]);

  useEffect(() => {
    if (!state || !lastSfx || lastSfx.timestamp === lastSfxTsRef.current) return;
    lastSfxTsRef.current = lastSfx.timestamp;
    if (state.audioTarget === 'operator') {
      stageAudio.playSfx(lastSfx.sfx);
    }
  }, [lastSfx, state?.audioTarget]);

  // Trigger a cue transition (respects Studio Mode staging)
  const triggerTransition = (override?: Partial<TransitionConfig>) => {
    const curr = stateRef.current;
    if (!curr) return;
    const total = curr.script.cues.length;
    const tx = override ?? curr.transition;

    if (studioMode) {
      const targetIdx =
        previewCueIndex !== curr.currentCueIndex
          ? previewCueIndex
          : Math.min(curr.currentCueIndex + 1, total - 1);
      socket.emit('operator:goToCue', { index: targetIdx, transition: tx });
      // Auto-stage next cue in Preview for smooth sequential show operation
      const nextPreview = Math.min(targetIdx + 1, total - 1);
      setPreviewCueIndex(nextPreview);
    } else {
      socket.emit('operator:nextCue', { transition: tx });
    }
  };

  // Spacebar shortcut -> Transition (in Studio Mode) or Next Cue
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingCueIndex !== null) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        triggerTransition();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [socket, editingCueIndex, studioMode, previewCueIndex]);

  // B = blood splatter on the wall, in any cue
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'KeyB' || editingCueIndex !== null) return;
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      socket.emit('operator:damageFlash');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [socket, editingCueIndex]);

  // Whack-a-mole hotkeys: 1-9 = hole number, numpad = same position as on the floor
  const moleLive = state?.currentCue.mode === 'whackmole';
  useEffect(() => {
    if (!moleLive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingCueIndex !== null || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const key = /^(Digit|Numpad)([1-9])$/.exec(e.code);
      if (!key) return;
      const n = Number(key[2]) - 1;
      // The numpad has 7-8-9 on top
      const hole = key[1] === 'Digit' ? n : (2 - Math.floor(n / 3)) * 3 + (n % 3);
      socket.emit('mole:whack', { hole });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [socket, moleLive, editingCueIndex]);

  // Resizable dock divider mouse listeners
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!resizingDockRef.current) return;
      const dy = resizingDockRef.current.startY - e.clientY;
      const maxH = Math.max(260, window.innerHeight - 240);
      const next = Math.max(200, Math.min(maxH, resizingDockRef.current.startH + dy));
      setDockHeight(next);
    };
    const onMouseUp = () => {
      resizingDockRef.current = null;
      document.body.style.cursor = '';
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  useEffect(() => {
    const mode = state?.calibration.cameraCalibration.mode;
    if (!cameraActive || !mode || !trackerRef.current) return;
    setTrackerStatus(`กำลังเตรียมโหมด ${mode}...`);
    void trackerRef.current.ensureModelReady(mode).then((msg) => setTrackerStatus(msg));
  }, [cameraActive, state?.calibration.cameraCalibration.mode]);

  const detectFacesOn = Boolean(state?.calibration.cameraCalibration.detectFaces);
  useEffect(() => {
    if (!cameraActive || !detectFacesOn || !trackerRef.current) return;
    void trackerRef.current.ensureFaceReady();
  }, [cameraActive, detectFacesOn]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    trackerRef.current?.reset();
    setCameraActive(false);
    setTrackerStatus('ปิดกล้องแล้ว');
  };

  const startCamera = async (deviceId?: string) => {
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 640 }, height: { ideal: 480 } }
          : { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      if (!trackerRef.current) {
        trackerRef.current = new StageCameraTracker();
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameras(devices.filter((d) => d.kind === 'videoinput'));
      setCameraActive(true);
      const mode = stateRef.current?.calibration.cameraCalibration.mode ?? 'mediapipe';
      const msg = await trackerRef.current.ensureModelReady(mode);
      setTrackerStatus(msg);
    } catch (err) {
      setTrackerStatus(
        `เปิดกล้องไม่สำเร็จ: ${err instanceof Error ? err.message : 'โปรดอนุญาตสิทธิ์กล้อง'}`
      );
    }
  };

  useEffect(() => adCatcherRef.current.attach(socket), [socket]);

  useEffect(() => {
    return () => {
      stopCamera();
      trackerRef.current?.dispose();
    };
  }, []);

  // Camera 30fps tracking loop (runs continuously regardless of which monitor feed is displayed)
  useEffect(() => {
    if (!cameraActive) return;
    let animId = 0;
    let lastProc = 0;

    const tick = (now: number) => {
      if (now - lastProc >= 33) {
        lastProc = now;
        const video = videoRef.current;
        const canvas = camCanvasRef.current;
        const cal = stateRef.current?.calibration.cameraCalibration;
        const tracker = trackerRef.current;

        if (video && canvas && cal && tracker && video.readyState >= 2) {
          const ctx = canvas.getContext('2d');
          const cw = canvas.width;
          const ch = canvas.height;
          if (ctx) {
            ctx.save();
            if (cal.mirrorX) {
              ctx.translate(cw, 0);
              ctx.scale(-1, 1);
            }
            ctx.drawImage(video, 0, 0, cw, ch);
            ctx.restore();

            const result = tracker.processFrame(video, cal, now);

            ctx.save();
            ctx.strokeStyle = '#3c6df0';
            ctx.lineWidth = 2.5;
            ctx.fillStyle = 'rgba(60, 109, 240, 0.14)';
            ctx.beginPath();
            cal.corners.forEach((pt, idx) => {
              const px = pt.x * cw;
              const py = pt.y * ch;
              if (idx === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            const labels = ['TL', 'TR', 'BR', 'BL'];
            cal.corners.forEach((pt, idx) => {
              const px = pt.x * cw;
              const py = pt.y * ch;
              ctx.fillStyle = '#3c6df0';
              ctx.beginPath();
              ctx.arc(px, py, 8, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#ffffff';
              ctx.font = 'bold 9px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(labels[idx], px, py);
            });

            drawDetections(ctx, result, cw, ch);
            detectionSummaryRef.current = {
              at: Date.now(),
              mode: cal.mode,
              bodies: result.bodies.length,
              faces: result.faces.length,
              facesEnabled: Boolean(cal.detectFaces),
              faceStatus: tracker.getFaceStatus(),
              pointerLabels: result.debugPoints.map((dp) => dp.label),
            };

            const liveCue = stateRef.current?.currentCue;
            const followObjects =
              liveCue?.mode === 'follow' ? liveCue.followConfig?.objects ?? [] : null;
            if (liveCue && followObjects) {
              if (followCueIdRef.current !== liveCue.id || resetFollowOrderRef.current) {
                personTrackerRef.current.reset();
                followCueIdRef.current = liveCue.id;
                resetFollowOrderRef.current = false;
              }
              const tracked = personTrackerRef.current.update(result.people, now, followObjects.length);
              const people: FollowPersonUpdate[] = [];
              for (const person of tracked) {
                const obj = person.slot !== null ? followObjects[person.slot] : undefined;
                if (obj) {
                  people.push({ objectId: obj.id, trackId: person.trackId, x: person.x, y: person.y });
                }
                const px = person.camX * cw;
                const py = person.camY * ch;
                ctx.fillStyle = obj
                  ? FOLLOW_PLACEHOLDER_COLORS[person.slot! % FOLLOW_PLACEHOLDER_COLORS.length]
                  : '#94a3b8';
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(px, py, 9, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                drawTag(
                  ctx,
                  obj ? `Object ${person.slot! + 1}: ${obj.label}` : 'ไม่มี Object ว่าง',
                  px + 12,
                  py - 4,
                  obj ? FOLLOW_PLACEHOLDER_COLORS[person.slot! % FOLLOW_PLACEHOLDER_COLORS.length] : '#64748b'
                );
              }
              socket.volatile.emit('follow:people', { people });
            } else {
              followCueIdRef.current = null;
            }

            // CAMPFIRE: fast arm sweeps of the nearest person move the scene on
            if (liveCue?.mode === 'campfire') {
              if (campfireCueIdRef.current !== liveCue.id) {
                swipeDetectorRef.current.reset();
                campfireCueIdRef.current = liveCue.id;
              }
              const arms = pickPrimaryArms(result.arms);
              const sensitivity = normalizeCampfireConfig(liveCue.campfireConfig).swipeSensitivity;
              const swipe = swipeDetectorRef.current.update(arms, now, sensitivity);
              for (const wrist of [arms?.leftWrist, arms?.rightWrist]) {
                if (!wrist) continue;
                ctx.fillStyle = '#f97316';
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(wrist.x * cw, wrist.y * ch, 8, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
              }
              if (swipe) {
                const phase = stateRef.current?.campfire?.phase;
                const accepted = phase ? campfireAcceptsGesture(phase, swipe.gesture) : false;
                if (accepted) socket.emit('campfire:gesture', { gesture: swipe.gesture });
                setLastCampfireGesture({ ...swipe, at: Date.now(), accepted });
                gestureFlashRef.current = {
                  text: `${GESTURE_FLASH[swipe.gesture]}${accepted ? '' : ' (ไม่นับ)'}`,
                  color: accepted ? '#16a34a' : '#b45309',
                  until: now + 800,
                };
              }
              const flash = gestureFlashRef.current;
              if (flash && flash.until > now) {
                drawTag(ctx, flash.text, cw / 2 - 50, 26, flash.color);
              }
            } else {
              campfireCueIdRef.current = null;
            }

            // AD BREAK: falling objects that touch the performer's body count as caught
            if (liveCue?.mode === 'adbreak') {
              const adConfig = normalizeAdBreakConfig(liveCue.adBreakConfig);
              const adRunId = stateRef.current?.adBreak?.cueId === liveCue.id ? stateRef.current.adBreak.runId : null;
              const H = computeHomography(cal.corners, IDENTITY_CORNERS);
              const screenBodies = bodiesToScreen(result.bodies, H);
              const caught = adCatcherRef.current.update(screenBodies, adConfig, adRunId, now);
              adCatchCountRef.current += caught.length;
              if (adConfig.showBodyOutline) {
                socket.volatile.emit('ad:bodies', { bodies: screenBodies });
              }
              if (caught.length > 0) {
                gestureFlashRef.current = { text: `รับได้ +${caught.length}`, color: '#16a34a', until: now + 600 };
              }
              const flash = gestureFlashRef.current;
              if (flash && flash.until > now) drawTag(ctx, flash.text, cw / 2 - 40, 26, flash.color);
            }

            // WHACK-A-MOLE: shadows under people on the floor, and feet on moles
            if (liveCue?.mode === 'whackmole') {
              const moleConfig = normalizeWhackMoleConfig(liveCue.whackMoleConfig);
              const game = stateRef.current?.whackMole;
              const people = peopleOnFloor(result, computeHomography(cal.corners, IDENTITY_CORNERS));
              if (moleConfig.showShadow) socket.volatile.emit('mole:shadows', { people });
              if (game?.cueId === liveCue.id && game.phase === 'playing') {
                const feet = people.flatMap((p) => p.feet);
                const moleIds = stompDetectorRef.current.update(feet, game.moles, moleElapsed(game), moleConfig);
                if (moleIds.length > 0) {
                  socket.emit('mole:stomp', { runId: game.runId, moleIds });
                  gestureFlashRef.current = { text: `เหยียบโดน +${moleIds.length}`, color: '#16a34a', until: now + 600 };
                }
              } else {
                stompDetectorRef.current.reset();
              }
              const flash = gestureFlashRef.current;
              if (flash && flash.until > now) drawTag(ctx, flash.text, cw / 2 - 40, 26, flash.color);
            }
            ctx.restore();

            if (result.pointers.length > 0) {
              socket.emit('floor:pointers', { pointers: result.pointers });
            }
          }
        }
      }
      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [cameraActive, socket]);

  const updateCalibration = (updater: (prev: CalibrationConfig) => CalibrationConfig) => {
    if (!state) return;
    const next = updater(structuredClone(state.calibration));
    socket.emit('operator:updateCalibration', next);
  };

  const saveScript = async (nextCues: SceneCue[]) => {
    if (!state) return;
    const nextScript = { ...state.script, cues: nextCues };
    await fetch('/api/script', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nextScript),
    });
  };

  const updateCueByIndex = (cueIdx: number, updater: (cue: SceneCue) => SceneCue) => {
    if (!state || !state.script.cues[cueIdx]) return;
    const nextCues = state.script.cues.map((c, i) =>
      i === cueIdx ? updater(structuredClone(c)) : c
    );
    void saveScript(nextCues);
  };

  const moveCueToSlot = (from: number, slot: number) => {
    if (!state) return;
    const to = slot > from ? slot - 1 : slot;
    if (to === from || to < 0 || to >= state.script.cues.length) return;
    const next = [...state.script.cues];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    void saveScript(next);
  };

  const endCueDrag = () => {
    setDragCueIndex(null);
    setDropSlot(null);
  };

  const handleUploadMedia = async (file: File): Promise<MediaAsset | null> => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/media/upload', { method: 'POST', body: fd });
    if (!res.ok) return null;
    await refreshMedia();
    const data = (await res.json()) as { filename: string; url: string; size: number };
    const ext = file.name.toLowerCase();
    const kind = ext.match(/\.(mp4|webm|mov|m4v)$/)
      ? 'video'
      : ext.match(/\.(mp3|wav|ogg|m4a)$/)
      ? 'audio'
      : 'image';
    return { filename: data.filename, url: data.url, kind, size: data.size, uploadedAt: Date.now() };
  };

  const savePublicUrl = async () => {
    await fetch('/api/network-info', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publicUrl: publicUrlInput }),
    });
  };

  const emitManualFloorPointDirect = (pt: Point) => {
    setManualPointer(pt);
    socket.emit('floor:pointers', {
      pointers: [{ id: 'manual-op', x: pt.x, y: pt.y, source: 'manual', label: 'Operator' }],
    });
  };

  const handleCamMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!state || !camCanvasRef.current) return;
    const rect = camCanvasRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    if (pickingColor && videoRef.current && trackerRef.current) {
      const hex = trackerRef.current.sampleColorAt(
        videoRef.current,
        nx,
        ny,
        state.calibration.cameraCalibration.mirrorX
      );
      updateCalibration((c) => {
        c.cameraCalibration.targetHex = hex;
        return c;
      });
      setPickingColor(false);
      return;
    }

    const corners = state.calibration.cameraCalibration.corners;
    let bestIdx = -1;
    let bestDist = 0.08;
    corners.forEach((pt, idx) => {
      const d = Math.hypot(pt.x - nx, pt.y - ny);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    if (bestIdx !== -1) {
      setDraggingCamCorner(bestIdx);
    }
  };

  const handleCamMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (draggingCamCorner === null || !camCanvasRef.current) return;
    const rect = camCanvasRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    updateCalibration((c) => {
      c.cameraCalibration.corners[draggingCamCorner] = { x: nx, y: ny };
      return c;
    });
  };

  if (!state) {
    return (
      <div className="obs-theme w-screen h-screen flex items-center justify-center font-display font-bold tracking-wider text-[#98a0b3]">
        Connecting to Stage Server (Mekong Studio Console)...
      </div>
    );
  }

  const { currentCue, stats, vote, calibration } = state;
  const safePreviewIndex = Math.max(0, Math.min(previewCueIndex, state.script.cues.length - 1));
  const previewCue = state.script.cues[safePreviewIndex] ?? currentCue;

  // Which cue the Sources dock & Properties toolbar inspect:
  // In Studio Mode -> the selected Preview cue (or Live cue if they match); otherwise Live cue.
  const inspectedCueIndex = studioMode ? safePreviewIndex : state.currentCueIndex;
  const inspectedCue = state.script.cues[inspectedCueIndex] ?? currentCue;
  const isInspectingLive = inspectedCueIndex === state.currentCueIndex;

  const activeWarp = warpTarget === 'wall' ? calibration.wallWarp : calibration.floorWarp;
  const activeFloorPointers =
    Date.now() - floorPointers.timestamp < 500 ? floorPointers.pointers : [];
  const imageAssets = mediaAssets.filter((a) => a.kind === 'image');

  const toggleBoxHidden = (boxKey: WallBoxKey) => {
    updateCueByIndex(inspectedCueIndex, (cue) => {
      const boxes = cue.boxStyles?.boxes ?? {};
      const currHidden = Boolean(boxes[boxKey]?.hidden);
      cue.boxStyles = {
        ...cue.boxStyles,
        boxes: {
          ...boxes,
          [boxKey]: { ...boxes[boxKey], hidden: !currHidden },
        },
      };
      return cue;
    });
  };

  const boxSizeTag = (boxKey: WallBoxKey) => {
    const scale = resolveBoxScale(getBoxStyle(inspectedCue, boxKey));
    return scale === 1 ? '' : ` • ${Math.round(scale * 100)}%`;
  };

  const setBoxScale = (boxKey: WallBoxKey, scale: number | undefined) => {
    updateCueByIndex(inspectedCueIndex, (cue) => {
      cue.boxStyles = patchBoxStyle(cue.boxStyles, boxKey, { scale });
      return cue;
    });
  };

  const applyBoxScaleToAllCues = (boxKey: WallBoxKey) => {
    const scale = getBoxStyle(inspectedCue, boxKey).scale;
    void saveScript(
      state.script.cues.map((cue) => ({
        ...cue,
        boxStyles: patchBoxStyle(cue.boxStyles, boxKey, { scale }),
      }))
    );
  };

  // Build OBS Sources list for the inspected cue
  const sourceItems: SourceListItem[] = [
    {
      id: 'wall-media',
      label: 'Wall Media',
      sublabel:
        inspectedCue.wallMedia.type === 'builtin'
          ? `Preset: ${inspectedCue.wallMedia.builtinPreset ?? 'day1'}`
          : `${inspectedCue.wallMedia.type.toUpperCase()}`,
      icon:
        inspectedCue.wallMedia.type === 'video' ? (
          <Video className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
        ) : (
          <ImageIcon className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
        ),
      visible: true,
      canToggle: false,
    },
    ...(inspectedCue.mode !== 'lobby' && inspectedCue.mode !== 'ending'
      ? ([
          {
            id: 'hud-telemetry',
            label: 'HUD: Telemetry',
            sublabel: `HP / Water / Hunger / Arsenic${boxSizeTag('telemetry')}`,
            boxKey: 'telemetry',
            icon: <Sliders className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />,
            visible: !getBoxStyle(inspectedCue, 'telemetry').hidden,
            canToggle: true,
            onToggle: () => toggleBoxHidden('telemetry'),
          },
          {
            id: 'hud-clock',
            label: 'HUD: Day & Clock',
            sublabel: `Day ${inspectedCue.day} • ${inspectedCue.timeLabel}${boxSizeTag('clock')}`,
            boxKey: 'clock',
            icon: <Monitor className="w-3.5 h-3.5 text-indigo-400" aria-hidden="true" />,
            visible: !getBoxStyle(inspectedCue, 'clock').hidden,
            canToggle: true,
            onToggle: () => toggleBoxHidden('clock'),
          },
          {
            id: 'hud-banner',
            label: 'HUD: Narrative Banner',
            sublabel: `${inspectedCue.overlayText.headline || 'No headline'}${boxSizeTag('banner')}`,
            boxKey: 'banner',
            icon: <Layers className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />,
            visible: !getBoxStyle(inspectedCue, 'banner').hidden,
            canToggle: true,
            onToggle: () => toggleBoxHidden('banner'),
          },
          {
            id: 'hud-qr',
            label: 'QR Badge (Wall Corner)',
            sublabel: `${state.showQrBadge ? 'Global ON' : 'Global OFF'}${boxSizeTag('qrBadge')}`,
            boxKey: 'qrBadge',
            icon: <QrCode className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />,
            visible: state.showQrBadge && !getBoxStyle(inspectedCue, 'qrBadge').hidden,
            canToggle: true,
            onToggle: () => {
              if (isInspectingLive) {
                socket.emit('operator:setShowQrBadge', { show: !state.showQrBadge });
              } else {
                toggleBoxHidden('qrBadge');
              }
            },
          },
        ] as SourceListItem[])
      : []),
    ...(inspectedCue.voteConfig
      ? ([
          {
            id: 'hud-vote',
            label: 'Kahoot Vote Overlay',
            sublabel: `${inspectedCue.voteConfig.options.length} choices • ${inspectedCue.voteConfig.durationSec}s${boxSizeTag('vote')}`,
            boxKey: 'vote',
            icon: <Sparkles className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />,
            visible: !getBoxStyle(inspectedCue, 'vote').hidden,
            canToggle: true,
            onToggle: () => toggleBoxHidden('vote'),
          },
        ] as SourceListItem[])
      : []),
    ...(inspectedCue.mode === 'follow' && inspectedCue.followConfig
      ? inspectedCue.followConfig.objects.map((obj, idx) => {
          const vis = isInspectingLive
            ? isFollowObjectVisible(obj, state.followVisibility)
            : obj.visibleOnEnter;
          return {
            id: `follow-${obj.id}`,
            label: `Follow #${idx + 1}: ${obj.label}`,
            sublabel: `${inspectedCue.followConfig?.display.toUpperCase()} • ${inspectedCue.followConfig?.followStyle}`,
            icon: <ScanFace className="w-3.5 h-3.5 text-violet-400" aria-hidden="true" />,
            visible: vis,
            canToggle: true,
            onToggle: () => {
              if (isInspectingLive) {
                socket.emit('operator:setFollowVisible', { visible: !vis, objectId: obj.id });
              } else {
                updateCueByIndex(inspectedCueIndex, (cue) => {
                  const target = cue.followConfig?.objects.find((o) => o.id === obj.id);
                  if (target) target.visibleOnEnter = !target.visibleOnEnter;
                  return cue;
                });
              }
            },
          };
        })
      : []),
    ...(inspectedCue.mode === 'campfire'
      ? (() => {
          const cf = normalizeCampfireConfig(inspectedCue.campfireConfig);
          return [
            {
              id: 'campfire',
              label: 'Campfire: ก่อไฟปิ้งปลา',
              sublabel: `${cf.display.toUpperCase()} • ฟืน ${cf.woodPositions.length} • ปิ้ง ${cf.grillSec}s • กิน ${cf.biteCount} คำ`,
              icon: <Flame className="w-3.5 h-3.5 text-orange-400" aria-hidden="true" />,
              visible: true,
              canToggle: false,
            },
          ] as SourceListItem[];
        })()
      : []),
    ...(inspectedCue.mode === 'adbreak'
      ? (() => {
          const ad = normalizeAdBreakConfig(inspectedCue.adBreakConfig);
          return [
            {
              id: 'adbreak',
              label: 'Ad Break: โฆษณาคั่น',
              sublabel: `${ad.display.toUpperCase()} • ${ad.durationSec}s • ของ ${ad.objects.length} แบบ • สูงสุด ${ad.maxOnScreen} ชิ้น`,
              icon: <Megaphone className="w-3.5 h-3.5 text-yellow-400" aria-hidden="true" />,
              visible: true,
              canToggle: false,
            },
          ] as SourceListItem[];
        })()
      : []),
    ...(inspectedCue.mode === 'whackmole'
      ? (() => {
          const mole = normalizeWhackMoleConfig(inspectedCue.whackMoleConfig);
          return [
            {
              id: 'whackmole',
              label: 'Whack-a-Mole: ตีตุ่น',
              sublabel: `FLOOR • เตรียมตัว ${mole.prepSec}s + เล่น ${mole.playSec}s • ตุ่นอยู่ ${mole.staySecMin}–${mole.staySecMax}s`,
              icon: <Hammer className="w-3.5 h-3.5 text-lime-400" aria-hidden="true" />,
              visible: true,
              canToggle: false,
            },
          ] as SourceListItem[];
        })()
      : []),
    {
      id: 'floor-fishing',
      label: 'Floor: River & Fishing',
      sublabel: `${inspectedCue.floorSettings.fishCount} fish • Toxic ${inspectedCue.floorSettings.riverContamination}%`,
      icon: <Fish className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />,
      visible: inspectedCue.floorSettings.fishingActive,
      canToggle: true,
      onToggle: () =>
        updateCueByIndex(inspectedCueIndex, (cue) => {
          cue.floorSettings.fishingActive = !cue.floorSettings.fishingActive;
          return cue;
        }),
    },
  ];

  const selectedSource = sourceItems.find((s) => s.id === selectedSourceId) ?? null;

  const addNewCue = () => {
    const newCue: SceneCue = {
      id: `cue-${Date.now()}`,
      title: `New Scene ${state.script.cues.length + 1}`,
      day: 1,
      timeLabel: '12:00',
      mode: 'story',
      wallMedia: { type: 'builtin', src: '', builtinPreset: 'day1' },
      overlayText: { headline: 'ฉากใหม่', subtitle: '', alertLevel: 'none' },
      floorSettings: {
        riverContamination: 20,
        fishCount: 8,
        fishingActive: false,
        fishRewardDelta: { hunger: 15 },
      },
      audio: {},
    };
    void saveScript([...state.script.cues, newCue]);
  };

  const deleteSelectedCue = () => {
    if (state.script.cues.length <= 1) return;
    const cue = state.script.cues[inspectedCueIndex];
    if (!cue) return;
    if (!window.confirm(`ลบฉาก "${cue.title}" ใช่ไหม?`)) return;
    void saveScript(state.script.cues.filter((_, i) => i !== inspectedCueIndex));
  };

  return (
    <div
      className="obs-theme h-screen w-screen flex flex-col overflow-hidden select-none text-[12px]"
      onClick={() => stageAudio.unlock()}
    >
      {/* Hidden video element always kept mounted for live tracking */}
      <video ref={videoRef} playsInline muted className="hidden" />

      {/* =====================================================================
          TOP OBS MENU / TITLE BAR
          ===================================================================== */}
      <header className="h-8 shrink-0 bg-[#21242d] border-b border-[#111318] px-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <a
            href="/"
            title="กลับหน้า Launcher"
            className="flex items-center gap-1.5 text-[#c7cddb] hover:text-white transition-colors px-1.5 py-0.5 rounded hover:bg-[#313544]"
          >
            <Home className="w-3.5 h-3.5 text-[#4e7cf5]" aria-hidden="true" />
            <span className="font-display font-bold text-xs tracking-wider text-white">
              MEKONG STUDIO
            </span>
          </a>
          <span className="text-[#4a5064] hidden sm:inline">|</span>
          <span className="text-[11px] text-[#98a0b3] truncate hidden sm:inline">
            Profile: <span className="text-[#dce1ec] font-medium">{state.script.title}</span>
          </span>
          <span className="text-[#4a5064] hidden md:inline">•</span>
          <span className="text-[11px] text-[#98a0b3] hidden md:inline font-mono">
            Scenes: {state.script.cues.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold flex items-center gap-1 border ${
              connected
                ? 'bg-emerald-950/70 border-emerald-700/60 text-emerald-300'
                : 'bg-red-950/80 border-red-700/60 text-red-300'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                connected ? 'bg-emerald-400' : 'bg-red-500 animate-pulse'
              }`}
            />
            {connected ? 'SERVER ON' : 'OFFLINE'}
          </span>

          {state.blackout && (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-extrabold bg-red-600 text-white animate-pulse">
              BLACKOUT
            </span>
          )}

          <button
            onClick={() => window.open('/vote', '_blank', 'width=420,height=780')}
            className="obs-btn px-2 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1"
            title="เปิดหน้าโหวตทดสอบ"
          >
            <Users className="w-3 h-3 text-violet-400" aria-hidden="true" />
            <span className="hidden sm:inline">Vote</span>
            <span className="font-mono text-violet-300 tabular-nums">{state.clients.voters}</span>
          </button>
          <a
            href="/scene-builder"
            className="obs-btn px-2 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1"
            title="เปิด Scene Builder: ลากวางกองไฟ/สื่อเป็น container และตั้ง Ghost Arcade OSC"
          >
            <Layers className="w-3 h-3 text-amber-300" aria-hidden="true" />
            <span className="hidden sm:inline">Scene Builder</span>
          </a>
        </div>
      </header>

      {/* =====================================================================
          TOP VIEWPORT AREA: STUDIO MODE (PREVIEW + TRANSITION + PROGRAM)
          ===================================================================== */}
      <div className="flex-1 min-h-0 bg-[#15171d] px-2.5 py-2 flex items-stretch gap-2.5 overflow-hidden">
        {/* LEFT MONITOR: PREVIEW (Visible in Studio Mode; Camera canvas lives here so it never unmounts) */}
        <div
          className={
            studioMode
              ? 'flex-1 min-w-0 flex flex-col overflow-hidden'
              : previewFeed === 'camera'
              ? 'flex-1 min-w-0 flex flex-col overflow-hidden'
              : 'hidden'
          }
        >
          <div className="flex items-center justify-between gap-2 pb-1 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
              <span className="text-[11px] font-bold text-[#dce1ec] truncate">
                Preview:{' '}
                <span className="text-emerald-300 font-semibold">
                  {previewFeed === 'camera'
                    ? 'Camera Tracking'
                    : `#${String(safePreviewIndex + 1).padStart(2, '0')} ${previewCue.title}`}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-0.5 bg-[#1e212a] border border-[#2f3442] rounded p-0.5 shrink-0">
              {(
                [
                  ['wall', 'Wall'],
                  ['floor', 'Floor'],
                  ['dual', 'Dual'],
                  ['camera', 'Cam'],
                ] as Array<[PreviewFeed, string]>
              ).map(([feedId, label]) => (
                <button
                  key={feedId}
                  onClick={() => setPreviewFeed(feedId)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold flex items-center gap-1 transition-colors ${
                    previewFeed === feedId
                      ? 'bg-[#2f5cd4] text-white'
                      : 'text-[#98a0b3] hover:text-white'
                  }`}
                >
                  {feedId === 'camera' && cameraActive && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  )}
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 flex items-center justify-center bg-[#0d0f14] border border-[#2a2e3b] rounded overflow-hidden relative">
            {/* Persistent Camera Tracking Canvas (kept mounted so tracking stays live!) */}
            <div
              className={
                previewFeed === 'camera'
                  ? 'relative w-full h-full flex items-center justify-center bg-black'
                  : 'hidden'
              }
            >
              <canvas
                ref={camCanvasRef}
                width={640}
                height={480}
                onMouseDown={handleCamMouseDown}
                onMouseMove={handleCamMouseMove}
                onMouseUp={() => setDraggingCamCorner(null)}
                onMouseLeave={() => setDraggingCamCorner(null)}
                className={`max-w-full max-h-full aspect-[4/3] object-contain ${
                  pickingColor ? 'cursor-crosshair' : 'cursor-pointer'
                }`}
              />
              {!cameraActive && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 text-center p-4 bg-[#101218]/90">
                  <Camera className="w-8 h-8 text-[#5c647a]" aria-hidden="true" />
                  <p className="text-xs text-[#98a0b3] max-w-xs leading-relaxed">
                    กล้อง Tracking ยังไม่ได้เปิด — กดปุ่มด้านล่างเพื่อเปิดกล้องและลากหมุด 4 มุม (TL/TR/BR/BL)
                  </p>
                  <button
                    onClick={() => void startCamera(selectedCameraId || undefined)}
                    className="obs-btn-primary px-3.5 py-1.5 rounded text-xs font-bold flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" /> Start Camera Tracking
                  </button>
                </div>
              )}
              {cameraActive && (
                <div className="pointer-events-none absolute bottom-1.5 left-2 bg-black/75 text-[10px] font-mono text-sky-300 px-2 py-0.5 rounded border border-sky-500/30">
                  {trackerStatus}
                </div>
              )}
            </div>

            {/* Wall / Floor / Dual Preview Monitor */}
            {previewFeed !== 'camera' && (
              <div className="w-full h-full flex items-center justify-center p-1">
                <div className="aspect-video max-h-full max-w-full w-full relative rounded-xs overflow-hidden shadow-lg border border-[#2c3140]">
                  <StageMonitorPreview
                    cue={previewCue}
                    state={state}
                    feed={previewFeed}
                    variant="preview"
                    qrDataUrl={qrDataUrl}
                  />
                  {/* T-Bar manual preview fade indicator */}
                  {tBarValue > 0 && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-[#3c6df0]/25 flex items-center justify-center"
                      style={{ opacity: tBarValue / 100 }}
                    >
                      <span className="bg-black/80 text-white font-mono text-xs font-bold px-2.5 py-1 rounded">
                        TRANSITION {tBarValue}%
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* CENTER STRIP: OBS STUDIO MODE TRANSITION CONTROLS */}
        {studioMode && (
          <div className="w-[140px] shrink-0 flex flex-col justify-center gap-2 px-1">
            <button
              onClick={() => triggerTransition()}
              title="ยิงฉาก Preview ขึ้นเวทีจริง (Space)"
              className="obs-btn-primary py-2 px-2.5 rounded text-xs font-bold tracking-wide shadow flex items-center justify-center gap-1.5"
            >
              <span>Transition</span>
            </button>

            <div className="text-[10px] font-semibold text-[#98a0b3] text-center uppercase tracking-wider pt-1">
              Quick Transitions
            </div>

            <button
              onClick={() => triggerTransition({ type: 'cut', durationMs: 0 })}
              className={`obs-btn py-1.5 px-2 rounded text-[11px] font-medium truncate ${
                state.transition.type === 'cut' ? 'border-[#4e7cf5] text-white' : ''
              }`}
            >
              Cut
            </button>
            <button
              onClick={() =>
                triggerTransition({ type: 'fade', durationMs: state.transition.durationMs || 300 })
              }
              className={`obs-btn py-1.5 px-2 rounded text-[11px] font-medium truncate ${
                state.transition.type === 'fade' ? 'border-[#4e7cf5] text-white' : ''
              }`}
            >
              Fade ({state.transition.durationMs}ms)
            </button>
            <button
              onClick={() =>
                triggerTransition({
                  type: 'fade_to_black',
                  durationMs: state.transition.durationMs || 300,
                })
              }
              className={`obs-btn py-1.5 px-2 rounded text-[11px] font-medium truncate ${
                state.transition.type === 'fade_to_black' ? 'border-[#4e7cf5] text-white' : ''
              }`}
            >
              Fade to Black
            </button>

            {/* OBS T-Bar Slider */}
            <div className="pt-1 space-y-1">
              <input
                aria-label="Transition T-Bar"
                type="range"
                min={0}
                max={100}
                value={tBarValue}
                onChange={(e) => setTBarValue(Number(e.target.value))}
                onMouseUp={() => {
                  if (tBarValue >= 80) {
                    triggerTransition();
                  }
                  setTBarValue(0);
                }}
                onTouchEnd={() => {
                  if (tBarValue >= 80) {
                    triggerTransition();
                  }
                  setTBarValue(0);
                }}
                title="ลากไปสุดด้านขวาเพื่อสั่ง Transition"
                className="w-full accent-[#4e7cf5] cursor-ew-resize"
              />
              <div className="flex justify-between text-[9px] font-mono text-[#7c8497]">
                <span>PRV</span>
                <span>T-BAR</span>
                <span>PGM</span>
              </div>
            </div>
          </div>
        )}

        {/* RIGHT MONITOR: LIVE PROGRAM OUTPUT */}
        <div
          className={
            !studioMode && previewFeed === 'camera'
              ? 'hidden'
              : 'flex-1 min-w-0 flex flex-col overflow-hidden'
          }
        >
          <div className="flex items-center justify-between gap-2 pb-1 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="w-2 h-2 rounded-full bg-red-500 shadow-[0_0_6px_#ef4444] shrink-0" />
              <span className="text-[11px] font-bold text-[#dce1ec] truncate">
                Program:{' '}
                <span className="text-white font-semibold">
                  #{String(state.currentCueIndex + 1).padStart(2, '0')} {currentCue.title}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-0.5 bg-[#1e212a] border border-[#2f3442] rounded p-0.5 shrink-0">
              {(
                [
                  ['wall', 'Wall'],
                  ['floor', 'Floor'],
                  ['dual', 'Dual'],
                ] as Array<[MonitorFeed, string]>
              ).map(([feedId, label]) => (
                <button
                  key={feedId}
                  onClick={() => setProgramFeed(feedId)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold transition-colors ${
                    programFeed === feedId
                      ? 'bg-red-600 text-white'
                      : 'text-[#98a0b3] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
              {!studioMode && (
                <button
                  onClick={() => setPreviewFeed('camera')}
                  className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-[#98a0b3] hover:text-white flex items-center gap-1"
                >
                  {cameraActive && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                  Cam
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-0 flex items-center justify-center bg-[#0d0f14] border border-[#2a2e3b] rounded overflow-hidden p-1">
            <div className="aspect-video max-h-full max-w-full w-full relative rounded-xs overflow-hidden shadow-lg border border-[#2c3140]">
              <StageMonitorPreview
                cue={currentCue}
                state={state}
                feed={programFeed}
                variant="program"
                qrDataUrl={qrDataUrl}
                transition={state.lastTransition}
                syncedFish={syncedFish}
                floorPointers={activeFloorPointers}
                manualPointer={manualPointer}
                onManualFloorPointer={emitManualFloorPointDirect}
                onManualFloorLeave={() => setManualPointer(null)}
                fishClickEvent={lastFishClick}
              />
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          RESIZABLE HORIZONTAL SPLITTER + OBS PROPERTIES STRIP
          ===================================================================== */}
      <div
        role="separator"
        aria-orientation="horizontal"
        title="ลากขึ้น-ลงเพื่อปรับขนาดจอ Preview กับแถบ Dock ด้านล่าง"
        onMouseDown={(e) => {
          resizingDockRef.current = { startY: e.clientY, startH: dockHeight };
          document.body.style.cursor = 'row-resize';
        }}
        className="h-1.5 shrink-0 bg-[#14161c] hover:bg-[#3c6df0]/80 transition-colors cursor-row-resize flex items-center justify-center group"
      >
        <GripHorizontal
          className="w-4 h-3 text-[#4b5266] group-hover:text-white"
          aria-hidden="true"
        />
      </div>

      <div className="h-8 shrink-0 bg-[#232630] border-y border-[#111318] px-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-medium text-[#b5bccd] truncate max-w-[220px]">
            {selectedSource ? selectedSource.label : 'No source selected'}
          </span>
          <span className="text-[#3e4454]">|</span>
          <button
            onClick={() => setEditingCueIndex(inspectedCueIndex)}
            className="flex items-center gap-1 text-[11px] font-medium text-[#dce1ec] hover:text-white hover:bg-[#343948] px-2 py-0.5 rounded transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-[#98a0b3]" aria-hidden="true" />
            Properties
          </button>
          {selectedSource?.canToggle && selectedSource.onToggle && (
            <button
              onClick={selectedSource.onToggle}
              className="flex items-center gap-1 text-[11px] font-medium text-[#dce1ec] hover:text-white hover:bg-[#343948] px-2 py-0.5 rounded transition-colors"
            >
              {selectedSource.visible ? (
                <Eye className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              ) : (
                <EyeOff className="w-3.5 h-3.5 text-[#7c8497]" aria-hidden="true" />
              )}
              {selectedSource.visible ? 'Hide' : 'Show'}
            </button>
          )}
          {selectedSource?.boxKey && (
            <>
              <span className="text-[#3e4454]">|</span>
              <span className="text-[11px] font-medium text-[#98a0b3] shrink-0">ขนาด</span>
              <BoxScaleSlider
                key={`${inspectedCueIndex}-${selectedSource.boxKey}`}
                name={selectedSource.label}
                value={getBoxStyle(inspectedCue, selectedSource.boxKey).scale}
                onChange={(scale) => setBoxScale(selectedSource.boxKey!, scale)}
                commitDelayMs={200}
                className="w-48 min-w-[150px]"
              />
              <button
                onClick={() => applyBoxScaleToAllCues(selectedSource.boxKey!)}
                title="ใช้ขนาดกล่องนี้กับทุกฉาก"
                className="shrink-0 text-[10.5px] font-medium text-[#dce1ec] hover:text-white hover:bg-[#343948] px-1.5 py-0.5 rounded transition-colors"
              >
                ทุกฉาก
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="hidden md:inline text-[10px] font-mono text-[#98a0b3] bg-[#191b22] border border-[#2e3340] px-2 py-0.5 rounded">
            LIVE: DAY {currentCue.day} • {currentCue.timeLabel} • {currentCue.mode.toUpperCase()}
          </span>
          <button
            onClick={() => socket.emit('operator:damageFlash')}
            className="px-2.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 border bg-red-700 hover:bg-red-600 active:bg-red-500 border-red-500 text-white transition-colors"
            title="เลือดกระเซ็นที่ขอบจอกำแพง 1 ครั้ง ใช้ได้ทุกฉาก HP ไม่ลด (ปุ่ม B)"
          >
            <Droplet className="w-3 h-3 fill-current" aria-hidden="true" /> โดนตี (B)
          </button>
          <button
            onClick={() => socket.emit('operator:prevCue', { transition: state.transition })}
            className="obs-btn px-2 py-0.5 rounded text-[10px] font-mono font-bold flex items-center gap-0.5"
            title="กลับไป Cue ก่อนหน้า"
          >
            <ChevronLeft className="w-3 h-3" aria-hidden="true" /> PREV
          </button>
          <button
            onClick={() => triggerTransition()}
            className="obs-btn-primary px-2.5 py-0.5 rounded text-[10px] font-mono font-bold flex items-center gap-0.5"
            title="ไป Cue ถัดไป / Transition (Space)"
          >
            {studioMode ? 'TAKE' : 'NEXT'} (Space) <ChevronRight className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* =====================================================================
          BOTTOM 5 OBS DOCKS
          ===================================================================== */}
      <div
        style={{ height: dockHeight }}
        className="shrink-0 bg-[#181a21] p-1.5 grid grid-cols-12 gap-1.5 overflow-hidden"
      >
        {/* -------------------------------------------------------------------
            DOCK 1: SCENES (SHOW CUE LIST) — 3 cols
            ------------------------------------------------------------------- */}
        <section className="col-span-3 obs-dock rounded flex flex-col overflow-hidden">
          <div className="obs-dock-header px-2.5 py-1 flex items-center justify-between shrink-0">
            <span className="text-[11px] font-bold text-[#dce1ec] tracking-wide">
              Scenes <span className="text-[#8a92a6] font-mono">({state.script.cues.length})</span>
            </span>
            <span className="text-[9px] font-mono text-[#7c8497]">
              {studioMode ? 'Click = PRV • Dbl = PGM' : 'Click = LIVE'}
            </span>
          </div>

          <div
            className="flex-1 overflow-y-auto p-1 space-y-0.5 bg-[#1a1d24]"
            onDragOver={(e) => {
              if (dragCueIndex === null) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }}
            onDrop={(e) => {
              if (dragCueIndex === null) return;
              e.preventDefault();
              if (dropSlot !== null) moveCueToSlot(dragCueIndex, dropSlot);
              endCueDrag();
            }}
          >
            {state.script.cues.map((cue, idx) => {
              const isLive = idx === state.currentCueIndex;
              const isPreview = studioMode && idx === safePreviewIndex;
              const isSelected = idx === inspectedCueIndex;
              const dragging = idx === dragCueIndex;
              const isNoOpSlot =
                dragCueIndex !== null && (dropSlot === dragCueIndex || dropSlot === dragCueIndex + 1);
              const showLineBefore = dragCueIndex !== null && !isNoOpSlot && dropSlot === idx;
              const showLineAfter =
                dragCueIndex !== null &&
                !isNoOpSlot &&
                idx === state.script.cues.length - 1 &&
                dropSlot === idx + 1;

              return (
                <div
                  key={cue.id}
                  role="button"
                  tabIndex={0}
                  draggable
                  title={
                    studioMode
                      ? 'คลิกเพื่อ Preview • ดับเบิลคลิกเพื่อขึ้นเวทีทันที • ลากเพื่อเรียงลำดับ'
                      : 'คลิกเพื่อขึ้นเวทีทันที • ลากเพื่อเรียงลำดับ'
                  }
                  onDragStart={(e) => {
                    setDragCueIndex(idx);
                    setDropSlot(idx);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', cue.id);
                  }}
                  onDragOver={(e) => {
                    if (dragCueIndex === null) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const slot = e.clientY > rect.top + rect.height / 2 ? idx + 1 : idx;
                    if (slot !== dropSlot) setDropSlot(slot);
                  }}
                  onDragEnd={endCueDrag}
                  onClick={() => {
                    if (studioMode) {
                      setPreviewCueIndex(idx);
                    } else {
                      socket.emit('operator:goToCue', { index: idx, transition: state.transition });
                    }
                  }}
                  onDoubleClick={() => {
                    socket.emit('operator:goToCue', { index: idx, transition: state.transition });
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter') {
                      if (studioMode) setPreviewCueIndex(idx);
                      else socket.emit('operator:goToCue', { index: idx, transition: state.transition });
                    }
                    if (e.altKey && e.key === 'ArrowUp') {
                      e.preventDefault();
                      moveCueToSlot(idx, idx - 1);
                    }
                    if (e.altKey && e.key === 'ArrowDown') {
                      e.preventDefault();
                      moveCueToSlot(idx, idx + 2);
                    }
                  }}
                  className={`relative flex items-center gap-1.5 px-2 py-1.5 rounded-[3px] cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#2f5cd4] text-white'
                      : isLive
                      ? 'bg-[#2a232a] text-[#f3d4d8] hover:bg-[#352b36]'
                      : 'text-[#cfd5e3] hover:bg-[#272b36]'
                  } ${dragging ? 'opacity-40' : ''}`}
                >
                  {showLineBefore && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-[2px] left-1 right-1 h-0.5 rounded-full bg-[#4e7cf5]"
                    />
                  )}
                  {showLineAfter && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-[2px] left-1 right-1 h-0.5 rounded-full bg-[#4e7cf5]"
                    />
                  )}

                  <GripVertical
                    className={`w-3 h-3 shrink-0 cursor-grab ${
                      isSelected ? 'text-white/70' : 'text-[#555c70]'
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    className={`text-[10px] font-mono font-bold shrink-0 ${
                      isSelected ? 'text-white/85' : 'text-[#7c8497]'
                    }`}
                  >
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="truncate flex-1 text-[11.5px] font-medium">{cue.title}</span>

                  <span
                    className={`text-[9px] font-mono uppercase px-1 py-[1px] rounded border shrink-0 ${
                      isSelected
                        ? 'bg-black/25 border-white/25 text-white'
                        : MODE_BADGE[cue.mode]
                    }`}
                  >
                    {cue.mode}
                  </span>

                  {isLive && (
                    <span className="text-[8.5px] font-mono font-extrabold bg-red-600 text-white px-1 rounded shrink-0">
                      PGM
                    </span>
                  )}
                  {isPreview && !isLive && (
                    <span className="text-[8.5px] font-mono font-extrabold bg-emerald-600 text-white px-1 rounded shrink-0">
                      PRV
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* OBS Bottom Scene Toolbar */}
          <div className="h-7 shrink-0 bg-[#22252f] border-t border-[#12141a] px-1.5 flex items-center justify-between">
            <div className="flex items-center gap-0.5">
              <button
                onClick={addNewCue}
                title="เพิ่ม Scene / Cue ใหม่"
                className="p-1 rounded hover:bg-[#343948] text-[#cfd5e3] hover:text-white"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                onClick={deleteSelectedCue}
                disabled={state.script.cues.length <= 1}
                title="ลบ Scene ที่เลือก"
                className="p-1 rounded hover:bg-red-900/60 text-[#cfd5e3] hover:text-red-300 disabled:opacity-35"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                onClick={() => setEditingCueIndex(inspectedCueIndex)}
                title="แก้ไข Scene ที่เลือก"
                className="p-1 rounded hover:bg-[#343948] text-[#cfd5e3] hover:text-white"
              >
                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                onClick={() => moveCueToSlot(inspectedCueIndex, inspectedCueIndex - 1)}
                disabled={inspectedCueIndex <= 0}
                title="ย้ายขึ้น"
                className="p-1 rounded hover:bg-[#343948] text-[#cfd5e3] hover:text-white disabled:opacity-30"
              >
                <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                onClick={() => moveCueToSlot(inspectedCueIndex, inspectedCueIndex + 2)}
                disabled={inspectedCueIndex >= state.script.cues.length - 1}
                title="ย้ายลง"
                className="p-1 rounded hover:bg-[#343948] text-[#cfd5e3] hover:text-white disabled:opacity-30"
              >
                <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            <button
              onClick={() => socket.emit('operator:resetShow')}
              title="รีเซ็ตโชว์กลับไปเริ่ม Cue 1"
              className="p-1 rounded hover:bg-[#343948] text-[#98a0b3] hover:text-amber-300"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* -------------------------------------------------------------------
            DOCK 2: SOURCES & LIVE INTERACTIVE CONTROLS — 3 cols
            ------------------------------------------------------------------- */}
        <section className="col-span-3 obs-dock rounded flex flex-col overflow-hidden">
          <div className="obs-dock-header px-2 py-1 flex items-center justify-between gap-1 shrink-0">
            <span className="text-[11px] font-bold text-[#dce1ec] tracking-wide shrink-0">
              Sources
            </span>
            <div className="flex items-center gap-0.5 bg-[#191b22] rounded p-0.5">
              {(
                [
                  ['layers', 'Layers', false],
                  ['vote', 'Vote', Boolean(currentCue.voteConfig)],
                  ['follow', 'Follow', currentCue.mode === 'follow'],
                  ['campfire', 'Fire', currentCue.mode === 'campfire'],
                  ['ad', 'Ad', currentCue.mode === 'adbreak'],
                  ['mole', 'Mole', currentCue.mode === 'whackmole'],
                  ['floor', 'Floor', currentCue.floorSettings.fishingActive],
                ] as Array<[SourcesTab, string, boolean]>
              ).map(([id, label, hot]) => (
                <button
                  key={id}
                  onClick={() => setSourcesTab(id)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 transition-colors ${
                    sourcesTab === id
                      ? 'bg-[#2f5cd4] text-white'
                      : 'text-[#98a0b3] hover:text-white'
                  }`}
                >
                  {hot && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                  )}
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* TAB 1: OBS LAYERS (LIVE EYE TOGGLES) */}
          {sourcesTab === 'layers' && (
            <>
              <div className="flex-1 overflow-y-auto p-1 space-y-0.5 bg-[#1a1d24]">
                <div className="px-2 py-1 text-[10px] font-mono text-[#8a92a6] flex items-center justify-between border-b border-[#262a35] mb-1">
                  <span className="truncate">
                    {isInspectingLive ? 'LIVE SCENE' : 'PREVIEW SCENE'}: {inspectedCue.title}
                  </span>
                </div>
                {sourceItems.map((item) => {
                  const selected = selectedSourceId === item.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => setSelectedSourceId(item.id)}
                      onDoubleClick={() => setEditingCueIndex(inspectedCueIndex)}
                      className={`flex items-center gap-2 px-2 py-1.5 rounded-[3px] cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#2f5cd4] text-white'
                          : 'text-[#cfd5e3] hover:bg-[#272b36]'
                      } ${!item.visible ? 'opacity-55' : ''}`}
                    >
                      <span className="shrink-0">{item.icon}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-medium truncate leading-tight">
                          {item.label}
                        </div>
                        <div
                          className={`text-[9.5px] truncate leading-tight ${
                            selected ? 'text-white/75' : 'text-[#7c8497]'
                          }`}
                        >
                          {item.sublabel}
                        </div>
                      </div>
                      {item.canToggle && item.onToggle && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            item.onToggle?.();
                          }}
                          aria-label={`${item.visible ? 'ซ่อน' : 'แสดง'} ${item.label}`}
                          title={item.visible ? 'คลิกเพื่อซ่อน' : 'คลิกเพื่อแสดง'}
                          className={`p-1 rounded transition-colors shrink-0 ${
                            selected
                              ? 'hover:bg-white/20 text-white'
                              : item.visible
                              ? 'text-[#cfd5e3] hover:bg-[#353b4a]'
                              : 'text-[#666e82] hover:bg-[#353b4a]'
                          }`}
                        >
                          {item.visible ? (
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="h-7 shrink-0 bg-[#22252f] border-t border-[#12141a] px-1.5 flex items-center justify-between">
                <div className="flex items-center gap-0.5">
                  <button
                    onClick={() => setEditingCueIndex(inspectedCueIndex)}
                    title="แก้ไข Sources / Properties ของฉากนี้"
                    className="p-1 rounded hover:bg-[#343948] text-[#cfd5e3] hover:text-white flex items-center gap-1 text-[10px]"
                  >
                    <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Properties</span>
                  </button>
                </div>
                <span className="text-[9.5px] font-mono text-[#7c8497]">
                  Double-click = Edit
                </span>
              </div>
            </>
          )}

          {/* TAB 2: KAHOOT VOTE CONTROL */}
          {sourcesTab === 'vote' && (
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 bg-[#1a1d24]">
              {currentCue.voteConfig ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono font-bold text-amber-400 uppercase">
                      {vote?.status ?? 'idle'} • {vote?.remainingSec ?? currentCue.voteConfig.durationSec}s
                    </span>
                    <span className="text-[10px] font-mono font-bold text-sky-300 tabular-nums">
                      {vote?.totalVotes ?? 0} votes
                    </span>
                  </div>
                  <div className="text-xs font-bold text-white leading-snug">
                    {currentCue.voteConfig.question}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => socket.emit('operator:startVote', { cueId: currentCue.id })}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] px-2.5 py-1 rounded flex items-center gap-1"
                    >
                      <Play className="w-3 h-3 fill-current" aria-hidden="true" /> START
                    </button>
                    <button
                      onClick={() => socket.emit('operator:lockVote')}
                      disabled={
                        !vote ||
                        vote.status === 'locked' ||
                        (vote.status === 'idle' && vote.totalVotes === 0)
                      }
                      className="bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-bold text-[11px] px-2.5 py-1 rounded flex items-center gap-1"
                    >
                      <Square className="w-3 h-3 fill-current" aria-hidden="true" /> LOCK
                    </button>
                    <button
                      onClick={() => socket.emit('operator:resetVote')}
                      className="obs-btn text-[11px] px-2 py-1 rounded"
                    >
                      RESET
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {currentCue.voteConfig.options.map((opt) => {
                      const pct = vote?.percentages[opt.id] ?? 0;
                      const count = vote?.counts[opt.id] ?? 0;
                      const isWinner = vote?.winnerOptionId === opt.id;
                      return (
                        <div
                          key={opt.id}
                          className={`rounded p-1.5 border ${
                            isWinner
                              ? 'bg-amber-950/50 border-amber-500/70'
                              : 'bg-[#222631] border-[#313646]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px] mb-1">
                            <span className="font-semibold text-[#eceff6] truncate flex items-center gap-1">
                              {(opt.imageSrc || opt.imageUrl) && (
                                <img
                                  src={opt.imageSrc || opt.imageUrl}
                                  alt=""
                                  className="w-6 h-6 rounded object-contain bg-white/90 shrink-0"
                                />
                              )}
                              {isWinner && (
                                <Trophy className="w-3 h-3 text-amber-400 shrink-0" aria-hidden="true" />
                              )}
                              {opt.label}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="font-mono text-[10px] text-sky-300 tabular-nums">
                                {pct}% ({count})
                              </span>
                              <button
                                onClick={() =>
                                  socket.emit('operator:addVote', { optionId: opt.id, amount: 1 })
                                }
                                disabled={!vote || vote.status === 'locked'}
                                aria-label={`เพิ่ม 1 โหวตให้ ${opt.label}`}
                                title="เพิ่มโหวตเอง +1"
                                className="obs-btn text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded hover:text-emerald-300 disabled:opacity-40 disabled:pointer-events-none"
                              >
                                +1
                              </button>
                              <button
                                onClick={() =>
                                  socket.emit('operator:lockVote', { overrideOptionId: opt.id })
                                }
                                className="obs-btn text-[9.5px] px-1.5 py-0.5 rounded hover:text-amber-300"
                              >
                                Win
                              </button>
                            </div>
                          </div>
                          <div className="h-1.5 bg-[#14161c] rounded-full overflow-hidden">
                            <div
                              className="h-full transition-all duration-300"
                              style={{ width: `${pct}%`, backgroundColor: opt.color }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="text-[11px] text-[#98a0b3] bg-[#212530] border border-[#313646] rounded p-3 space-y-2">
                  <div>
                    ฉาก Live ตอนนี้ ({currentCue.title}) ไม่มีคำถามโหวต
                  </div>
                  <button
                    onClick={() => setEditingCueIndex(state.currentCueIndex)}
                    className="obs-btn px-2.5 py-1 rounded text-[11px] font-semibold"
                  >
                    เปิด Cue Editor เพื่อเพิ่ม Choice โหวต
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: FOLLOW OBJECTS CONTROL */}
          {sourcesTab === 'follow' && (
            <div className="flex-1 overflow-y-auto p-2 bg-[#1a1d24]">
              {currentCue.mode === 'follow' ? (
                <FollowControlPanel
                  cue={currentCue}
                  visibility={state.followVisibility}
                  cameraActive={cameraActive}
                  trackingMode={calibration.cameraCalibration.mode}
                  onSetVisible={(visible, objectId) =>
                    socket.emit('operator:setFollowVisible', { visible, objectId })
                  }
                  onResetOrder={() => {
                    resetFollowOrderRef.current = true;
                  }}
                  onSwitchTrackingMode={(mode) =>
                    updateCalibration((c) => {
                      c.cameraCalibration.mode = mode;
                      return c;
                    })
                  }
                />
              ) : (
                <div className="text-[11px] text-[#98a0b3] bg-[#212530] border border-[#313646] rounded p-3">
                  ฉาก Live ตอนนี้ไม่ได้อยู่ในโหมด <span className="font-mono text-violet-300">follow</span> (ปัจจุบัน: {currentCue.mode})
                </div>
              )}
            </div>
          )}

          {/* TAB: CAMPFIRE (ก่อไฟปิ้งปลา) — STEPS, MANUAL ADVANCE & GESTURE MONITOR */}
          {sourcesTab === 'campfire' && (
            <div className="flex-1 overflow-y-auto p-2 bg-[#1a1d24]">
              {currentCue.mode === 'campfire' ? (
                <CampfireControlPanel
                  cue={currentCue}
                  runtime={state.campfire?.cueId === currentCue.id ? state.campfire : null}
                  cameraActive={cameraActive}
                  trackingMode={calibration.cameraCalibration.mode}
                  lastGesture={lastCampfireGesture}
                  onAdvance={() => socket.emit('operator:campfireAdvance')}
                  onReset={() => socket.emit('operator:campfireReset')}
                  onSwitchTrackingMode={(mode) =>
                    updateCalibration((c) => {
                      c.cameraCalibration.mode = mode;
                      return c;
                    })
                  }
                  onSensitivityChange={(value) =>
                    updateCueByIndex(state.currentCueIndex, (cue) => {
                      cue.campfireConfig = { ...normalizeCampfireConfig(cue.campfireConfig), swipeSensitivity: value };
                      return cue;
                    })
                  }
                />
              ) : (
                <div className="text-[11px] text-[#98a0b3] bg-[#212530] border border-[#313646] rounded p-3">
                  ฉาก Live ตอนนี้ไม่ได้อยู่ในโหมด <span className="font-mono text-orange-300">campfire</span> (ปัจจุบัน: {currentCue.mode})
                </div>
              )}
            </div>
          )}

          {/* TAB: AD BREAK (โฆษณาคั่น) — TIMER, SCORE, TEST DROPS */}
          {sourcesTab === 'ad' && (
            <div className="flex-1 overflow-y-auto p-2 bg-[#1a1d24]">
              {currentCue.mode === 'adbreak' ? (
                <AdBreakControlPanel
                  cue={currentCue}
                  runtime={state.adBreak?.cueId === currentCue.id ? state.adBreak : null}
                  cameraActive={cameraActive}
                  trackingMode={calibration.cameraCalibration.mode}
                  voters={state.clients.voters}
                  onForceDrop={(count, objectIndex) => socket.emit('operator:adForceDrop', { count, objectIndex })}
                  onEndNow={() => socket.emit('operator:adEndNow')}
                  onRestart={() => socket.emit('operator:adRestart')}
                  onClose={() => socket.emit('ad:close')}
                  onToggleOutline={(on) =>
                    updateCueByIndex(state.currentCueIndex, (cue) => {
                      cue.adBreakConfig = { ...normalizeAdBreakConfig(cue.adBreakConfig), showBodyOutline: on };
                      return cue;
                    })
                  }
                />
              ) : (
                <div className="text-[11px] text-[#98a0b3] bg-[#212530] border border-[#313646] rounded p-3">
                  ฉาก Live ตอนนี้ไม่ได้อยู่ในโหมด <span className="font-mono text-yellow-300">adbreak</span> (ปัจจุบัน: {currentCue.mode})
                </div>
              )}
            </div>
          )}

          {/* TAB: WHACK-A-MOLE (ตีตุ่น) — WHACK PAD, TIMER, SCORE */}
          {sourcesTab === 'mole' && (
            <div className="flex-1 overflow-y-auto p-2 bg-[#1a1d24]">
              {currentCue.mode === 'whackmole' ? (
                <WhackMoleControlPanel
                  cue={currentCue}
                  runtime={state.whackMole?.cueId === currentCue.id ? state.whackMole : null}
                  cameraActive={cameraActive}
                  trackingMode={calibration.cameraCalibration.mode}
                  voters={state.clients.voters}
                  onWhack={(hole) => socket.emit('mole:whack', { hole })}
                  onPop={(hole) => socket.emit('operator:molePop', { hole })}
                  onStartNow={() => socket.emit('operator:moleStartNow')}
                  onEndNow={() => socket.emit('operator:moleEndNow')}
                  onRestart={() => socket.emit('operator:moleRestart')}
                  onToggleShadow={(on) =>
                    updateCueByIndex(state.currentCueIndex, (cue) => {
                      cue.whackMoleConfig = { ...normalizeWhackMoleConfig(cue.whackMoleConfig), showShadow: on };
                      return cue;
                    })
                  }
                />
              ) : (
                <div className="text-[11px] text-[#98a0b3] bg-[#212530] border border-[#313646] rounded p-3">
                  ฉาก Live ตอนนี้ไม่ได้อยู่ในโหมด <span className="font-mono text-lime-300">whackmole</span> (ปัจจุบัน: {currentCue.mode})
                </div>
              )}
            </div>
          )}

          {/* TAB 4: FLOOR RIVER — CLICK-TO-CATCH, FLOATING TEXT & FISH APPEARANCE */}
          {sourcesTab === 'floor' && (
            <div className="flex-1 overflow-y-auto p-2 space-y-2 bg-[#1a1d24]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono text-emerald-400 font-bold tabular-nums">
                  CAUGHT: {state.fishCaughtCount} (Total {state.fishCaughtTotal})
                </span>
                <button
                  onClick={() =>
                    socket.emit('operator:manualCatch', {
                      x: manualPointer?.x ?? 0.32,
                      y: manualPointer?.y ?? 0.5,
                    })
                  }
                  className="bg-amber-600 hover:bg-amber-500 text-white font-bold text-[10.5px] px-2.5 py-1 rounded flex items-center gap-1"
                >
                  <Fish className="w-3 h-3" aria-hidden="true" /> Catch Fish
                </button>
              </div>

              {/* What a click on a fish does */}
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-[#98a0b3] shrink-0">คลิกที่ปลา =</span>
                <div role="radiogroup" aria-label="ผลเมื่อคลิกที่ปลา" className="grid grid-cols-2 gap-1 flex-1">
                  {(
                    [
                      ['catch', '+1 Fish', 'bg-emerald-600 border-emerald-400'],
                      ['miss', 'Miss', 'bg-rose-600 border-rose-400'],
                    ] as Array<[FishClickResult, string, string]>
                  ).map(([mode, label, activeClass]) => {
                    const active = fishClickMode === mode;
                    return (
                      <button
                        key={mode}
                        role="radio"
                        aria-checked={active}
                        onClick={() => setFishClickMode(mode)}
                        className={`py-1 rounded text-[10.5px] font-bold border transition-colors ${
                          active ? `${activeClass} text-white` : 'obs-btn'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="relative h-36 w-full rounded bg-[#12151c] border border-[#343949] overflow-hidden select-none">
                <FloorRiverCanvas
                  floorSettings={currentCue.floorSettings}
                  layout={calibration.floorRiverLayout}
                  pointers={activeFloorPointers}
                  previewOnly
                  syncedFish={syncedFish}
                  fishClickEvent={floorTabFishEvent}
                  onFishClick={(hit) => socket.emit('operator:fishClick', { ...hit, result: fishClickMode })}
                />
                <div className="pointer-events-none absolute top-1 left-1.5 z-10 text-[9px] text-white/90 font-mono font-bold bg-black/55 px-1.5 py-0.5 rounded tabular-nums">
                  RIVER • {currentCue.floorSettings.fishCount} fish
                  {state.clients.floors > 0 ? ' • LIVE SYNC' : ' • PREVIEW'}
                </div>
                <div
                  className={`pointer-events-none absolute bottom-1 right-1.5 z-10 text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${
                    fishClickMode === 'catch' ? 'bg-emerald-700/85 text-white' : 'bg-rose-700/85 text-white'
                  }`}
                >
                  คลิกปลา → {fishClickMode === 'catch' ? '+1 FISH' : 'MISS'}
                </div>
              </div>

              <FloorTextStyleEditor
                layout={calibration.floorRiverLayout}
                onChange={(patch) =>
                  updateCalibration((c) => {
                    c.floorRiverLayout = { ...c.floorRiverLayout, ...patch };
                    return c;
                  })
                }
                onPreview={(kind) =>
                  setFloorTabFishEvent({
                    x: 0.5,
                    y: 0.55,
                    result: kind,
                    timestamp: ++fishEventSeqRef.current,
                  })
                }
              />

              {/* FISH APPEARANCE CUSTOMIZER */}
              <div className="bg-[#212530] border border-[#313646] rounded p-2 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono font-bold text-[#b8c0d4] uppercase">
                  <span>Fish Appearance (รูปลักษณ์ปลา)</span>
                  <span className="text-sky-300 tabular-nums">
                    {(calibration.floorRiverLayout.fishScale ?? 1).toFixed(1)}x
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {(
                    [
                      ['mekong', 'Mekong'],
                      ['catfish', 'ปลาบึก'],
                      ['koi', 'Koi'],
                      ['neon', 'Neon'],
                      ['custom', 'PNG'],
                    ] as Array<[FishStylePreset, string]>
                  ).map(([preset, label]) => {
                    const active = (calibration.floorRiverLayout.fishStyle ?? 'mekong') === preset;
                    return (
                      <button
                        key={preset}
                        onClick={() =>
                          updateCalibration((c) => {
                            c.floorRiverLayout.fishStyle = preset;
                            return c;
                          })
                        }
                        className={`py-1 px-1 rounded text-[9.5px] font-bold border truncate transition-colors ${
                          active
                            ? 'bg-[#2f5cd4] border-[#4e7cf5] text-white'
                            : 'obs-btn'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                {/* Fish Size Slider */}
                <div className="flex items-center gap-2 text-[10px]">
                  <span className="text-[#98a0b3] shrink-0">ขนาดปลา</span>
                  <input
                    aria-label="Fish size scale"
                    type="range"
                    min={0.5}
                    max={2.5}
                    step={0.1}
                    value={calibration.floorRiverLayout.fishScale ?? 1}
                    onChange={(e) =>
                      updateCalibration((c) => {
                        c.floorRiverLayout.fishScale = Number(e.target.value);
                        return c;
                      })
                    }
                    className="flex-1 accent-[#4e7cf5]"
                  />
                </div>

                {/* Custom PNG Picker + Upload + Direction */}
                {(calibration.floorRiverLayout.fishStyle ?? 'mekong') === 'custom' && (
                  <div className="space-y-1.5 pt-1 border-t border-[#2d3240]">
                    <div className="flex items-center gap-1">
                      <select
                        aria-label="Custom fish image"
                        value={calibration.floorRiverLayout.fishImageSrc ?? ''}
                        onChange={(e) =>
                          updateCalibration((c) => {
                            c.floorRiverLayout.fishImageSrc = e.target.value || undefined;
                            return c;
                          })
                        }
                        className="obs-input flex-1 min-w-0 rounded px-1.5 py-1 text-[10px]"
                      >
                        <option value="">-- เลือกรูปปลา PNG --</option>
                        {imageAssets.map((a) => (
                          <option key={a.filename} value={a.url}>
                            {a.filename}
                          </option>
                        ))}
                      </select>
                      <label className="obs-btn-primary cursor-pointer px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1 shrink-0">
                        <Upload className="w-3 h-3" aria-hidden="true" />
                        {uploadingFishImg ? '...' : 'อัปโหลด'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            setUploadingFishImg(true);
                            const uploaded = await handleUploadMedia(file);
                            setUploadingFishImg(false);
                            if (uploaded) {
                              updateCalibration((c) => {
                                c.floorRiverLayout.fishStyle = 'custom';
                                c.floorRiverLayout.fishImageSrc = uploaded.url;
                                return c;
                              });
                            }
                          }}
                        />
                      </label>
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[9.5px]">
                      <span className="text-[#98a0b3]">ทิศหัวรูป:</span>
                      <div className="flex gap-1">
                        {(
                          [
                            [0, 'ขวา →'],
                            [90, 'ลง ↓'],
                            [180, 'ซ้าย ←'],
                            [-90, 'ขึ้น ↑'],
                          ] as Array<[number, string]>
                        ).map(([deg, label]) => (
                          <button
                            key={deg}
                            onClick={() =>
                              updateCalibration((c) => {
                                c.floorRiverLayout.fishImageRotationDeg = deg;
                                return c;
                              })
                            }
                            className={`px-1.5 py-0.5 rounded border ${
                              (calibration.floorRiverLayout.fishImageRotationDeg ?? 0) === deg
                                ? 'bg-[#2f5cd4] border-[#4e7cf5] text-white'
                                : 'obs-btn'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* -------------------------------------------------------------------
            DOCK 3: AUDIO MIXER / STATS / QUICK SFX — 2 cols
            ------------------------------------------------------------------- */}
        <section className="col-span-2 obs-dock rounded flex flex-col overflow-hidden">
          <div className="obs-dock-header px-2 py-1 flex items-center justify-between gap-1 shrink-0">
            <span className="text-[11px] font-bold text-[#dce1ec] truncate">Audio Mixer</span>
            <div className="flex items-center gap-0.5 bg-[#191b22] rounded p-0.5 shrink-0">
              {(
                [
                  ['mixer', 'Mix'],
                  ['stats', 'Stats'],
                  ['sfx', 'SFX'],
                ] as Array<[MixerTab, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setMixerTab(id)}
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold transition-colors ${
                    mixerTab === id
                      ? 'bg-[#2f5cd4] text-white'
                      : 'text-[#98a0b3] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {mixerTab === 'mixer' && (
            <div className="flex-1 min-h-0 bg-[#1a1d24]">
              <ObsAudioMixer
                audioTarget={state.audioTarget}
                masterVolume={state.masterVolume}
                hasBgm={Boolean(currentCue.audio.bgmSrc)}
                lastSfxTimestamp={lastSfx?.timestamp ?? 0}
                onChangeAudio={(audioTarget: AudioTarget, masterVolume: number) =>
                  socket.emit('operator:setAudioConfig', { audioTarget, masterVolume })
                }
              />
            </div>
          )}

          {mixerTab === 'stats' && (
            <div className="flex-1 overflow-y-auto p-2 space-y-2.5 bg-[#1a1d24]">
              {STAT_LIST.map(({ key, label, color, accent }) => {
                const val = stats[key as keyof GameStats];
                return (
                  <div key={key} className="space-y-1">
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className={`font-display font-bold ${color}`}>{label}</span>
                      <div className="flex items-center gap-1">
                        <button
                          aria-label={`ลด ${label} 10`}
                          onClick={() => socket.emit('operator:adjustStats', { delta: { [key]: -10 } })}
                          className="obs-btn px-1.5 py-0 rounded text-[9.5px] font-mono"
                        >
                          -10
                        </button>
                        <span className="w-8 text-center font-mono font-bold tabular-nums text-white">
                          {val}%
                        </span>
                        <button
                          aria-label={`เพิ่ม ${label} 10`}
                          onClick={() => socket.emit('operator:adjustStats', { delta: { [key]: 10 } })}
                          className="obs-btn px-1.5 py-0 rounded text-[9.5px] font-mono"
                        >
                          +10
                        </button>
                      </div>
                    </div>
                    <input
                      aria-label={`${label} percentage`}
                      type="range"
                      min={0}
                      max={100}
                      value={val}
                      onChange={(e) =>
                        socket.emit('operator:setStats', {
                          stats: { [key]: Number(e.target.value) },
                        })
                      }
                      className={`w-full h-1.5 ${accent}`}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {mixerTab === 'sfx' && (
            <div className="flex-1 overflow-y-auto p-2 bg-[#1a1d24]">
              <div className="grid grid-cols-2 gap-1.5">
                {QUICK_SFX.map(({ sfx, label, icon }) => (
                  <button
                    key={sfx}
                    onClick={() => socket.emit('operator:playSfx', { sfx })}
                    className="obs-btn py-2 px-2 rounded flex flex-col items-center justify-center gap-1 text-[10.5px] font-semibold"
                  >
                    {icon}
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* -------------------------------------------------------------------
            DOCK 4: SCENE TRANSITIONS / CAMERA / WARP / QR & NET — 2 cols
            ------------------------------------------------------------------- */}
        <section className="col-span-2 obs-dock rounded flex flex-col overflow-hidden">
          <div className="obs-dock-header px-1.5 py-1 flex items-center justify-between gap-1 shrink-0">
            <div className="flex items-center gap-0.5 bg-[#191b22] rounded p-0.5 w-full justify-between">
              {(
                [
                  ['transition', 'Trans'],
                  ['camera', 'Cam'],
                  ['warp', 'Warp'],
                  ['network', 'QR'],
                ] as Array<[SetupTab, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setSetupTab(id)}
                  className={`flex-1 py-0.5 rounded text-[9.5px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                    setupTab === id
                      ? 'bg-[#2f5cd4] text-white'
                      : 'text-[#98a0b3] hover:text-white'
                  }`}
                >
                  {id === 'camera' && cameraActive && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                  )}
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 bg-[#1a1d24] space-y-2.5 text-[11px]">
            {/* SUB-TAB 1: SCENE TRANSITIONS */}
            {setupTab === 'transition' && (
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-[#98a0b3] uppercase block">
                    Transition Type
                  </label>
                  <select
                    aria-label="Scene Transition Type"
                    value={state.transition.type}
                    onChange={(e) =>
                      socket.emit('operator:setTransitionConfig', {
                        type: e.target.value as TransitionType,
                      })
                    }
                    className="obs-input w-full rounded px-2 py-1 text-[11px] font-semibold cursor-pointer"
                  >
                    <option value="cut">Cut</option>
                    <option value="fade">Fade</option>
                    <option value="fade_to_black">Fade to Black</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-mono text-[#98a0b3] uppercase">
                      Duration
                    </label>
                    <span className="text-[10px] font-mono text-sky-300 tabular-nums">
                      {state.transition.durationMs} ms
                    </span>
                  </div>
                  <input
                    aria-label="Transition Duration ms"
                    type="number"
                    min={0}
                    max={5000}
                    step={50}
                    value={state.transition.durationMs}
                    onChange={(e) =>
                      socket.emit('operator:setTransitionConfig', {
                        durationMs: Number(e.target.value),
                      })
                    }
                    className="obs-input w-full rounded px-2 py-1 text-[11px] font-mono tabular-nums"
                  />
                  <div className="grid grid-cols-4 gap-1 pt-0.5">
                    {[150, 300, 600, 1000].map((ms) => (
                      <button
                        key={ms}
                        onClick={() =>
                          socket.emit('operator:setTransitionConfig', { durationMs: ms })
                        }
                        className={`py-0.5 rounded text-[9.5px] font-mono border ${
                          state.transition.durationMs === ms
                            ? 'bg-[#2f5cd4] border-[#4e7cf5] text-white'
                            : 'obs-btn'
                        }`}
                      >
                        {ms}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-[#292d38] space-y-1.5">
                  <div className="text-[10px] text-[#8a92a6]">
                    ส่งเอฟเฟกต์ไปยัง Wall & Floor จริงทุกครั้งที่กด Transition / เปลี่ยนฉาก
                  </div>
                </div>
              </div>
            )}

            {/* SUB-TAB 2: CAMERA TRACKING CONFIG */}
            {setupTab === 'camera' && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-1">
                  <button
                    onClick={() =>
                      cameraActive ? stopCamera() : void startCamera(selectedCameraId || undefined)
                    }
                    className={`flex-1 py-1.5 rounded text-[11px] font-bold flex items-center justify-center gap-1 ${
                      cameraActive
                        ? 'bg-red-900/60 border border-red-600/60 text-red-200 hover:bg-red-800/70'
                        : 'bg-emerald-700 hover:bg-emerald-600 text-white'
                    }`}
                  >
                    {cameraActive ? (
                      <>
                        <CameraOff className="w-3.5 h-3.5" aria-hidden="true" /> Stop Cam
                      </>
                    ) : (
                      <>
                        <Camera className="w-3.5 h-3.5" aria-hidden="true" /> Start Cam
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => setPreviewFeed('camera')}
                    title="แสดงภาพกล้องบนจอ Preview ด้านบน"
                    className="obs-btn px-2 py-1.5 rounded text-[10px] font-bold"
                  >
                    View
                  </button>
                </div>

                {cameras.length > 1 && (
                  <select
                    aria-label="Select webcam device"
                    value={selectedCameraId}
                    onChange={(e) => {
                      setSelectedCameraId(e.target.value);
                      if (cameraActive) void startCamera(e.target.value);
                    }}
                    className="obs-input w-full rounded px-2 py-1 text-[10.5px]"
                  >
                    {cameras.map((c, i) => (
                      <option key={c.deviceId} value={c.deviceId}>
                        {c.label || `Camera ${i + 1}`}
                      </option>
                    ))}
                  </select>
                )}

                <CameraDetectionSummary summaryRef={detectionSummaryRef} cameraActive={cameraActive} />

                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      ['ml5', 'ml5 Pose'],
                      ['mediapipe', 'MediaPipe'],
                      ['color', 'Color'],
                      ['motion', 'Motion'],
                    ] as Array<[TrackingMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      onClick={() =>
                        updateCalibration((c) => {
                          c.cameraCalibration.mode = mode;
                          return c;
                        })
                      }
                      className={`py-1 px-1.5 rounded text-[10px] font-bold border ${
                        calibration.cameraCalibration.mode === mode
                          ? 'bg-[#2f5cd4] border-[#4e7cf5] text-white'
                          : 'obs-btn'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <label className="flex items-center justify-between gap-2 bg-[#222631] border border-[#313646] rounded px-2 py-1.5 cursor-pointer">
                  <span className="flex items-center gap-1.5 text-[10.5px] font-semibold">
                    <ScanFace className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                    Face Detection
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(calibration.cameraCalibration.detectFaces)}
                    onChange={(e) =>
                      updateCalibration((c) => {
                        c.cameraCalibration.detectFaces = e.target.checked;
                        return c;
                      })
                    }
                    className="accent-rose-500"
                  />
                </label>

                {(calibration.cameraCalibration.mode === 'ml5' ||
                  calibration.cameraCalibration.mode === 'mediapipe') && (
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ['hands', 'มือ'],
                        ['feet', 'เท้า'],
                        ['both', 'มือ+เท้า'],
                        ['torso', 'ลำตัว'],
                      ] as Array<[PoseTarget, string]>
                    ).map(([target, label]) => (
                      <button
                        key={target}
                        onClick={() =>
                          updateCalibration((c) => {
                            c.cameraCalibration.poseTarget = target;
                            return c;
                          })
                        }
                        className={`py-1 rounded text-[10px] border ${
                          calibration.cameraCalibration.poseTarget === target
                            ? 'bg-amber-600/80 border-amber-400 text-white font-bold'
                            : 'obs-btn'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {calibration.cameraCalibration.mode === 'color' && (
                  <div className="space-y-1.5 bg-[#222631] border border-[#313646] rounded p-2">
                    <div className="flex items-center justify-between gap-1">
                      <input
                        aria-label="Target prop color"
                        type="color"
                        value={calibration.cameraCalibration.targetHex}
                        onChange={(e) =>
                          updateCalibration((c) => {
                            c.cameraCalibration.targetHex = e.target.value;
                            return c;
                          })
                        }
                        className="w-6 h-6 rounded cursor-pointer bg-transparent"
                      />
                      <button
                        onClick={() => {
                          setPreviewFeed('camera');
                          setPickingColor((p) => !p);
                        }}
                        className={`flex-1 py-1 rounded text-[10px] font-bold ${
                          pickingColor ? 'bg-amber-600 text-white' : 'obs-btn'
                        }`}
                      >
                        {pickingColor ? 'คลิกบนภาพกล้อง...' : 'จิ้มสีจากกล้อง'}
                      </button>
                    </div>
                    <input
                      aria-label="Color tolerance"
                      type="range"
                      min={15}
                      max={140}
                      value={calibration.cameraCalibration.tolerance}
                      onChange={(e) =>
                        updateCalibration((c) => {
                          c.cameraCalibration.tolerance = Number(e.target.value);
                          return c;
                        })
                      }
                      className="w-full accent-[#4e7cf5]"
                    />
                  </div>
                )}

                {calibration.cameraCalibration.mode === 'motion' && (
                  <div className="space-y-1 bg-[#222631] border border-[#313646] rounded p-2">
                    <div className="flex justify-between text-[10px] text-[#98a0b3]">
                      <span>Sensitivity</span>
                      <span className="font-mono text-white">
                        {calibration.cameraCalibration.sensitivity}
                      </span>
                    </div>
                    <input
                      aria-label="Motion sensitivity"
                      type="range"
                      min={10}
                      max={100}
                      value={calibration.cameraCalibration.sensitivity}
                      onChange={(e) =>
                        updateCalibration((c) => {
                          c.cameraCalibration.sensitivity = Number(e.target.value);
                          return c;
                        })
                      }
                      className="w-full accent-[#4e7cf5]"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between text-[10px] pt-0.5">
                  <label className="flex items-center gap-1.5 cursor-pointer text-[#cfd5e3]">
                    <input
                      type="checkbox"
                      checked={calibration.cameraCalibration.mirrorX}
                      onChange={(e) =>
                        updateCalibration((c) => {
                          c.cameraCalibration.mirrorX = e.target.checked;
                          return c;
                        })
                      }
                      className="accent-[#4e7cf5]"
                    />
                    Mirror X
                  </label>
                  <button
                    onClick={() =>
                      updateCalibration((c) => {
                        c.cameraCalibration.corners = [
                          { x: 0.1, y: 0.1 },
                          { x: 0.9, y: 0.1 },
                          { x: 0.9, y: 0.9 },
                          { x: 0.1, y: 0.9 },
                        ];
                        return c;
                      })
                    }
                    className="text-sky-400 hover:underline font-semibold"
                  >
                    Reset 4 มุม
                  </button>
                </div>
              </div>
            )}

            {/* SUB-TAB 3: 4-POINT PROJECTOR WARPING & RIVER LAYOUT */}
            {setupTab === 'warp' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-1">
                  <button
                    onClick={() => setWarpTarget('wall')}
                    className={`py-1 rounded text-[10.5px] font-bold border ${
                      warpTarget === 'wall'
                        ? 'bg-amber-600/80 border-amber-400 text-white'
                        : 'obs-btn'
                    }`}
                  >
                    Wall Warp
                  </button>
                  <button
                    onClick={() => setWarpTarget('floor')}
                    className={`py-1 rounded text-[10.5px] font-bold border ${
                      warpTarget === 'floor'
                        ? 'bg-emerald-700 border-emerald-400 text-white'
                        : 'obs-btn'
                    }`}
                  >
                    Floor Warp
                  </button>
                </div>

                <div className="flex items-center justify-between bg-[#222631] border border-[#313646] rounded px-2 py-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-[10.5px]">
                    <input
                      type="checkbox"
                      checked={activeWarp.showGrid}
                      onChange={(e) =>
                        updateCalibration((c) => {
                          if (warpTarget === 'wall') c.wallWarp.showGrid = e.target.checked;
                          else c.floorWarp.showGrid = e.target.checked;
                          return c;
                        })
                      }
                      className="accent-[#4e7cf5]"
                    />
                    Grid Overlay
                  </label>
                  <button
                    onClick={() =>
                      updateCalibration((c) => {
                        const fresh = IDENTITY_CORNERS.map((p) => ({ ...p })) as [
                          Point,
                          Point,
                          Point,
                          Point,
                        ];
                        if (warpTarget === 'wall') c.wallWarp.corners = fresh;
                        else c.floorWarp.corners = fresh;
                        return c;
                      })
                    }
                    className="text-[10px] text-sky-400 hover:underline font-semibold"
                  >
                    Reset
                  </button>
                </div>

                <div className="space-y-2 bg-[#222631] border border-[#313646] rounded p-2">
                  {(['TL', 'TR', 'BR', 'BL'] as const).map((label, idx) => {
                    const pt = activeWarp.corners[idx];
                    return (
                      <div key={label} className="space-y-0.5">
                        <div className="flex justify-between text-[10px] font-mono">
                          <span className="font-bold text-[#dce1ec]">{label}</span>
                          <span className="text-sky-300 tabular-nums">
                            {pt.x.toFixed(2)}, {pt.y.toFixed(2)}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            aria-label={`${label} X`}
                            type="range"
                            min={-0.2}
                            max={1.2}
                            step={0.005}
                            value={pt.x}
                            onChange={(e) =>
                              updateCalibration((c) => {
                                const target = warpTarget === 'wall' ? c.wallWarp : c.floorWarp;
                                target.corners[idx].x = Number(e.target.value);
                                return c;
                              })
                            }
                            className="accent-[#4e7cf5]"
                          />
                          <input
                            aria-label={`${label} Y`}
                            type="range"
                            min={-0.2}
                            max={1.2}
                            step={0.005}
                            value={pt.y}
                            onChange={(e) =>
                              updateCalibration((c) => {
                                const target = warpTarget === 'wall' ? c.wallWarp : c.floorWarp;
                                target.corners[idx].y = Number(e.target.value);
                                return c;
                              })
                            }
                            className="accent-amber-500"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-1.5 bg-[#222631] border border-[#313646] rounded p-2">
                  <div className="text-[10px] font-mono font-bold text-emerald-400 uppercase flex items-center gap-1">
                    <Grid className="w-3 h-3" aria-hidden="true" /> Floor River Layout
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-[#98a0b3]">
                      <span>Left Offset</span>
                      <span className="font-mono text-white">
                        {calibration.floorRiverLayout.leftPercent}%
                      </span>
                    </div>
                    <input
                      aria-label="River left offset"
                      type="range"
                      min={0}
                      max={65}
                      value={calibration.floorRiverLayout.leftPercent}
                      onChange={(e) =>
                        updateCalibration((c) => {
                          c.floorRiverLayout.leftPercent = Number(e.target.value);
                          return c;
                        })
                      }
                      className="w-full accent-emerald-500"
                    />
                    <div className="flex justify-between text-[10px] text-[#98a0b3]">
                      <span>River Width</span>
                      <span className="font-mono text-white">
                        {calibration.floorRiverLayout.widthPercent}%
                      </span>
                    </div>
                    <input
                      aria-label="River width"
                      type="range"
                      min={20}
                      max={100}
                      value={calibration.floorRiverLayout.widthPercent}
                      onChange={(e) =>
                        updateCalibration((c) => {
                          c.floorRiverLayout.widthPercent = Number(e.target.value);
                          return c;
                        })
                      }
                      className="w-full accent-emerald-500"
                    />
                    <div className="flex justify-between text-[10px] text-[#98a0b3]">
                      <span>Flow Speed</span>
                      <span className="font-mono text-white">
                        {calibration.floorRiverLayout.flowSpeed.toFixed(1)}x
                      </span>
                    </div>
                    <input
                      aria-label="River flow speed"
                      type="range"
                      min={0.3}
                      max={2.5}
                      step={0.1}
                      value={calibration.floorRiverLayout.flowSpeed}
                      onChange={(e) =>
                        updateCalibration((c) => {
                          c.floorRiverLayout.flowSpeed = Number(e.target.value);
                          return c;
                        })
                      }
                      className="w-full accent-sky-500"
                    />
                    <div className="flex justify-between text-[10px] text-[#98a0b3]">
                      <span>Hitbox</span>
                      <span className="font-mono text-white">
                        {Math.round(calibration.floorRiverLayout.fishHitRadius * 100)}%
                      </span>
                    </div>
                    <input
                      aria-label="Fish hitbox radius"
                      type="range"
                      min={0.04}
                      max={0.16}
                      step={0.005}
                      value={calibration.floorRiverLayout.fishHitRadius}
                      onChange={(e) =>
                        updateCalibration((c) => {
                          c.floorRiverLayout.fishHitRadius = Number(e.target.value);
                          return c;
                        })
                      }
                      className="w-full accent-amber-500"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* SUB-TAB 4: QR & NETWORK */}
            {setupTab === 'network' && (
              <div className="space-y-2.5">
                <div className="flex flex-col items-center gap-2 bg-[#222631] border border-[#313646] rounded p-2">
                  {qrDataUrl && (
                    <div className="bg-white p-1.5 rounded">
                      <img src={qrDataUrl} alt="Audience Vote QR" className="w-24 h-24" />
                    </div>
                  )}
                  <div className="font-mono text-[9.5px] text-sky-300 break-all text-center w-full bg-[#151820] px-1.5 py-1 rounded border border-[#2d3240]">
                    {state.network.activeVoteUrl}
                  </div>
                  <div className="flex gap-1 w-full">
                    <button
                      onClick={() => {
                        void navigator.clipboard.writeText(state.network.activeVoteUrl);
                        setCopiedUrl(true);
                        setTimeout(() => setCopiedUrl(false), 1800);
                      }}
                      className="obs-btn flex-1 py-1 rounded text-[10px] font-semibold flex items-center justify-center gap-1"
                    >
                      {copiedUrl ? (
                        <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3 h-3" aria-hidden="true" />
                      )}
                      {copiedUrl ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      onClick={() => window.open('/vote', '_blank', 'width=420,height=780')}
                      className="obs-btn-primary flex-1 py-1 rounded text-[10px] font-semibold flex items-center justify-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" aria-hidden="true" /> Test
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 bg-[#222631] border border-[#313646] rounded p-2">
                  <div className="text-[10px] font-mono font-bold text-[#dce1ec] uppercase">
                    Public Tunnel URL
                  </div>
                  <input
                    aria-label="Public tunnel URL"
                    placeholder="https://xxxx.trycloudflare.com"
                    value={publicUrlInput}
                    onChange={(e) => setPublicUrlInput(e.target.value)}
                    className="obs-input w-full rounded px-2 py-1 text-[10px] font-mono"
                  />
                  <button
                    onClick={() => void savePublicUrl()}
                    className="obs-btn-primary w-full py-1 rounded text-[10.5px] font-bold"
                  >
                    Save URL & QR
                  </button>
                  <div className="text-[9.5px] font-mono text-[#7c8497] truncate">
                    LAN: {state.network.localUrl}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* -------------------------------------------------------------------
            DOCK 5: OBS CONTROLS (STACKED ACTION BUTTONS) — 2 cols
            ------------------------------------------------------------------- */}
        <section className="col-span-2 obs-dock rounded flex flex-col overflow-hidden">
          <div className="obs-dock-header px-2.5 py-1 flex items-center justify-between shrink-0">
            <span className="text-[11px] font-bold text-[#dce1ec]">Controls</span>
          </div>

          <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-1.5 bg-[#1a1d24]">
            <button
              onClick={() => window.open('/wall', '_blank', 'width=1280,height=720')}
              className={`w-full py-1.5 px-2 rounded text-[11px] font-semibold flex items-center justify-between border transition-colors ${
                state.clients.walls > 0
                  ? 'bg-emerald-800/45 border-emerald-500/60 text-emerald-100 hover:bg-emerald-800/65'
                  : 'obs-btn'
              }`}
            >
              <span className="flex items-center gap-1.5 truncate">
                <ExternalLink className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                Open Wall
              </span>
              <span className="text-[10px] font-mono tabular-nums opacity-85">
                {state.clients.walls}
              </span>
            </button>

            <button
              onClick={() => window.open('/floor', '_blank', 'width=1280,height=720')}
              className={`w-full py-1.5 px-2 rounded text-[11px] font-semibold flex items-center justify-between border transition-colors ${
                state.clients.floors > 0
                  ? 'bg-emerald-800/45 border-emerald-500/60 text-emerald-100 hover:bg-emerald-800/65'
                  : 'obs-btn'
              }`}
            >
              <span className="flex items-center gap-1.5 truncate">
                <ExternalLink className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                Open Floor
              </span>
              <span className="text-[10px] font-mono tabular-nums opacity-85">
                {state.clients.floors}
              </span>
            </button>

            <button
              onClick={() =>
                cameraActive ? stopCamera() : void startCamera(selectedCameraId || undefined)
              }
              className={`w-full py-1.5 px-2 rounded text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                cameraActive
                  ? 'bg-emerald-700/80 border-emerald-400/70 text-white hover:bg-emerald-600/80'
                  : 'obs-btn'
              }`}
            >
              {cameraActive ? (
                <>
                  <CameraOff className="w-3.5 h-3.5" aria-hidden="true" /> Stop Camera
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" /> Start Camera
                </>
              )}
            </button>

            <button
              onClick={() => setStudioMode((v) => !v)}
              aria-pressed={studioMode}
              className={`w-full py-1.5 px-2 rounded text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
                studioMode ? 'obs-btn-primary' : 'obs-btn'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
              Studio Mode
            </button>

            <button
              onClick={() => socket.emit('operator:setShowQrBadge', { show: !state.showQrBadge })}
              aria-pressed={state.showQrBadge}
              className={`w-full py-1.5 px-2 rounded text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                state.showQrBadge
                  ? 'bg-sky-900/60 border-sky-500/60 text-sky-200 hover:bg-sky-800/70'
                  : 'obs-btn'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
              QR Badge: {state.showQrBadge ? 'ON' : 'OFF'}
            </button>

            <button
              onClick={() => setEditingCueIndex(inspectedCueIndex)}
              className="obs-btn w-full py-1.5 px-2 rounded text-[11px] font-semibold flex items-center justify-center gap-1.5"
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              Scene Settings
            </button>

            <button
              onClick={() => socket.emit('operator:setBlackout', { blackout: !state.blackout })}
              aria-pressed={state.blackout}
              className={`mt-auto w-full py-2 px-2 rounded text-[11px] font-display font-bold tracking-wider flex items-center justify-center gap-1.5 border transition-colors ${
                state.blackout
                  ? 'bg-red-600 border-red-400 text-white animate-pulse motion-reduce:animate-none'
                  : 'bg-red-950/60 hover:bg-red-900/70 border-red-700/60 text-red-200'
              }`}
            >
              <AlertOctagon className="w-3.5 h-3.5" aria-hidden="true" />
              {state.blackout ? 'BLACKOUT ON' : 'BLACKOUT'}
            </button>
          </div>
        </section>
      </div>

      {/* =====================================================================
          BOTTOM OBS STATUS BAR
          ===================================================================== */}
      <footer className="h-6 shrink-0 bg-[#1f222b] border-t border-[#111318] px-2.5 flex items-center justify-between gap-3 text-[10.5px] font-mono text-[#98a0b3]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex items-center gap-1.5 shrink-0">
            <span
              className={`w-2 h-2 rounded-full ${
                connected ? 'bg-emerald-500' : 'bg-red-500'
              }`}
            />
            <span className={connected ? 'text-emerald-400' : 'text-red-400'}>
              {connected ? 'LIVE' : 'DISC'}
            </span>
          </span>
          <span className="tabular-nums shrink-0">
            WALL: <strong className="text-[#dce1ec]">{state.clients.walls}</strong>
          </span>
          <span className="tabular-nums shrink-0">
            FLOOR: <strong className="text-[#dce1ec]">{state.clients.floors}</strong>
          </span>
          <span className="tabular-nums shrink-0">
            VOTERS: <strong className="text-violet-300">{state.clients.voters}</strong>
          </span>
          <span className="hidden lg:inline truncate text-[#b8c0d4]">
            PGM: #{String(state.currentCueIndex + 1).padStart(2, '0')} {currentCue.title}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="hidden sm:inline">
            CAM:{' '}
            <strong className={cameraActive ? 'text-emerald-400' : 'text-[#7c8497]'}>
              {cameraActive ? calibration.cameraCalibration.mode.toUpperCase() : 'OFF'}
            </strong>
          </span>
          <span className="hidden md:inline">
            TRANS:{' '}
            <strong className="text-[#dce1ec]">
              {TRANSITION_LABELS[state.transition.type]} ({state.transition.durationMs}ms)
            </strong>
          </span>
          <span className="flex items-center gap-1">
            <Volume2 className="w-3 h-3 text-sky-400" aria-hidden="true" />
            <strong className="text-[#dce1ec] uppercase">
              {state.audioTarget === 'muted'
                ? 'MUTED'
                : `${state.audioTarget} ${Math.round(state.masterVolume * 100)}%`}
            </strong>
          </span>
        </div>
      </footer>

      {/* CUE / SCENE PROPERTIES EDITOR MODAL */}
      {editingCueIndex !== null && state.script.cues[editingCueIndex] && (
        <CueEditorModal
          cue={state.script.cues[editingCueIndex]}
          mediaAssets={mediaAssets}
          onClose={() => setEditingCueIndex(null)}
          onUploadMedia={handleUploadMedia}
          onSave={(updated) => {
            const nextCues = state.script.cues.map((c, i) => (i === editingCueIndex ? updated : c));
            void saveScript(nextCues);
            setEditingCueIndex(null);
          }}
          onApplyBoxStylesToAll={(updated, styles) => {
            const ok = window.confirm(
              `ใช้หน้าตากล่อง/หลอดค่าของฉากนี้กับทั้ง ${state.script.cues.length} ฉาก?\n(การแต่งกล่องเดิมของฉากอื่นจะถูกแทนที่ และจะบันทึกฉากนี้ด้วย)`
            );
            if (!ok) return;
            const nextCues = state.script.cues.map((c, i) =>
              i === editingCueIndex
                ? updated
                : { ...c, boxStyles: styles ? structuredClone(styles) : undefined }
            );
            void saveScript(nextCues);
            setEditingCueIndex(null);
          }}
        />
      )}
    </div>
  );
};
