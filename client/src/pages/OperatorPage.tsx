import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertOctagon,
  AlertTriangle,
  Bell,
  Camera,
  CameraOff,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Droplets,
  Edit3,
  ExternalLink,
  Fish,
  Grid,
  GripVertical,
  HeartPulse,
  Music2,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  ScanFace,
  Sliders,
  Square,
  Trash2,
  Trophy,
  Users,
  Volume2,
  Waves,
} from 'lucide-react';
import type {
  AudioTarget,
  CalibrationConfig,
  CueMode,
  FollowPersonUpdate,
  GameStats,
  MediaAsset,
  Point,
  PoseTarget,
  SceneCue,
  SfxName,
  StatKey,
  TrackingMode,
} from '@shared/types';
import { IDENTITY_CORNERS } from '@shared/homography';
import { PersonTracker } from '@shared/personTracker';
import { FOLLOW_PLACEHOLDER_COLORS } from '@shared/follow';
import { useShowSocket } from '../lib/socket';
import { stageAudio } from '../lib/audioEngine';
import { StageCameraTracker } from '../lib/cameraTracker';
import { drawDetections, drawTag } from '../lib/drawDetections';
import { CueEditorModal } from '../components/CueEditorModal';
import { FollowControlPanel } from '../components/FollowControlPanel';
import {
  CameraDetectionSummary,
  EMPTY_DETECTION_SUMMARY,
  type DetectionSummary,
} from '../components/CameraDetectionSummary';

type RightTab = 'network' | 'camera' | 'warp';

const STAT_LIST: Array<{ key: StatKey; label: string; color: string; accent: string }> = [
  { key: 'hp', label: 'HP', color: 'text-rose-700', accent: 'accent-rose-600' },
  { key: 'water', label: 'Water', color: 'text-sky-700', accent: 'accent-sky-600' },
  { key: 'hunger', label: 'Hunger', color: 'text-amber-700', accent: 'accent-amber-600' },
  { key: 'health', label: 'Health', color: 'text-emerald-700', accent: 'accent-emerald-600' },
  { key: 'arsenic', label: 'Arsenic', color: 'text-red-700', accent: 'accent-red-600' },
];

const MODE_BADGE: Record<CueMode, string> = {
  lobby: 'bg-sky-100 text-sky-800 border-sky-300',
  story: 'bg-indigo-100 text-indigo-800 border-indigo-300',
  vote: 'bg-amber-100 text-amber-900 border-amber-300',
  fishing: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  follow: 'bg-violet-100 text-violet-900 border-violet-300',
  ending: 'bg-rose-100 text-rose-900 border-rose-300',
};

const QUICK_SFX: Array<{ sfx: SfxName; label: string; icon: React.ReactNode }> = [
  { sfx: 'splash', label: 'Splash', icon: <Droplets className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" /> },
  { sfx: 'catch', label: 'Catch', icon: <Fish className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" /> },
  { sfx: 'warning', label: 'Warning', icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" /> },
  { sfx: 'heartbeat', label: 'Heartbeat', icon: <HeartPulse className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" /> },
  { sfx: 'vote_start', label: 'Vote', icon: <Bell className="w-3.5 h-3.5 text-violet-600" aria-hidden="true" /> },
  { sfx: 'ending', label: 'Ending', icon: <Music2 className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" /> },
];

export const OperatorPage: React.FC = () => {
  const { socket, connected, state, lastSfx } = useShowSocket('operator');
  const [rightTab, setRightTab] = useState<RightTab>('camera');
  const [warpTarget, setWarpTarget] = useState<'wall' | 'floor'>('floor');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [publicUrlInput, setPublicUrlInput] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [editingCueIndex, setEditingCueIndex] = useState<number | null>(null);
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>([]);
  const [draggingCueId, setDraggingCueId] = useState<string | null>(null);
  const [dragCues, setDragCues] = useState<SceneCue[] | null>(null);

  const cueListRef = useRef<HTMLDivElement>(null);
  const cueItemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const suppressNextClickRef = useRef(false);
  const dragSessionRef = useRef<{
    cueId: string;
    startIndex: number;
    currentIndex: number;
    startX: number;
    startY: number;
    pointerY: number;
    active: boolean;
    holdTimer: number | null;
    cues: SceneCue[];
  } | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [trackerStatus, setTrackerStatus] = useState('กล้องยังไม่เปิด — กดเปิดกล้องเพื่อเริ่ม Tracking');
  const [pickingColor, setPickingColor] = useState(false);
  const [draggingCamCorner, setDraggingCamCorner] = useState<number | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const camCanvasRef = useRef<HTMLCanvasElement>(null);
  const trackerRef = useRef<StageCameraTracker | null>(null);
  // Follow mode: stable person identities + arrival-order object assignment
  const personTrackerRef = useRef(new PersonTracker());
  const followCueIdRef = useRef<string | null>(null);
  const resetFollowOrderRef = useRef(false);
  const detectionSummaryRef = useRef<DetectionSummary>(EMPTY_DETECTION_SUMMARY);
  const streamRef = useRef<MediaStream | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const lastSfxTsRef = useRef(0);
  const [manualPointer, setManualPointer] = useState<Point | null>(null);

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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingCueIndex !== null) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        socket.emit('operator:nextCue');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [socket, editingCueIndex]);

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

  useEffect(() => {
    return () => {
      stopCamera();
      trackerRef.current?.dispose();
    };
  }, []);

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
            ctx.strokeStyle = '#0284c7';
            ctx.lineWidth = 2.5;
            ctx.fillStyle = 'rgba(2, 132, 199, 0.12)';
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
              ctx.fillStyle = '#0284c7';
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

            // FOLLOW MODE: keep people identities across frames, assign objects by arrival order
            const liveCue = stateRef.current?.currentCue;
            const followObjects = liveCue?.mode === 'follow' ? liveCue.followConfig?.objects ?? [] : null;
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
    const currentState = stateRef.current;
    if (!currentState) return;
    const nextScript = { ...currentState.script, cues: nextCues };
    try {
      const res = await fetch('/api/script', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextScript),
      });
      if (!res.ok) {
        setDragCues(null);
      }
    } catch {
      setDragCues(null);
    }
  };

  useEffect(() => {
    if (!dragSessionRef.current?.active) {
      setDragCues(null);
    }
  }, [state?.script.cues]);

  const updateCueDragOrder = (clientY: number) => {
    const session = dragSessionRef.current;
    if (!session || !session.active) return;

    let targetIndex = session.currentIndex;
    for (let i = session.currentIndex + 1; i < session.cues.length; i += 1) {
      const el = cueItemRefs.current.get(session.cues[i].id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientY > rect.top + rect.height * 0.55) {
        targetIndex = i;
      } else {
        break;
      }
    }

    if (targetIndex === session.currentIndex) {
      for (let i = session.currentIndex - 1; i >= 0; i -= 1) {
        const el = cueItemRefs.current.get(session.cues[i].id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (clientY < rect.top + rect.height * 0.45) {
          targetIndex = i;
        } else {
          break;
        }
      }
    }

    if (targetIndex !== session.currentIndex) {
      const [moved] = session.cues.splice(session.currentIndex, 1);
      session.cues.splice(targetIndex, 0, moved);
      session.currentIndex = targetIndex;
      setDragCues([...session.cues]);
    }
  };

  useEffect(() => {
    const finishDrag = (cancelled: boolean) => {
      const session = dragSessionRef.current;
      if (!session) return;
      if (session.holdTimer !== null) {
        window.clearTimeout(session.holdTimer);
      }
      document.body.style.cursor = '';

      if (session.active) {
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);
        setDraggingCueId(null);

        if (!cancelled && session.currentIndex !== session.startIndex) {
          const finalCues = [...session.cues];
          setDragCues(finalCues);
          void saveScript(finalCues);
        } else {
          setDragCues(null);
        }
      }
      dragSessionRef.current = null;
    };

    const onPointerMove = (e: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;
      session.pointerY = e.clientY;

      if (!session.active) {
        const dist = Math.hypot(e.clientX - session.startX, e.clientY - session.startY);
        if (dist >= 6) {
          if (session.holdTimer !== null) {
            window.clearTimeout(session.holdTimer);
            session.holdTimer = null;
          }
          session.active = true;
          document.body.style.cursor = 'grabbing';
          setDraggingCueId(session.cueId);
          setDragCues([...session.cues]);
        }
      }

      if (session.active) {
        updateCueDragOrder(e.clientY);
      }
    };

    const onPointerUp = () => finishDrag(false);
    const onPointerCancel = () => finishDrag(true);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dragSessionRef.current?.active) {
        finishDrag(true);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      if (dragSessionRef.current?.holdTimer) {
        window.clearTimeout(dragSessionRef.current.holdTimer);
      }
      document.body.style.cursor = '';
    };
  }, []);

  useEffect(() => {
    if (!draggingCueId) return;
    let rafId = 0;

    const autoScroll = () => {
      const container = cueListRef.current;
      const session = dragSessionRef.current;
      if (container && session?.active) {
        const rect = container.getBoundingClientRect();
        const edge = 52;
        if (session.pointerY < rect.top + edge) {
          const factor = Math.max(0.2, (rect.top + edge - session.pointerY) / edge);
          container.scrollTop -= Math.ceil(10 * factor);
          updateCueDragOrder(session.pointerY);
        } else if (session.pointerY > rect.bottom - edge) {
          const factor = Math.max(0.2, (session.pointerY - (rect.bottom - edge)) / edge);
          container.scrollTop += Math.ceil(10 * factor);
          updateCueDragOrder(session.pointerY);
        }
      }
      rafId = requestAnimationFrame(autoScroll);
    };

    rafId = requestAnimationFrame(autoScroll);
    return () => cancelAnimationFrame(rafId);
  }, [draggingCueId]);

  const handleCuePointerDown = (e: React.PointerEvent<HTMLDivElement>, cue: SceneCue) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const baseCues = dragCues ?? stateRef.current?.script.cues;
    if (!baseCues || baseCues.length < 2) return;
    const startIndex = baseCues.findIndex((c) => c.id === cue.id);
    if (startIndex === -1) return;

    if (dragSessionRef.current?.holdTimer) {
      window.clearTimeout(dragSessionRef.current.holdTimer);
    }

    const session = {
      cueId: cue.id,
      startIndex,
      currentIndex: startIndex,
      startX: e.clientX,
      startY: e.clientY,
      pointerY: e.clientY,
      active: false,
      holdTimer: null as number | null,
      cues: [...baseCues],
    };

    session.holdTimer = window.setTimeout(() => {
      if (dragSessionRef.current !== session) return;
      session.holdTimer = null;
      session.active = true;
      document.body.style.cursor = 'grabbing';
      setDraggingCueId(session.cueId);
      setDragCues([...session.cues]);
      if (navigator.vibrate) {
        navigator.vibrate(10);
      }
    }, 180);

    dragSessionRef.current = session;
  };

  /** Move a cue so it lands in insertion gap `slot` (0 = before first, length = after last). */
  const moveCueToSlot = (from: number, slot: number) => {
    if (!state) return;
    const to = slot > from ? slot - 1 : slot;
    if (to === from || to < 0 || to >= state.script.cues.length) return;
    const next = [...state.script.cues];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    void saveScript(next);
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

  const emitManualFloorPoint = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setManualPointer({ x, y });
    socket.emit('floor:pointers', {
      pointers: [{ id: 'manual-op', x, y, source: 'manual', label: 'Operator' }],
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
      <div className="w-screen h-screen bg-[#f1f5f9] flex items-center justify-center text-slate-700 font-display font-bold tracking-wider">
        Connecting to Stage Server (Operator Console)...
      </div>
    );
  }

  const { currentCue, stats, vote, calibration } = state;
  const nextCue = state.script.cues[state.currentCueIndex + 1] ?? null;
  const activeWarp = warpTarget === 'wall' ? calibration.wallWarp : calibration.floorWarp;

  return (
    <div
      className="h-screen w-screen bg-[#f1f5f9] text-slate-900 flex flex-col overflow-hidden"
      onClick={() => stageAudio.unlock()}
    >
      {/* TOP LIGHT STUDIO BAR */}
      <header className="h-14 shrink-0 border-b border-slate-200 bg-white px-4 flex items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2.5 font-display font-bold tracking-wider text-base text-slate-900 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-sky-100 border border-sky-300 flex items-center justify-center">
              <Waves className="w-4 h-4 text-sky-700" aria-hidden="true" />
            </div>
            <span className="hidden sm:inline">MEKONG STAGE DESK</span>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs font-mono font-bold">
            <span
              className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 ${
                connected
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : 'bg-red-50 border-red-300 text-red-800'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  connected ? 'bg-emerald-500' : 'bg-red-500'
                }`}
              />
              Server: {connected ? 'ON' : 'OFF'}
            </span>
            <span
              className={`px-2.5 py-1 rounded-md border tabular-nums ${
                state.clients.walls > 0
                  ? 'bg-sky-50 border-sky-300 text-sky-800'
                  : 'bg-slate-100 border-slate-200 text-slate-600'
              }`}
            >
              Wall: {state.clients.walls}
            </span>
            <span
              className={`px-2.5 py-1 rounded-md border tabular-nums ${
                state.clients.floors > 0
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : 'bg-slate-100 border-slate-200 text-slate-600'
              }`}
            >
              Floor: {state.clients.floors}
            </span>
            <span className="px-2.5 py-1 rounded-md bg-violet-50 border border-violet-300 text-violet-800 flex items-center gap-1.5 tabular-nums">
              <Users className="w-3.5 h-3.5" aria-hidden="true" /> {state.clients.voters}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => window.open('/wall', '_blank', 'width=1280,height=720')}
            className="text-xs font-semibold bg-slate-50 hover:bg-slate-100 border border-slate-300 px-3 py-1.5 rounded-lg flex items-center gap-1.5 text-slate-800 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" /> Wall
          </button>
          <button
            onClick={() => window.open('/floor', '_blank', 'width=1280,height=720')}
            className="text-xs font-semibold bg-slate-50 hover:bg-slate-100 border border-slate-300 px-3 py-1.5 rounded-lg flex items-center gap-1.5 text-slate-800 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" /> Floor
          </button>

          <div className="hidden lg:flex items-center gap-2 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1 text-xs">
            <Volume2 className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
            <select
              aria-label="Audio output target"
              value={state.audioTarget}
              onChange={(e) =>
                socket.emit('operator:setAudioConfig', {
                  audioTarget: e.target.value as AudioTarget,
                  masterVolume: state.masterVolume,
                })
              }
              className="bg-transparent text-slate-800 font-semibold cursor-pointer"
            >
              <option value="wall">Audio → Wall</option>
              <option value="operator">Audio → Desk</option>
              <option value="muted">Muted</option>
            </select>
            <input
              aria-label="Master Volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={state.masterVolume}
              onChange={(e) =>
                socket.emit('operator:setAudioConfig', {
                  audioTarget: state.audioTarget,
                  masterVolume: Number(e.target.value),
                })
              }
              className="w-16 accent-sky-600"
            />
          </div>

          <button
            onClick={() => socket.emit('operator:setShowQrBadge', { show: !state.showQrBadge })}
            aria-pressed={state.showQrBadge}
            className={`text-xs font-semibold px-3 py-1.5 rounded-lg border flex items-center gap-1.5 transition-colors ${
              state.showQrBadge
                ? 'bg-sky-100 border-sky-400 text-sky-900'
                : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
            title="เปิด/ปิด QR Code มุมจอกำแพง"
          >
            <QrCode className="w-3.5 h-3.5" aria-hidden="true" /> QR
          </button>

          <button
            onClick={() => socket.emit('operator:setBlackout', { blackout: !state.blackout })}
            aria-pressed={state.blackout}
            className={`text-xs font-display font-bold tracking-wider px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors ${
              state.blackout
                ? 'bg-red-600 text-white animate-pulse motion-reduce:animate-none'
                : 'bg-red-50 hover:bg-red-100 border border-red-300 text-red-800'
            }`}
          >
            <AlertOctagon className="w-3.5 h-3.5" aria-hidden="true" />
            {state.blackout ? 'BLACKOUT ON' : 'BLACKOUT'}
          </button>
        </div>
      </header>

      {/* MAIN 3-COLUMN WORKSPACE */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* LEFT COLUMN: CUE LIST (3 cols) */}
        <section className="lg:col-span-3 border-r border-slate-200 bg-white flex flex-col overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-display text-xs font-bold uppercase tracking-[0.14em] text-slate-700">
                SHOW CUE LIST ({state.script.cues.length})
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    const newCue: SceneCue = {
                      id: `cue-${Date.now()}`,
                      title: `New Cue ${state.script.cues.length + 1}`,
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
                  }}
                  className="text-xs font-bold bg-sky-50 hover:bg-sky-100 border border-sky-300 text-sky-800 px-2.5 py-1 rounded-md flex items-center gap-1 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" /> เพิ่ม Cue
                </button>
                <button
                  onClick={() => socket.emit('operator:resetShow')}
                  aria-label="Reset show to beginning"
                  className="text-xs bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 p-1.5 rounded-md transition-colors"
                  title="รีเซ็ตโชว์กลับไปเริ่ม Cue 1"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => socket.emit('operator:prevCue')}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 py-2.5 rounded-lg text-xs font-display font-bold tracking-wider flex items-center justify-center gap-1 text-slate-800 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" /> PREV
              </button>
              <button
                onClick={() => socket.emit('operator:nextCue')}
                className="bg-sky-600 hover:bg-sky-500 text-white py-2.5 rounded-lg text-xs font-display font-bold tracking-wider flex items-center justify-center gap-1 transition-colors shadow-sm"
              >
                NEXT (Space) <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div
            ref={cueListRef}
            className={`flex-1 overflow-y-auto p-2.5 space-y-2 bg-slate-50/70 ${
              draggingCueId ? 'select-none touch-none' : ''
            }`}
          >
            {(dragCues ?? state.script.cues).map((cue, idx) => {
              const active = cue.id === state.currentCue.id;
              const isDragging = cue.id === draggingCueId;
              const scriptIdx = state.script.cues.findIndex((c) => c.id === cue.id);
              return (
                <div
                  key={cue.id}
                  ref={(el) => {
                    if (el) cueItemRefs.current.set(cue.id, el);
                    else cueItemRefs.current.delete(cue.id);
                  }}
                  role="button"
                  tabIndex={0}
                  title="คลิกเพื่อเลือกฉาก หรือกดค้างแล้วลากเพื่อเปลี่ยนลำดับ (หรือ Alt + ↑/↓)"
                  onPointerDown={(e) => handleCuePointerDown(e, cue)}
                  onClick={() => {
                    if (suppressNextClickRef.current) return;
                    socket.emit('operator:goToCue', { cueId: cue.id });
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter') socket.emit('operator:goToCue', { cueId: cue.id });
                    if (e.altKey && e.key === 'ArrowUp' && scriptIdx > 0) {
                      e.preventDefault();
                      moveCueToSlot(scriptIdx, scriptIdx - 1);
                    }
                    if (e.altKey && e.key === 'ArrowDown' && scriptIdx !== -1) {
                      e.preventDefault();
                      moveCueToSlot(scriptIdx, scriptIdx + 2);
                    }
                  }}
                  className={`rounded-xl p-3 border-2 transition-[transform,box-shadow,border-color,background-color] duration-150 select-none ${
                    isDragging
                      ? 'bg-sky-50 border-sky-500 ring-2 ring-sky-400/50 shadow-xl scale-[1.02] z-10 relative cursor-grabbing'
                      : active
                      ? 'bg-sky-50 border-sky-500 shadow-sm cursor-grab'
                      : 'bg-white border-slate-200 hover:border-slate-400 cursor-grab'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`pt-0.5 shrink-0 touch-none ${
                          isDragging ? 'text-sky-600' : 'text-slate-400'
                        }`}
                      >
                        <GripVertical className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider">
                          <span className={active ? 'text-sky-700' : 'text-slate-500'}>
                            #{String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded border ${MODE_BADGE[cue.mode]}`}>
                            {cue.mode}
                          </span>
                          {cue.day > 0 && <span className="text-slate-600">D{cue.day}</span>}
                        </div>
                        <div className="text-sm font-bold text-slate-900 truncate mt-1.5">
                          {cue.title}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        aria-label={`แก้ไข ${cue.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (scriptIdx !== -1) setEditingCueIndex(scriptIdx);
                        }}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-sky-600 hover:text-white text-slate-700 border border-slate-200 transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      {state.script.cues.length > 1 && (
                        <button
                          aria-label={`ลบ ${cue.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void saveScript(state.script.cues.filter((c) => c.id !== cue.id));
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-red-600 hover:text-white text-slate-600 border border-slate-200 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* CENTER COLUMN: LIVE VOTE, FLOOR OVERRIDE & STATS (5 cols) */}
        <section className="lg:col-span-5 border-r border-slate-200 overflow-y-auto p-4 space-y-4 bg-[#f1f5f9]">
          {/* Active Cue + Next Up */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3.5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[11px] font-mono font-bold uppercase tracking-widest text-sky-700">
                  <span className="w-2 h-2 rounded-full bg-sky-500" />
                  LIVE CUE • DAY {currentCue.day} ({currentCue.timeLabel})
                </div>
                <h2 className="font-display text-xl font-bold text-slate-900 mt-0.5 truncate">
                  {currentCue.title}
                </h2>
                {nextCue && (
                  <div className="text-xs text-slate-600 mt-1 truncate">
                    <span className="font-mono font-bold uppercase text-slate-700">NEXT UP:</span>{' '}
                    {nextCue.title}
                  </div>
                )}
              </div>
              <button
                onClick={() => setEditingCueIndex(state.currentCueIndex)}
                className="text-xs font-semibold bg-slate-100 hover:bg-slate-200 border border-slate-300 px-3 py-2 rounded-lg flex items-center gap-1.5 shrink-0 text-slate-800 transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" /> แก้ฉากนี้
              </button>
            </div>

            {currentCue.voteConfig ? (
              <div className="bg-amber-50/70 border border-amber-300 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-display text-xs font-bold text-amber-900 uppercase tracking-[0.14em]">
                    KAHOOT VOTE CONTROL
                  </div>
                  <div className="text-xs font-mono font-bold text-slate-700 tabular-nums">
                    <span className="text-sky-700 uppercase">{vote?.status ?? 'idle'}</span> •{' '}
                    {vote?.remainingSec ?? currentCue.voteConfig.durationSec}s •{' '}
                    {vote?.totalVotes ?? 0} votes
                  </div>
                </div>

                <div className="text-sm font-bold text-slate-900">{currentCue.voteConfig.question}</div>

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => socket.emit('operator:startVote', { cueId: currentCue.id })}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white font-display font-bold text-xs px-4 py-2 rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> START VOTE
                  </button>
                  <button
                    onClick={() => socket.emit('operator:lockVote')}
                    disabled={!vote || vote.status !== 'active'}
                    className="bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-white font-display font-bold text-xs px-4 py-2 rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> LOCK & APPLY
                  </button>
                  <button
                    onClick={() => socket.emit('operator:resetVote')}
                    className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-semibold text-xs px-3 py-2 rounded-lg transition-colors"
                  >
                    RESET
                  </button>
                </div>

                <div className="space-y-2 pt-1">
                  {currentCue.voteConfig.options.map((opt) => {
                    const pct = vote?.percentages[opt.id] ?? 0;
                    const count = vote?.counts[opt.id] ?? 0;
                    const isWinner = vote?.winnerOptionId === opt.id;
                    return (
                      <div
                        key={opt.id}
                        className={`rounded-lg p-2.5 border ${
                          isWinner
                            ? 'bg-amber-100/80 border-amber-400'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs mb-1.5 gap-2">
                          <span className="font-bold text-slate-900 flex items-center gap-2 min-w-0">
                            {(opt.imageSrc || opt.imageUrl) && (
                              <img
                                src={opt.imageSrc || opt.imageUrl}
                                alt={opt.label}
                                className="w-8 h-8 rounded-md object-contain bg-slate-50 border border-slate-200 shrink-0"
                              />
                            )}
                            {isWinner && (
                              <Trophy className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                            )}
                            <span className="truncate">{opt.label}</span>
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-sky-700 tabular-nums">
                              {pct}% ({count})
                            </span>
                            <button
                              onClick={() =>
                                socket.emit('operator:lockVote', { overrideOptionId: opt.id })
                              }
                              className="text-[11px] bg-slate-100 hover:bg-amber-500 hover:text-white border border-slate-300 px-2 py-0.5 rounded font-semibold text-slate-700 transition-colors"
                            >
                              Override Win
                            </button>
                          </div>
                        </div>
                        <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full transition-all duration-300"
                            style={{ width: `${pct}%`, backgroundColor: opt.color }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3">
                ฉากนี้ไม่มีคำถามโหวต (โหมด:{' '}
                <span className="font-mono font-bold text-sky-700 uppercase">{currentCue.mode}</span>)
                — กด “แก้ฉากนี้” หากต้องการเพิ่ม Choice โหวต
              </div>
            )}
          </div>

          {currentCue.mode === 'follow' && (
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
          )}

          {/* Interactive Floor Mini-Map (Manual Override) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-display text-xs font-bold uppercase tracking-[0.14em] text-emerald-700 flex items-center gap-1.5">
                  <Fish className="w-4 h-4" aria-hidden="true" /> FLOOR MINI-MAP (MANUAL OVERRIDE)
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  คลิกหรือลากบนพื้นที่แม่น้ำเพื่อสร้างคลื่นน้ำ / จับปลาแทนกล้องได้ทันที
                </p>
              </div>
              <button
                onClick={() =>
                  socket.emit('operator:manualCatch', {
                    x: manualPointer?.x ?? 0.32,
                    y: manualPointer?.y ?? 0.5,
                  })
                }
                className="bg-amber-500 hover:bg-amber-400 text-white font-display font-bold text-xs px-3.5 py-2 rounded-lg flex items-center gap-1.5 shrink-0 transition-colors shadow-sm"
              >
                <Fish className="w-4 h-4" aria-hidden="true" /> Catch Fish Now
              </button>
            </div>

            <div
              onMouseDown={emitManualFloorPoint}
              onMouseMove={(e) => {
                if (e.buttons === 1) emitManualFloorPoint(e);
              }}
              onMouseLeave={() => setManualPointer(null)}
              className="relative h-44 w-full rounded-xl bg-slate-100 border border-slate-300 overflow-hidden cursor-crosshair select-none"
            >
              <div
                style={{
                  left: `${calibration.floorRiverLayout.leftPercent}%`,
                  width: `${calibration.floorRiverLayout.widthPercent}%`,
                }}
                className={`absolute inset-y-0 transition-colors border-x-2 border-sky-400 ${
                  currentCue.floorSettings.riverContamination > 65
                    ? 'bg-red-200/80'
                    : currentCue.floorSettings.riverContamination > 35
                    ? 'bg-amber-200/80'
                    : 'bg-sky-200/80'
                }`}
              >
                <div className="text-[11px] text-slate-800 font-mono font-bold p-2 tabular-nums">
                  RIVER ZONE • {currentCue.floorSettings.fishCount} fish
                </div>
              </div>
              <div className="absolute right-3 bottom-2 text-[11px] text-slate-700 font-mono font-semibold tabular-nums">
                PERFORMER BANK • CAUGHT: {state.fishCaughtCount} (Total {state.fishCaughtTotal})
              </div>
              {manualPointer && (
                <div
                  style={{
                    left: `${manualPointer.x * 100}%`,
                    top: `${manualPointer.y * 100}%`,
                  }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 border-amber-600 bg-amber-400/30"
                />
              )}
            </div>
          </div>

          {/* Live Stats Override & Quick SFX */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3.5 shadow-sm">
            <div className="font-display text-xs font-bold uppercase tracking-[0.14em] text-slate-700">
              LIVE STATS OVERRIDE
            </div>
            <div className="space-y-2.5">
              {STAT_LIST.map(({ key, label, color, accent }) => {
                const val = stats[key as keyof GameStats];
                return (
                  <div key={key} className="flex items-center gap-2.5 text-xs">
                    <span className={`w-16 font-display font-bold ${color}`}>{label}</span>
                    <button
                      aria-label={`ลด ${label} 10`}
                      onClick={() => socket.emit('operator:adjustStats', { delta: { [key]: -10 } })}
                      className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-red-100 hover:text-red-800 border border-slate-300 font-mono font-bold text-slate-700 transition-colors"
                    >
                      -10
                    </button>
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
                      className={`flex-1 ${accent}`}
                    />
                    <span className="w-11 text-right font-mono font-bold tabular-nums text-slate-900">
                      {val}%
                    </span>
                    <button
                      aria-label={`เพิ่ม ${label} 10`}
                      onClick={() => socket.emit('operator:adjustStats', { delta: { [key]: 10 } })}
                      className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-emerald-100 hover:text-emerald-800 border border-slate-300 font-mono font-bold text-slate-700 transition-colors"
                    >
                      +10
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-200">
              <div className="font-display text-[11px] uppercase tracking-wider text-slate-700 mb-2 font-bold">
                QUICK SFX PAD
              </div>
              <div className="flex flex-wrap gap-2">
                {QUICK_SFX.map(({ sfx, label, icon }) => (
                  <button
                    key={sfx}
                    onClick={() => socket.emit('operator:playSfx', { sfx })}
                    className="text-xs font-semibold bg-slate-50 hover:bg-slate-100 border border-slate-300 px-3 py-1.5 rounded-lg flex items-center gap-1.5 text-slate-800 transition-colors"
                  >
                    {icon}
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN: CAMERA (4 MODES), WARPING & QR (4 cols) */}
        <section className="lg:col-span-4 bg-white flex flex-col overflow-hidden">
          <div
            role="tablist"
            aria-label="Stage setup panels"
            className="grid grid-cols-3 border-b border-slate-200 text-xs font-display font-bold tracking-wider"
          >
            {(
              [
                ['camera', 'Camera', Camera],
                ['warp', 'Warping', Grid],
                ['network', 'QR & Net', QrCode],
              ] as const
            ).map(([tabId, label, Icon]) => {
              const selected = rightTab === tabId;
              return (
                <button
                  key={tabId}
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setRightTab(tabId)}
                  className={`py-3 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
                    selected
                      ? 'border-sky-600 text-sky-800 bg-sky-50/80'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" /> {label}
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* TAB 1: 4-MODE CAMERA TRACKING */}
            {rightTab === 'camera' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    onClick={() =>
                      cameraActive ? stopCamera() : void startCamera(selectedCameraId || undefined)
                    }
                    className={`flex-1 py-2.5 rounded-lg text-xs font-display font-bold tracking-wider flex items-center justify-center gap-1.5 transition-colors shadow-sm ${
                      cameraActive
                        ? 'bg-red-50 border border-red-300 text-red-700 hover:bg-red-100'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    }`}
                  >
                    {cameraActive ? (
                      <>
                        <CameraOff className="w-4 h-4" aria-hidden="true" /> ปิดกล้อง
                      </>
                    ) : (
                      <>
                        <Camera className="w-4 h-4" aria-hidden="true" /> เปิดกล้อง Tracking
                      </>
                    )}
                  </button>
                  {cameras.length > 1 && (
                    <select
                      aria-label="Select webcam device"
                      value={selectedCameraId}
                      onChange={(e) => {
                        setSelectedCameraId(e.target.value);
                        if (cameraActive) void startCamera(e.target.value);
                      }}
                      className="bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-2 text-xs max-w-[140px] text-slate-800"
                    >
                      {cameras.map((c, i) => (
                        <option key={c.deviceId} value={c.deviceId}>
                          {c.label || `Camera ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <video ref={videoRef} playsInline muted className="hidden" />
                <div className="relative rounded-xl overflow-hidden bg-slate-100 border border-slate-300 aspect-[4/3]">
                  <canvas
                    ref={camCanvasRef}
                    width={480}
                    height={360}
                    onMouseDown={handleCamMouseDown}
                    onMouseMove={handleCamMouseMove}
                    onMouseUp={() => setDraggingCamCorner(null)}
                    onMouseLeave={() => setDraggingCamCorner(null)}
                    className={`w-full h-full object-contain ${
                      pickingColor ? 'cursor-crosshair' : 'cursor-pointer'
                    }`}
                  />
                  {!cameraActive && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-xs text-slate-600 p-5 text-center leading-relaxed">
                      <Camera className="w-8 h-8 mb-2 text-slate-400" aria-hidden="true" />
                      กด “เปิดกล้อง Tracking” เพื่อเริ่มจับการเคลื่อนไหว
                      <br />
                      และลากหมุด 4 มุม (TL / TR / BR / BL) ให้ตรงกรอบพื้นเวที
                    </div>
                  )}
                </div>

                <CameraDetectionSummary summaryRef={detectionSummaryRef} cameraActive={cameraActive} />

                <div className="text-[11px] font-mono font-semibold bg-sky-50 border border-sky-200 px-3 py-2 rounded-lg text-sky-900">
                  {trackerStatus}
                </div>

                <button
                  role="switch"
                  aria-checked={Boolean(calibration.cameraCalibration.detectFaces)}
                  onClick={() =>
                    updateCalibration((c) => {
                      c.cameraCalibration.detectFaces = !c.cameraCalibration.detectFaces;
                      return c;
                    })
                  }
                  className={`w-full flex items-center gap-3 rounded-lg border-2 px-3 py-2.5 text-left transition-colors ${
                    calibration.cameraCalibration.detectFaces
                      ? 'bg-rose-50 border-rose-400'
                      : 'bg-slate-50 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <ScanFace
                    className={`w-5 h-5 shrink-0 ${
                      calibration.cameraCalibration.detectFaces ? 'text-rose-600' : 'text-slate-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs font-bold text-slate-900">ตรวจจับใบหน้า (Face Detection)</span>
                    <span className="block text-[11px] text-slate-600">
                      ตีกรอบใบหน้าบนภาพกล้อง — ใช้ได้กับทุกโหมด (ไม่วิเคราะห์อารมณ์)
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={`relative w-9 h-5 rounded-full shrink-0 transition-colors ${
                      calibration.cameraCalibration.detectFaces ? 'bg-rose-500' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-[left] ${
                        calibration.cameraCalibration.detectFaces ? 'left-[18px]' : 'left-0.5'
                      }`}
                    />
                  </span>
                </button>

                <div>
                  <div className="font-display text-xs text-slate-700 font-bold uppercase tracking-wider mb-2">
                    Tracking Engine (4 โหมด)
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {(
                      [
                        ['ml5', 'ml5.js BodyPose'],
                        ['mediapipe', 'MediaPipe (Offline)'],
                        ['color', 'Color Prop'],
                        ['motion', 'Motion Diff'],
                      ] as Array<[TrackingMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        aria-pressed={calibration.cameraCalibration.mode === mode}
                        onClick={() =>
                          updateCalibration((c) => {
                            c.cameraCalibration.mode = mode;
                            return c;
                          })
                        }
                        className={`py-2.5 px-3 rounded-lg border-2 font-bold text-left transition-colors ${
                          calibration.cameraCalibration.mode === mode
                            ? 'bg-sky-50 border-sky-500 text-sky-900'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {(calibration.cameraCalibration.mode === 'ml5' ||
                  calibration.cameraCalibration.mode === 'mediapipe') && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="text-xs text-slate-800 font-bold">
                      จุดบนร่างกายที่ต้องการ Track
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-xs">
                      {(
                        [
                          ['hands', 'มือ (แทงฉมวก)'],
                          ['feet', 'เท้า (เดินลุยน้ำ)'],
                          ['both', 'มือ + เท้า (Multi)'],
                          ['torso', 'กลางลำตัว'],
                        ] as Array<[PoseTarget, string]>
                      ).map(([target, label]) => (
                        <button
                          key={target}
                          aria-pressed={calibration.cameraCalibration.poseTarget === target}
                          onClick={() =>
                            updateCalibration((c) => {
                              c.cameraCalibration.poseTarget = target;
                              return c;
                            })
                          }
                          className={`py-2 px-2.5 rounded-lg border transition-colors ${
                            calibration.cameraCalibration.poseTarget === target
                              ? 'bg-amber-100 border-amber-500 text-amber-950 font-bold'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-400'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {calibration.cameraCalibration.mode === 'color' && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-800 font-bold">สีเป้าหมาย (ปลายฉมวก)</span>
                      <div className="flex items-center gap-2">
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
                          className="w-8 h-8 rounded cursor-pointer bg-transparent"
                        />
                        <button
                          onClick={() => setPickingColor((p) => !p)}
                          className={`px-3 py-1.5 rounded-lg font-bold transition-colors ${
                            pickingColor
                              ? 'bg-amber-500 text-white'
                              : 'bg-white hover:bg-slate-100 border border-slate-300 text-slate-800'
                          }`}
                        >
                          {pickingColor ? 'คลิกบนภาพกล้อง...' : 'จิ้มสีจากกล้อง'}
                        </button>
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-700 mb-1">
                        <span>Color Tolerance</span>
                        <span className="font-mono tabular-nums font-bold">
                          {calibration.cameraCalibration.tolerance}
                        </span>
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
                        className="w-full accent-sky-600"
                      />
                    </div>
                  </div>
                )}

                {calibration.cameraCalibration.mode === 'motion' && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
                    <div className="flex justify-between text-slate-700 mb-1">
                      <span>Motion Sensitivity</span>
                      <span className="font-mono tabular-nums font-bold">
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
                      className="w-full accent-sky-600"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between text-xs pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 font-medium">
                    <input
                      type="checkbox"
                      checked={calibration.cameraCalibration.mirrorX}
                      onChange={(e) =>
                        updateCalibration((c) => {
                          c.cameraCalibration.mirrorX = e.target.checked;
                          return c;
                        })
                      }
                      className="accent-sky-600 w-4 h-4"
                    />
                    <span>Mirror ซ้าย-ขวา</span>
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
                    className="text-sky-700 hover:underline font-semibold"
                  >
                    รีเซ็ตกรอบ 4 มุมกล้อง
                  </button>
                </div>
              </div>
            )}

            {/* TAB 2: 4-POINT PROJECTOR WARPING & RIVER LAYOUT */}
            {rightTab === 'warp' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    aria-pressed={warpTarget === 'wall'}
                    onClick={() => setWarpTarget('wall')}
                    className={`py-2.5 rounded-lg font-display font-bold border-2 transition-colors ${
                      warpTarget === 'wall'
                        ? 'bg-amber-50 border-amber-500 text-amber-900'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    Wall Projector
                  </button>
                  <button
                    aria-pressed={warpTarget === 'floor'}
                    onClick={() => setWarpTarget('floor')}
                    className={`py-2.5 rounded-lg font-display font-bold border-2 transition-colors ${
                      warpTarget === 'floor'
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    Floor Projector
                  </button>
                </div>

                <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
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
                      className="accent-sky-600 w-4 h-4"
                    />
                    <span>แสดง Calibration Grid</span>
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
                    className="text-sky-700 hover:underline font-semibold"
                  >
                    Reset 4 มุม
                  </button>
                </div>

                <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  {(['Top-Left (TL)', 'Top-Right (TR)', 'Bottom-Right (BR)', 'Bottom-Left (BL)'] as const).map(
                    (label, idx) => {
                      const pt = activeWarp.corners[idx];
                      return (
                        <div key={label} className="space-y-1">
                          <div className="flex justify-between font-bold text-slate-800">
                            <span>{label}</span>
                            <span className="font-mono text-sky-700 tabular-nums">
                              ({pt.x.toFixed(2)}, {pt.y.toFixed(2)})
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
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
                              className="accent-sky-600"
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
                              className="accent-amber-600"
                            />
                          </div>
                        </div>
                      );
                    }
                  )}
                </div>

                <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <div className="font-display font-bold text-emerald-800 flex items-center gap-1.5 uppercase tracking-wider">
                    <Sliders className="w-3.5 h-3.5" aria-hidden="true" /> Floor River Layout
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-700 font-medium">
                      <span>ระยะจากขอบซ้าย</span>
                      <span className="font-mono tabular-nums font-bold">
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
                      className="w-full accent-emerald-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-700 font-medium">
                      <span>ความกว้างแม่น้ำ</span>
                      <span className="font-mono tabular-nums font-bold">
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
                      className="w-full accent-emerald-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-700 font-medium">
                      <span>ความเร็วกระแสน้ำ</span>
                      <span className="font-mono tabular-nums font-bold">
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
                      className="w-full accent-sky-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-700 font-medium">
                      <span>รัศมีจับปลา (Hitbox)</span>
                      <span className="font-mono tabular-nums font-bold">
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
                      className="w-full accent-amber-600"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: NETWORK & AUDIENCE QR CODE */}
            {rightTab === 'network' && (
              <div className="space-y-4 text-xs">
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col items-center text-center space-y-3">
                  {qrDataUrl && (
                    <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-sm">
                      <img src={qrDataUrl} alt="Audience Vote QR" className="w-44 h-44" />
                    </div>
                  )}
                  <div className="font-mono font-semibold text-sky-900 break-all bg-white px-3 py-2 rounded-lg w-full border border-slate-300">
                    {state.network.activeVoteUrl}
                  </div>
                  <div className="flex gap-2 w-full">
                    <button
                      onClick={() => {
                        void navigator.clipboard.writeText(state.network.activeVoteUrl);
                        setCopiedUrl(true);
                        setTimeout(() => setCopiedUrl(false), 1800);
                      }}
                      className="flex-1 bg-white hover:bg-slate-100 border border-slate-300 py-2 rounded-lg font-semibold text-slate-800 flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {copiedUrl ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {copiedUrl ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}
                    </button>
                    <button
                      onClick={() => window.open('/vote', '_blank', 'width=420,height=780')}
                      className="flex-1 bg-violet-600 hover:bg-violet-500 text-white py-2 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> ทดสอบหน้าโหวต
                    </button>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <div className="font-display font-bold text-slate-800 uppercase tracking-wider">
                    Public Tunnel URL (สำหรับผู้ชม 4G/5G)
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    หากผู้ชมไม่ได้ต่อ Wi-Fi เวที ให้รัน{' '}
                    <code className="font-mono text-sky-800 bg-sky-100 px-1.5 py-0.5 rounded font-semibold">
                      cloudflared tunnel --url http://localhost:3001
                    </code>{' '}
                    แล้ววาง URL ที่นี่ QR Code บนจอกำแพงจะอัปเดตทันที
                  </p>
                  <input
                    aria-label="Public tunnel URL"
                    placeholder="https://xxxx.trycloudflare.com (เว้นว่างเพื่อใช้ LAN)"
                    value={publicUrlInput}
                    onChange={(e) => setPublicUrlInput(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-mono"
                  />
                  <button
                    onClick={() => void savePublicUrl()}
                    className="w-full bg-sky-600 hover:bg-sky-500 text-white font-display font-bold py-2.5 rounded-lg transition-colors shadow-sm"
                  >
                    อัปเดต URL & QR Code
                  </button>
                  <div className="text-[11px] text-slate-600 font-mono">
                    Auto Local LAN: {state.network.localUrl}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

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
              i === editingCueIndex ? updated : { ...c, boxStyles: styles ? structuredClone(styles) : undefined }
            );
            void saveScript(nextCues);
            setEditingCueIndex(null);
          }}
        />
      )}
    </div>
  );
};
