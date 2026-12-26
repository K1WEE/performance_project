import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Box,
  ChevronLeft,
  Eye,
  EyeOff,
  ExternalLink,
  Flame,
  Grid3x3,
  Image as ImageIcon,
  Layers3,
  Lock,
  Map,
  Paintbrush,
  PenLine,
  Plus,
  Projector,
  Redo2,
  Rotate3d,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  Video,
  WandSparkles,
} from 'lucide-react';
import type {
  GhostArcadeCueLink,
  MediaAsset,
  SceneContainer,
  SceneCue,
  SceneFolder,
  SceneInkStroke,
  SceneItem,
  SceneItemKind,
  SceneMapping,
  SceneMappingSurface,
  ScenePreview,
  ShowScript,
} from '@shared/types';
import { IDENTITY_CORNERS, computeHomography, isPointInPolygon, projectPoint } from '@shared/homography';
import {
  containerCorners,
  containerToSurface,
  cornersForAspect,
  createMesh,
  extractGroup,
  extractInstance,
  instantiateGroup,
  isEmptyFrame,
  itemCorners,
  moveSurfaceHandle,
  translateSurface,
  untag,
  type SurfaceHandle,
} from '@shared/surfaceMapping';
import { MappingHandles, MappingInspector, type MapTool } from '../components/MappingEditor';
import { SceneGroupShelf } from '../components/SceneGroupShelf';
import { GroupHandles, GroupPosePanel, useGroupPose } from '../components/GroupTransform';
import { ScaledWallMonitor } from '../components/StageMonitorPreview';
import { SceneLayersOverlay, SurfaceSpace } from '../components/SceneLayersOverlay';
import { useShowSocket } from '../lib/socket';

type PaletteEntry = { kind: SceneItemKind; label: string; src?: string };
type DragState =
  | { type: 'container'; containerId: string; startX: number; startY: number; originX: number; originY: number }
  | {
      type: 'item';
      containerId: string;
      itemId: string;
      startX: number;
      startY: number;
      originX: number;
      originY: number;
      containerWidth: number;
      containerHeight: number;
    }
  | {
      type: 'warp';
      containerId: string;
      itemId?: string;
      index: number;
      startX: number;
      startY: number;
      /** Set by the first move */
      origin: SceneMappingSurface | null;
    }
  | null;

type BuilderMode = 'compose' | 'map' | 'draw';
type MediaDisplay = 'hidden' | 'compact' | 'full';
type SceneDraft = { containers: SceneContainer[]; mapping: SceneMapping };
type SaveStatus = 'saved' | 'saving' | 'error';
type DrawTool = 'pen' | 'note';
/** What is shown behind the mapping: the scene as on the wall, only its background, or an empty canvas */
type Backdrop = 'full' | 'background' | 'none';

const OSC_DEFAULT: GhostArcadeCueLink = {
  enabled: false,
  host: '127.0.0.1',
  port: 8000,
  address: '/ghost/vj/a/layer/1/clip/1',
  value: 1,
};

const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const cloneContainers = (containers?: SceneContainer[]) => structuredClone(containers ?? []);
const EMPTY_MAPPING = (): SceneMapping => ({ surfaces: [], strokes: [], notes: [] });
const cloneMapping = (mapping?: SceneMapping) => structuredClone(mapping ?? EMPTY_MAPPING());
const makeId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && Boolean(target.closest('textarea, input:not([type=range]):not([type=checkbox])'));

/** Same formats the server lists in the media library. */
function mediaKindOf(fileName: string): 'image' | 'video' | null {
  if (/\.(mp4|webm|mov|m4v)$/i.test(fileName)) return 'video';
  if (/\.(png|jpe?g|webp|gif)$/i.test(fileName)) return 'image';
  return null;
}

/** Width / height of a file, or null when this browser cannot show it. */
function readAspect(src: string, kind: 'image' | 'video'): Promise<number | null> {
  return new Promise((resolve) => {
    if (kind === 'video') {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => resolve(video.videoHeight ? video.videoWidth / video.videoHeight : null);
      video.onerror = () => resolve(null);
      video.src = src;
    } else {
      const image = new Image();
      image.onload = () => resolve(image.naturalHeight ? image.naturalWidth / image.naturalHeight : null);
      image.onerror = () => resolve(null);
      image.src = src;
    }
  });
}

function buildItem(entry: PaletteEntry, x = 0.5, y = 0.5): SceneItem {
  const id = `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const base = {
    id,
    label: entry.label,
    x: clamp(x),
    y: clamp(y),
    rotationDeg: 0,
    opacity: 1,
    visible: true,
  };
  if (entry.kind === 'fire') return { ...base, kind: 'fire', width: 0.18, height: 0.28 };
  if (entry.kind === 'text') {
    return { ...base, kind: 'text', text: 'ข้อความบนฉาก', label: 'Text', width: 0.38, height: 0.13 };
  }
  return {
    ...base,
    kind: entry.kind,
    src: entry.src,
    width: 0.26,
    height: 0.26,
  };
}

function buildContainer(label: string, x = 0.5, y = 0.5): SceneContainer {
  return {
    id: `container-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label,
    target: 'wall',
    x: clamp(x),
    y: clamp(y),
    width: 0.72,
    height: 0.72,
    visible: true,
    locked: false,
    items: [],
  };
}

export const SceneBuilderPage: React.FC = () => {
  const { socket, state, connected } = useShowSocket('operator');
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>([]);
  const [cueIndex, setCueIndex] = useState(0);
  const [containers, setContainers] = useState<SceneContainer[]>([]);
  const containersRef = useRef<SceneContainer[]>([]);
  const [mapping, setMapping] = useState<SceneMapping>(EMPTY_MAPPING);
  const mappingRef = useRef<SceneMapping>(EMPTY_MAPPING());
  const [builderMode, setBuilderMode] = useState<BuilderMode>('compose');
  const [selectedSurfaceId, setSelectedSurfaceId] = useState<string | null>(null);
  const [mediaDisplay, setMediaDisplay] = useState<MediaDisplay>('compact');
  const [mapTool, setMapTool] = useState<MapTool>('corner');
  const [mapHandle, setMapHandle] = useState<SurfaceHandle>(null);
  const [maskDrawing, setMaskDrawing] = useState(false);
  const maskBeforeDrawingRef = useRef<SceneMappingSurface['mask']>(undefined);
  const [moveGroup, setMoveGroup] = useState(true);
  const [checkedSurfaceIds, setCheckedSurfaceIds] = useState<string[]>([]);
  const [align, setAlign] = useState(false);
  const [testPattern, setTestPattern] = useState(false);
  const [backdrop, setBackdrop] = useState<Backdrop>('full');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const openedLiveCueRef = useRef(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [notice, setNotice] = useState('');
  /** Proportions of the files used by props, to put corner handles on the picture itself */
  const [aspects, setAspects] = useState<Record<string, number>>({});
  const [drawTool, setDrawTool] = useState<DrawTool>('pen');
  const [drawColor, setDrawColor] = useState('#facc15');
  const [drawWidth, setDrawWidth] = useState(0.008);
  const [noteText, setNoteText] = useState('');
  const [selectedContainerId, setSelectedContainerId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState>(null);
  const strokeIdRef = useRef<string | null>(null);
  /** The Cue the current draft belongs to */
  const draftCueIdRef = useRef('');
  const draftRevisionRef = useRef(0);
  const savedRevisionRef = useRef(0);
  const pendingScenesRef = useRef(new globalThis.Map<string, SceneDraft>());
  const sceneSaveQueuedRef = useRef(false);
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const historyRef = useRef<{ past: SceneDraft[]; future: SceneDraft[]; current: SceneDraft; lastPush: number }>({
    past: [], future: [], current: { containers: [], mapping: EMPTY_MAPPING() }, lastPush: 0,
  });
  const previewTimerRef = useRef(0);
  const previewOptionsRef = useRef({ align, testPattern, selectedSurfaceId });
  previewOptionsRef.current = { align, testPattern, selectedSurfaceId };

  const activeCue = state?.script.cues[cueIndex];
  const selectedContainer = containers.find((container) => container.id === selectedContainerId) ?? null;
  const selectedItem = selectedContainer?.items.find((item) => item.id === selectedItemId) ?? null;
  const selectedSurface = mapping.surfaces.find((surface) => surface.id === selectedSurfaceId) ?? null;
  const sceneFolders = state?.script.sceneFolders ?? [];
  const checkedIds = checkedSurfaceIds.filter((id) => mapping.surfaces.some((surface) => surface.id === id));
  const usedFolderIds = new Set(
    [...containers, ...mapping.surfaces].flatMap((entry) => entry.group?.folderId ?? [])
  );
  const groupName = (folderId: string) =>
    sceneFolders.find((folder) => folder.id === folderId)?.name ?? 'Group ที่ลบแล้ว';

  useEffect(() => {
    if (!selectedItem?.src || (selectedItem.kind !== 'image' && selectedItem.kind !== 'video')) return;
    const { src, kind } = selectedItem;
    if (aspects[src]) return;
    void readAspect(src, kind).then((aspect) => {
      if (aspect) setAspects((known) => ({ ...known, [src]: aspect }));
    });
  }, [selectedItem?.src]);

  const palette = useMemo<PaletteEntry[]>(
    () => [
      { kind: 'fire', label: 'Campfire' },
      { kind: 'text', label: 'Text' },
      ...mediaAssets
        .filter((asset) => asset.kind === 'image' || asset.kind === 'video')
        .map((asset) => ({
          kind: asset.kind as 'image' | 'video',
          label: asset.filename,
          src: asset.url,
        })),
    ],
    [mediaAssets]
  );

  /** Shows the draft on the real projector: while it has unsaved changes, or all the time in Align mode. */
  const sendPreview = () => {
    const options = previewOptionsRef.current;
    const unsaved = draftRevisionRef.current !== savedRevisionRef.current;
    const preview: ScenePreview | null =
      draftCueIdRef.current && (options.align || unsaved)
        ? { cueId: draftCueIdRef.current, containers: containersRef.current, mapping: mappingRef.current, ...options }
        : null;
    socket.emit('scene:preview', preview);
  };

  const schedulePreview = () => {
    if (previewTimerRef.current) return;
    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = 0;
      sendPreview();
    }, 33);
  };

  const replaceDraft = (next: SceneContainer[]) => {
    containersRef.current = next;
    setContainers(next);
    draftRevisionRef.current += 1;
    schedulePreview();
  };

  const replaceMappingDraft = (next: SceneMapping) => {
    mappingRef.current = next;
    setMapping(next);
    draftRevisionRef.current += 1;
    schedulePreview();
  };

  /**
   * Changes the show file one edit at a time, always starting from the server's latest copy, so quick
   * edits here (or edits on the Operator page) do not undo each other.
   */
  const updateScript = (mutate: (script: ShowScript) => ShowScript): Promise<boolean> => {
    const job = saveQueueRef.current.then(async () => {
      setSaveStatus('saving');
      try {
        const latest = await fetch('/api/script');
        if (!latest.ok) throw new Error(`load failed (${latest.status})`);
        const saved = await fetch('/api/script', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(mutate((await latest.json()) as ShowScript)),
        });
        if (!saved.ok) throw new Error(`save failed (${saved.status})`);
        setSaveStatus('saved');
        return true;
      } catch {
        setSaveStatus('error');
        return false;
      }
    });
    saveQueueRef.current = job;
    return job;
  };

  /** Saves every scene waiting in pendingScenes. Changes made meanwhile are combined into the next save. */
  const savePendingScenes = () => {
    if (sceneSaveQueuedRef.current) return;
    sceneSaveQueuedRef.current = true;
    const pending = pendingScenesRef.current;
    let scenes = new globalThis.Map<string, SceneDraft>();
    void updateScript((script) => {
      sceneSaveQueuedRef.current = false;
      scenes = new globalThis.Map(pending);
      return {
        ...script,
        cues: script.cues.map((cue) => {
          const scene = scenes.get(cue.id);
          return scene ? { ...cue, sceneContainers: scene.containers, sceneMapping: scene.mapping } : cue;
        }),
      };
    }).then((ok) => {
      sceneSaveQueuedRef.current = false;
      // After a failure everything stays in pending, so the next edit or the retry button saves it.
      if (!ok) return;
      scenes.forEach((scene, id) => {
        if (pending.get(id) === scene) pending.delete(id);
      });
      const saved = scenes.get(draftCueIdRef.current);
      if (saved?.containers === containersRef.current && saved.mapping === mappingRef.current) {
        savedRevisionRef.current = draftRevisionRef.current;
      } else if (pending.size > 0) {
        savePendingScenes();
      }
      schedulePreview();
    });
  };

  const persistDraft = () => {
    if (!draftCueIdRef.current) return;
    pendingScenesRef.current.set(draftCueIdRef.current, { containers: containersRef.current, mapping: mappingRef.current });
    savePendingScenes();
  };

  /** Ends one edit: adds an undo step and saves. */
  const commitDraft = () => {
    const history = historyRef.current;
    const now = Date.now();
    // One slider sweep fires many changes; keep them as a single undo step.
    if (now - history.lastPush > 500) history.past = [...history.past.slice(-49), history.current];
    history.lastPush = now;
    history.future = [];
    history.current = { containers: containersRef.current, mapping: mappingRef.current };
    persistDraft();
  };

  const stepHistory = (direction: 'undo' | 'redo') => {
    const history = historyRef.current;
    const target = direction === 'undo' ? history.past.pop() : history.future.pop();
    if (!target) return;
    (direction === 'undo' ? history.future : history.past).push(history.current);
    history.current = target;
    history.lastPush = 0;
    setMapHandle(null);
    setMaskDrawing(false);
    replaceDraft(target.containers);
    replaceMappingDraft(target.mapping);
    persistDraft();
  };
  const stepHistoryRef = useRef(stepHistory);
  stepHistoryRef.current = stepHistory;

  const commitContainers = (next: SceneContainer[]) => {
    replaceDraft(next);
    commitDraft();
  };

  const commitMapping = (next: SceneMapping) => {
    replaceMappingDraft(next);
    commitDraft();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || isTyping(event.target)) return;
      const redo = event.code === 'KeyY' || (event.code === 'KeyZ' && event.shiftKey);
      if (!redo && event.code !== 'KeyZ') return;
      event.preventDefault();
      stepHistoryRef.current(redo ? 'redo' : 'undo');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Also resend after a reconnect: the server forgets the preview when this page disconnects.
  useEffect(() => {
    if (connected) schedulePreview();
  }, [align, testPattern, selectedSurfaceId, connected]);

  useEffect(() => () => {
    window.clearTimeout(previewTimerRef.current);
    previewTimerRef.current = 0;
    socket.emit('scene:preview', null);
  }, [socket]);

  useEffect(() => {
    const loadMedia = async () => {
      try {
        const res = await fetch('/api/media');
        if (res.ok) setMediaAssets((await res.json()) as MediaAsset[]);
      } catch {
        // The Builder remains usable with its built-in tools while offline.
      }
    };
    void loadMedia();
  }, []);

  // Open on the scene that is on stage right now
  useEffect(() => {
    if (!state || openedLiveCueRef.current) return;
    openedLiveCueRef.current = true;
    setCueIndex(state.currentCueIndex);
  }, [state]);

  useEffect(() => {
    const url = state?.network.activeVoteUrl;
    if (url) void QRCode.toDataURL(url, { width: 280, margin: 1 }).then(setQrDataUrl);
  }, [state?.network.activeVoteUrl]);

  useEffect(() => {
    if (!state) return;
    setCueIndex((index) => Math.max(0, Math.min(index, state.script.cues.length - 1)));
  }, [state?.script.cues.length]);

  useEffect(() => {
    if (!activeCue) return;
    const unsaved = pendingScenesRef.current.get(activeCue.id);
    const next = cloneContainers(unsaved?.containers ?? activeCue.sceneContainers);
    const nextMapping = cloneMapping(unsaved?.mapping ?? activeCue.sceneMapping);
    draftCueIdRef.current = activeCue.id;
    replaceDraft(next);
    replaceMappingDraft(nextMapping);
    if (!unsaved) savedRevisionRef.current = draftRevisionRef.current;
    historyRef.current = { past: [], future: [], current: { containers: next, mapping: nextMapping }, lastPush: 0 };
    setSelectedContainerId(next[0]?.id ?? null);
    setSelectedItemId(null);
    setSelectedSurfaceId(nextMapping.surfaces[0]?.id ?? null);
    setCheckedSurfaceIds([]);
    setMapTool('corner');
    setMapHandle(null);
    setMaskDrawing(false);
  }, [activeCue?.id]);

  const updateContainer = (containerId: string, patch: Partial<SceneContainer>, persist = true) => {
    const next = containersRef.current.map((container) =>
      container.id === containerId ? { ...container, ...patch } : container
    );
    if (persist) commitContainers(next);
    else replaceDraft(next);
  };

  const updateItem = (containerId: string, itemId: string, patch: Partial<SceneItem>, persist = true) => {
    const next = containersRef.current.map((container) =>
      container.id === containerId
        ? { ...container, items: container.items.map((item) => (item.id === itemId ? { ...item, ...patch } : item)) }
        : container
    );
    if (persist) commitContainers(next);
    else replaceDraft(next);
  };

  const addContainer = () => {
    const nextContainer = buildContainer(`Container ${containersRef.current.length + 1}`);
    const next = [...containersRef.current, nextContainer];
    setSelectedContainerId(nextContainer.id);
    setSelectedItemId(null);
    commitContainers(next);
  };

  const addPaletteEntry = (entry: PaletteEntry, point?: { x: number; y: number }) => {
    let target = containersRef.current.find((container) => container.id === selectedContainerId);
    let next = cloneContainers(containersRef.current);
    if (!target) {
      const created = buildContainer('Foreground', point?.x ?? 0.5, point?.y ?? 0.5);
      next.push(created);
      target = created;
      setSelectedContainerId(created.id);
    }
    const index = next.findIndex((container) => container.id === target!.id);
    const container = next[index];
    const itemX = point ? clamp((point.x - container.x + container.width / 2) / container.width) : 0.5;
    const itemY = point ? clamp((point.y - container.y + container.height / 2) / container.height) : 0.5;
    const item = buildItem(entry, itemX, itemY);
    next[index] = { ...container, items: [...container.items, item] };
    setSelectedItemId(item.id);
    replaceDraft(next);
    commitDraft();
  };

  /** Pointer position on the wall; may be outside 0..1 when the pointer leaves the canvas. */
  const toWallPoint = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height };
  };

  const getCanvasPoint = (clientX: number, clientY: number) => {
    const point = toWallPoint(clientX, clientY);
    return point && { x: clamp(point.x), y: clamp(point.y) };
  };

  /** Pointer position inside the composition a container belongs to, undoing its surface's warp. */
  const getContainerPoint = (containerId: string, clientX: number, clientY: number) => {
    const point = toWallPoint(clientX, clientY);
    const surface = surfaceOf(containerId);
    if (!point || !surface) return point && { x: clamp(point.x), y: clamp(point.y) };
    return projectPoint(computeHomography(surface.corners, IDENTITY_CORNERS), point);
  };

  const beginContainerDrag = (event: React.PointerEvent, container: SceneContainer) => {
    if (container.locked) return;
    const point = getContainerPoint(container.id, event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedContainerId(container.id);
    setSelectedItemId(null);
    dragRef.current = {
      type: 'container',
      containerId: container.id,
      startX: point.x,
      startY: point.y,
      originX: container.x,
      originY: container.y,
    };
  };

  const beginItemDrag = (event: React.PointerEvent, container: SceneContainer, item: SceneItem) => {
    if (container.locked) return;
    const point = getContainerPoint(container.id, event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedContainerId(container.id);
    setSelectedItemId(item.id);
    dragRef.current = {
      type: 'item',
      containerId: container.id,
      itemId: item.id,
      startX: point.x,
      startY: point.y,
      originX: item.x,
      originY: item.y,
      containerWidth: container.width,
      containerHeight: container.height,
    };
  };

  const moveDragged = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.type === 'warp') {
      const point = toWallPoint(event.clientX, event.clientY);
      if (!point) return;
      drag.origin ??= makeWarpable(drag.containerId, drag.itemId);
      const next =
        drag.origin &&
        moveSurfaceHandle(drag.origin, { kind: 'corner', index: drag.index }, { x: point.x - drag.startX, y: point.y - drag.startY });
      if (next) updateSurface(next.id, { corners: next.corners }, false);
      return;
    }
    const point = getContainerPoint(drag.containerId, event.clientX, event.clientY);
    if (!point) return;
    if (drag.type === 'container') {
      updateContainer(
        drag.containerId,
        { x: clamp(drag.originX + point.x - drag.startX), y: clamp(drag.originY + point.y - drag.startY) },
        false
      );
    } else {
      updateItem(
        drag.containerId,
        drag.itemId,
        {
          x: clamp(drag.originX + (point.x - drag.startX) / drag.containerWidth),
          y: clamp(drag.originY + (point.y - drag.startY) / drag.containerHeight),
        },
        false
      );
    }
  };

  const endDragged = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (drag.type === 'warp' && !drag.origin) return;
    commitDraft();
  };

  const handleCanvasPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const point = getCanvasPoint(event.clientX, event.clientY);
    if (!point) return;
    if (builderMode === 'draw') {
      event.currentTarget.setPointerCapture(event.pointerId);
      startDrawing(point);
      return;
    }
    if (builderMode === 'compose') {
      setSelectedItemId(null);
    }
  };

  const handleCanvasPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    // A corner drag that started in Compose continues after the switch to Map.
    if (dragRef.current?.type === 'warp') {
      moveDragged(event);
      return;
    }
    const point = getCanvasPoint(event.clientX, event.clientY);
    if (!point) return;
    if (builderMode === 'draw') {
      drawTo(point);
      return;
    }
    if (builderMode === 'compose') moveDragged(event);
  };

  const handleCanvasPointerUp = () => {
    if (dragRef.current?.type === 'warp') {
      endDragged();
      return;
    }
    if (builderMode === 'draw') {
      endDrawing();
      return;
    }
    if (builderMode === 'compose') endDragged();
  };

  const uploadFile = async (file: File): Promise<PaletteEntry | null> => {
    const kind = mediaKindOf(file.name);
    if (!kind) {
      setNotice(`${file.name}: รองรับ PNG, JPG, WEBP, GIF, MP4, WEBM, MOV`);
      return null;
    }
    const body = new FormData();
    body.append('file', file);
    try {
      const res = await fetch('/api/media/upload', { method: 'POST', body });
      if (!res.ok) throw new Error(String(res.status));
      const uploaded = (await res.json()) as { filename: string; url: string };
      setMediaAssets((items) => [
        { filename: uploaded.filename, url: uploaded.url, kind, size: file.size, uploadedAt: Date.now() },
        ...items,
      ]);
      return { kind, label: file.name.replace(/\.[^.]+$/, ''), src: uploaded.url };
    } catch {
      setNotice(`${file.name}: อัปโหลดไม่สำเร็จ (ไฟล์ต้องไม่เกิน 250 MB)`);
      return null;
    }
  };

  /** Adds an image/video as its own surface, ready to be warped. */
  const addMediaSurface = async (entry: PaletteEntry, point?: { x: number; y: number }) => {
    if (!entry.src || (entry.kind !== 'image' && entry.kind !== 'video')) return;
    const { src, kind } = entry;
    const frame = mappingRef.current.surfaces.find((surface) => surface.id === previewOptionsRef.current.selectedSurfaceId);
    if (frame && !frame.locked && isEmptyFrame(frame) && (!point || isPointInPolygon(point, frame.corners))) {
      updateSurface(frame.id, { src, mediaKind: kind, label: entry.label });
      return;
    }
    const cueId = draftCueIdRef.current;
    const aspect = await readAspect(src, kind);
    if (aspect === null) setNotice(`${entry.label}: เบราว์เซอร์นี้เปิดไฟล์ไม่ได้ ลองแปลงเป็น MP4 (H.264) หรือ PNG`);
    if (draftCueIdRef.current !== cueId) return; // another scene was opened meanwhile
    // Step new surfaces aside so several imported files do not cover each other completely.
    const shift = point ? 0 : (mappingRef.current.surfaces.length % 6) * 0.03;
    const surface: SceneMappingSurface = {
      id: makeId('surface'),
      label: entry.label,
      src,
      mediaKind: kind,
      containerIds: [],
      corners: cornersForAspect(aspect ?? 16 / 9, point ?? { x: 0.5 + shift, y: 0.5 + shift }),
      visible: true,
      locked: false,
    };
    selectSurface(surface.id);
    setMapTool('corner');
    commitMapping({ ...mappingRef.current, surfaces: [...mappingRef.current.surfaces, surface] });
  };

  const importFiles = async (files: File[], point?: { x: number; y: number }) => {
    setNotice('');
    const asSurface = builderMode === 'map';
    const cueId = draftCueIdRef.current;
    for (const file of files) {
      const entry = await uploadFile(file);
      if (!entry) continue;
      if (draftCueIdRef.current !== cueId) {
        setNotice('เปลี่ยน Scene ระหว่างอัปโหลด — ไฟล์อยู่ใน Media library แล้ว');
      } else if (asSurface) await addMediaSurface(entry, point);
      else addPaletteEntry(entry, point);
    }
  };

  const replaceSurfaceFile = async (surfaceId: string, file: File) => {
    setNotice('');
    const entry = await uploadFile(file);
    if (entry) updateSurface(surfaceId, { src: entry.src, mediaKind: entry.kind as 'image' | 'video' });
  };

  /** Media library click / drop: a surface in Map mode, otherwise a prop in a container. */
  const addMedia = (entry: PaletteEntry, point?: { x: number; y: number }) => {
    if (builderMode === 'map' && entry.src) void addMediaSurface(entry, point);
    else addPaletteEntry(entry, point);
  };

  const selectSurface = (surfaceId: string | null) => {
    if (surfaceId === selectedSurfaceId) return;
    if (maskDrawing) endMaskDrawing();
    setSelectedSurfaceId(surfaceId);
    setMapHandle(null);
    const surface = mappingRef.current.surfaces.find((candidate) => candidate.id === surfaceId);
    if (mapTool === 'mesh' && !surface?.mesh) setMapTool('corner');
  };

  const chooseMapTool = (tool: MapTool) => {
    if (maskDrawing) endMaskDrawing();
    setMapHandle(null);
    setMapTool(tool);
    if (tool === 'mesh' && selectedSurface?.containerIds.length === 0 && !selectedSurface.mesh && !selectedSurface.locked) {
      updateSurface(selectedSurface.id, { mesh: createMesh(4, 4) });
    }
  };

  const startMaskDrawing = () => {
    if (!selectedSurface) return;
    const previous = selectedSurface.mask;
    maskBeforeDrawingRef.current = previous;
    updateSurface(selectedSurface.id, { mask: { feather: previous?.feather ?? 0, invert: previous?.invert ?? false, points: [] } }, false);
    setMapHandle(null);
    setMaskDrawing(true);
  };

  const endMaskDrawing = () => {
    setMaskDrawing(false);
    const surface = mappingRef.current.surfaces.find((candidate) => candidate.id === selectedSurfaceId);
    if (!surface) return;
    if ((surface.mask?.points.length ?? 0) >= 3) commitDraft();
    else {
      updateSurface(surface.id, { mask: maskBeforeDrawingRef.current }, false);
      persistDraft();
    }
  };

  const addFrame = () => {
    const shift = (mappingRef.current.surfaces.length % 6) * 0.03;
    const frame: SceneMappingSurface = {
      id: makeId('surface'),
      label: `กรอบ ${mappingRef.current.surfaces.length + 1}`,
      containerIds: [],
      corners: cornersForAspect(16 / 9, { x: 0.5 + shift, y: 0.5 + shift }),
      visible: true,
      locked: false,
    };
    setBuilderMode('map');
    selectSurface(frame.id);
    commitMapping({ ...mappingRef.current, surfaces: [...mappingRef.current.surfaces, frame] });
  };

  const surfaceOf = (containerId: string) =>
    mappingRef.current.surfaces.find((surface) => surface.containerIds.includes(containerId));

  /**
   * Turns a container (or one picture in it) into a surface at exactly the same place, so its corners
   * can be pulled one by one. Changes the draft only; the caller commits.
   */
  const makeWarpable = (containerId: string, itemId?: string): SceneMappingSurface | null => {
    const container = containersRef.current.find((candidate) => candidate.id === containerId);
    const item = container?.items.find((candidate) => candidate.id === itemId);
    if (!container || container.locked) return null;
    const outer = surfaceOf(containerId);
    let surface: SceneMappingSurface;
    let nextContainers: SceneContainer[];
    let surfaces = mappingRef.current.surfaces;
    const base = { id: makeId('surface'), visible: true, locked: false, group: container.group };

    if (item?.src && (item.kind === 'image' || item.kind === 'video')) {
      surface = {
        ...base,
        label: item.label,
        src: item.src,
        mediaKind: item.kind,
        opacity: item.opacity,
        containerIds: [],
        corners: itemCorners(container, item, aspects[item.src], outer?.corners),
      };
      const items = container.items.filter((candidate) => candidate.id !== item.id);
      nextContainers = containersRef.current.flatMap((candidate) =>
        candidate.id !== containerId ? candidate : items.length ? { ...candidate, items } : []
      );
      if (outer && items.length === 0) {
        surfaces = surfaces.flatMap((candidate) => {
          if (candidate.id !== outer.id) return candidate;
          const containerIds = candidate.containerIds.filter((id) => id !== containerId);
          return containerIds.length ? { ...candidate, containerIds } : [];
        });
      }
    } else {
      if (outer) return outer.locked ? null : outer;
      const isEmpty = container.items.length === 0;
      const lifted = containerToSurface(container, base.id);
      surface = isEmpty ? { ...lifted.surface, containerIds: [] } : lifted.surface;
      nextContainers = isEmpty
        ? containersRef.current.filter((candidate) => candidate.id !== containerId)
        : containersRef.current.map((candidate) =>
            candidate.id === containerId ? lifted.container : candidate
          );
    }
    replaceDraft(nextContainers);
    replaceMappingDraft({ ...mappingRef.current, surfaces: [...surfaces, surface] });
    setSelectedItemId(null);
    if (!nextContainers.some((candidate) => candidate.id === selectedContainerId)) setSelectedContainerId(nextContainers[0]?.id ?? null);
    setBuilderMode('map');
    setSelectedSurfaceId(surface.id);
    setMapTool('corner');
    return surface;
  };

  const warpNow = (containerId: string, itemId?: string) => {
    const existed = mappingRef.current.surfaces.length;
    const surface = makeWarpable(containerId, itemId);
    if (!surface) return;
    setBuilderMode('map');
    selectSurface(surface.id);
    if (mappingRef.current.surfaces.length !== existed || itemId) commitDraft();
  };

  const beginWarpDrag = (event: React.PointerEvent, index: number, containerId: string, itemId?: string) => {
    const point = toWallPoint(event.clientX, event.clientY);
    if (!point || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    // The canvas keeps the pointer: this handle disappears when the first move turns it into a surface.
    canvasRef.current?.setPointerCapture(event.pointerId);
    dragRef.current = { type: 'warp', containerId, itemId, index, startX: point.x, startY: point.y, origin: null };
  };

  const addMappingSurface = () => {
    const free = containersRef.current.filter((container) => !surfaceOf(container.id));
    const container = free.find((candidate) => candidate.id === selectedContainerId) ?? free[0];
    if (!container) {
      setNotice('ทุก Container อยู่ใน Surface แล้ว — กด “สร้างกรอบเปล่า” หรือเพิ่ม Container ใหม่');
      return;
    }
    warpNow(container.id);
  };

  const resetCorners = async (surface: SceneMappingSurface) => {
    const aspect = surface.src && surface.mediaKind ? await readAspect(surface.src, surface.mediaKind) : null;
    const center = {
      x: surface.corners.reduce((sum, corner) => sum + corner.x, 0) / 4,
      y: surface.corners.reduce((sum, corner) => sum + corner.y, 0) / 4,
    };
    updateSurface(surface.id, { corners: cornersForAspect(aspect ?? 16 / 9, center) });
  };

  const reorderSurface = (surfaceId: string, direction: 1 | -1) => {
    const surfaces = [...mappingRef.current.surfaces];
    const from = surfaces.findIndex((surface) => surface.id === surfaceId);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= surfaces.length) return;
    [surfaces[from], surfaces[to]] = [surfaces[to], surfaces[from]];
    commitMapping({ ...mappingRef.current, surfaces });
  };

  const duplicateSurface = (surface: SceneMappingSurface) => {
    const copy = structuredClone(translateSurface(surface, { x: 0.03, y: 0.03 }));
    copy.id = makeId('surface');
    copy.label = `${surface.label} (สำเนา)`;
    copy.locked = false;
    delete copy.group;
    // A container can only be on one surface, so the copy gets its own.
    const containerCopies = containersRef.current
      .filter((container) => surface.containerIds.includes(container.id))
      .map((container) => {
        const { group: _group, ...rest } = structuredClone(container);
        return { ...rest, id: makeId('container'), items: rest.items.map((item) => ({ ...item, id: makeId('item') })) };
      });
    copy.containerIds = containerCopies.map((container) => container.id);
    if (containerCopies.length) replaceDraft([...containersRef.current, ...containerCopies]);
    selectSurface(copy.id);
    commitMapping({ ...mappingRef.current, surfaces: [...mappingRef.current.surfaces, copy] });
  };

  /** Containers of a group that are not on a surface: these cannot be turned with it yet. */
  const looseContainers = (instanceId: string | undefined) =>
    instanceId
      ? containers.filter(
          (container) =>
            container.group?.instanceId === instanceId &&
            !container.locked &&
            container.items.length > 0 &&
            !mapping.surfaces.some((surface) => surface.containerIds.includes(container.id))
        )
      : [];

  /** Puts every loose container of a group on a surface and opens the group tool on the whole group. */
  const turnGroup = (instanceId: string) => {
    const lifted = looseContainers(instanceId).map((container) => containerToSurface(container, makeId('surface')));
    const target = lifted[0]?.surface ?? mappingRef.current.surfaces.find((surface) => surface.group?.instanceId === instanceId);
    if (!target) return;
    if (lifted.length > 0) {
      const moved = new globalThis.Map(lifted.map(({ container }) => [container.id, container]));
      replaceDraft(containersRef.current.map((container) => moved.get(container.id) ?? container));
      // First = lowest: containers were drawn below the surfaces before
      commitMapping({ ...mappingRef.current, surfaces: [...lifted.map(({ surface }) => surface), ...mappingRef.current.surfaces] });
    }
    setBuilderMode('map');
    setCheckedSurfaceIds([]);
    setMoveGroup(true);
    selectSurface(target.id);
    chooseMapTool('group');
  };

  // The group tool works on the ticked surfaces, else on the group of the selected one, else on it alone.
  const poseInstanceId = checkedIds.length < 2 && moveGroup ? selectedSurface?.group?.instanceId : undefined;
  const poseIds =
    checkedIds.length >= 2
      ? checkedIds
      : poseInstanceId
      ? mapping.surfaces.filter((surface) => surface.group?.instanceId === poseInstanceId).map((surface) => surface.id)
      : selectedSurface
      ? [selectedSurface.id]
      : [];
  const poseLooseCount = looseContainers(poseInstanceId).length;
  const poseLockedCount = mapping.surfaces.filter((surface) => surface.locked && poseIds.includes(surface.id)).length;
  const groupPose = useGroupPose({
    memberIds: poseIds,
    getSurfaces: () => mappingRef.current.surfaces,
    onDraft: (surfaces) => replaceMappingDraft({ ...mappingRef.current, surfaces }),
    onCommit: commitDraft,
  });

  const updateSurface = (surfaceId: string, patch: Partial<SceneMappingSurface>, persist = true) => {
    const next = {
      ...mappingRef.current,
      surfaces: mappingRef.current.surfaces.map((surface) =>
        surface.id === surfaceId ? { ...surface, ...patch } : surface
      ),
    };
    if (persist) commitMapping(next);
    else replaceMappingDraft(next);
  };

  const removeSurface = (surfaceId: string) => {
    const next = {
      ...mappingRef.current,
      surfaces: mappingRef.current.surfaces.filter((surface) => surface.id !== surfaceId),
    };
    setSelectedSurfaceId(next.surfaces[0]?.id ?? null);
    commitMapping(next);
  };

  const setSurfaceContainer = (surfaceId: string, containerId: string, included: boolean) => {
    const next = {
      ...mappingRef.current,
      surfaces: mappingRef.current.surfaces.map((surface) => {
        if (surface.id === surfaceId) {
          const containerIds = included
            ? [...new Set([...surface.containerIds, containerId])]
            : surface.containerIds.filter((id) => id !== containerId);
          return { ...surface, containerIds };
        }
        // A container belongs to one surface at a time; moving it keeps the projection unambiguous.
        return included ? { ...surface, containerIds: surface.containerIds.filter((id) => id !== containerId) } : surface;
      }),
    };
    commitMapping(next);
  };

  /** Stores the ticked surfaces, or the whole scene, as a named group. */
  const saveGroup = (name: string) => {
    const scene: SceneDraft = { containers: containersRef.current, mapping: mappingRef.current };
    const content = checkedIds.length > 0 ? extractGroup(scene, checkedIds) : untag(scene);
    const folder: SceneFolder = { id: makeId('folder'), name, ...content, updatedAt: Date.now() };
    // Tag what was stored, so it moves together and can be saved back into the group later.
    const group = { instanceId: makeId('group'), folderId: folder.id };
    const containerIds = new Set(content.containers.map((container) => container.id));
    const surfaceIds = new Set(content.mapping.surfaces.map((surface) => surface.id));
    replaceDraft(containersRef.current.map((container) => (containerIds.has(container.id) ? { ...container, group } : container)));
    commitMapping({
      ...mappingRef.current,
      surfaces: mappingRef.current.surfaces.map((surface) => (surfaceIds.has(surface.id) ? { ...surface, group } : surface)),
    });
    setCheckedSurfaceIds([]);
    void updateScript((script) => ({ ...script, sceneFolders: [...(script.sceneFolders ?? []), folder] }));
  };

  const insertGroup = (folder: SceneFolder, replaceScene = false) => {
    const hasContent = containersRef.current.length > 0 || mappingRef.current.surfaces.length > 0;
    if (replaceScene && hasContent && !window.confirm(`แทนที่ทุกอย่างในฉากนี้ด้วย “${folder.name}”?`)) return;
    const copy = instantiateGroup(folder, makeId);
    const base = replaceScene
      ? { containers: [], mapping: EMPTY_MAPPING() }
      : { containers: containersRef.current, mapping: mappingRef.current };
    const firstSurface = copy.mapping.surfaces[0];
    if (firstSurface) {
      setBuilderMode('map');
      selectSurface(firstSurface.id);
      setCheckedSurfaceIds([]);
      setMapTool(copy.mapping.surfaces.length > 1 ? 'group' : 'corner');
    }
    setSelectedContainerId(copy.containers[0]?.id ?? base.containers[0]?.id ?? null);
    setSelectedItemId(null);
    replaceDraft([...base.containers, ...copy.containers]);
    commitMapping({
      surfaces: [...base.mapping.surfaces, ...copy.mapping.surfaces],
      strokes: [...base.mapping.strokes, ...copy.mapping.strokes],
      notes: [...base.mapping.notes, ...copy.mapping.notes],
    });
  };

  /** Writes this scene's version of a group back to its slot. Copies in other scenes stay as they are. */
  const updateGroup = (folder: SceneFolder) => {
    const tags = [...containersRef.current, ...mappingRef.current.surfaces].flatMap((entry) =>
      entry.group?.folderId === folder.id ? entry.group : []
    );
    const tag = tags.find((candidate) => candidate.instanceId === selectedSurface?.group?.instanceId) ?? tags.at(-1);
    if (!tag || !window.confirm(`บันทึกทับ Group “${folder.name}” ด้วยของที่ปรับใน Scene นี้?`)) return;
    const content = extractInstance({ containers: containersRef.current, mapping: mappingRef.current }, tag.instanceId);
    updateFolder(folder.id, (stored) => ({
      ...stored,
      containers: content.containers,
      mapping: { ...stored.mapping, surfaces: content.mapping.surfaces },
      updatedAt: Date.now(),
    }));
  };

  const updateFolder = (folderId: string, change: (folder: SceneFolder) => SceneFolder) =>
    void updateScript((script) => ({
      ...script,
      sceneFolders: (script.sceneFolders ?? []).map((folder) => (folder.id === folderId ? change(folder) : folder)),
    }));

  const deleteGroup = (folder: SceneFolder) => {
    if (!window.confirm(`ลบ Group “${folder.name}”? ภาพที่ใส่ใน Scene ไปแล้วจะยังอยู่`)) return;
    void updateScript((script) => ({
      ...script,
      sceneFolders: (script.sceneFolders ?? []).filter((candidate) => candidate.id !== folder.id),
    }));
  };

  const startDrawing = (point: { x: number; y: number }) => {
    if (drawTool === 'note') {
      const text = noteText.trim();
      if (!text) return;
      const note = { id: `note-${Date.now()}`, text, x: point.x, y: point.y, color: drawColor, size: 0.042 };
      commitMapping({ ...mappingRef.current, notes: [...mappingRef.current.notes, note] });
      return;
    }
    const stroke: SceneInkStroke = {
      id: `stroke-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      points: [point], color: drawColor, width: drawWidth,
    };
    strokeIdRef.current = stroke.id;
    replaceMappingDraft({ ...mappingRef.current, strokes: [...mappingRef.current.strokes, stroke] });
  };

  const drawTo = (point: { x: number; y: number }) => {
    const strokeId = strokeIdRef.current;
    if (!strokeId) return;
    replaceMappingDraft({
      ...mappingRef.current,
      strokes: mappingRef.current.strokes.map((stroke) =>
        stroke.id === strokeId ? { ...stroke, points: [...stroke.points, point] } : stroke
      ),
    });
  };

  const endDrawing = () => {
    if (!strokeIdRef.current) return;
    strokeIdRef.current = null;
    commitDraft();
  };

  const clearDrawing = () => commitMapping({ ...mappingRef.current, strokes: [], notes: [] });

  const updateGhostLink = (patch: Partial<GhostArcadeCueLink>) => {
    if (!activeCue) return;
    const cueId = activeCue.id;
    void updateScript((script) => ({
      ...script,
      cues: script.cues.map((cue) =>
        cue.id === cueId
          ? { ...cue, ghostArcadeLink: { ...OSC_DEFAULT, ...cue.ghostArcadeLink, ...patch, port: 8000 } }
          : cue
      ),
    }));
  };

  if (!state || !activeCue) {
    return <div className="obs-theme h-screen grid place-items-center text-[#98a0b3] font-display">Connecting Scene Builder…</div>;
  }

  const sceneLayers = <SceneLayersOverlay containers={containers} mapping={mapping} testPattern={testPattern} showEmptyFrames />;
  const ghostLink = { ...OSC_DEFAULT, ...activeCue.ghostArcadeLink, port: 8000 };

  return (
    <div className="obs-theme min-h-screen xl:h-screen text-[#e6e9f0] flex flex-col">
      <header className="h-12 shrink-0 px-4 bg-[#21242d] border-b border-[#111318] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <a href="/operator" className="obs-btn rounded px-2 py-1 text-[11px] flex items-center gap-1.5" title="กลับหน้า Operator">
            <ChevronLeft className="w-3.5 h-3.5" /> Operator
          </a>
          <div className="min-w-0">
            <div className="font-display font-bold tracking-wide text-sm flex items-center gap-2"><WandSparkles className="w-4 h-4 text-amber-300" /> SCENE BUILDER</div>
            <div className="text-[10px] text-[#98a0b3] truncate">Container + props สำหรับ Wall Projector • บันทึกลง Cue โดยตรง</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {saveStatus === 'error' ? (
            <button onClick={savePendingScenes} className="text-[10px] rounded px-2 py-1 border bg-red-950/60 border-red-700/60 text-red-200">บันทึกไม่สำเร็จ • ลองใหม่</button>
          ) : (
            <span className="text-[10px] text-[#98a0b3]">{saveStatus === 'saving' ? 'กำลังบันทึก…' : 'บันทึกแล้ว'}</span>
          )}
        <span className={`text-[10px] font-mono rounded px-2 py-1 border ${connected ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300' : 'border-red-700/60 bg-red-950/60 text-red-300'}`}>
          {connected ? 'STAGE SERVER ONLINE' : 'OFFLINE'}
        </span>
        </div>
      </header>

      <main className="flex-1 min-h-0 grid grid-cols-1 xl:grid-rows-[minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)_285px] gap-px bg-[#12141a]">
        <aside className="bg-[#20232d] p-3 space-y-4 overflow-y-auto">
          <section>
            <div className="text-[10px] uppercase font-mono tracking-[.18em] text-[#98a0b3] mb-2">Cue / Scene</div>
            <CueList cues={state.script.cues} selectedIndex={cueIndex} liveIndex={state.currentCueIndex} onSelect={setCueIndex} />
          </section>

          <SceneGroupShelf
            folders={sceneFolders}
            checkedCount={checkedIds.length}
            canSave={containers.length + mapping.surfaces.length + mapping.strokes.length + mapping.notes.length > 0}
            usedFolderIds={usedFolderIds}
            onSave={saveGroup}
            onInsert={(folder) => insertGroup(folder)}
            onReplaceScene={(folder) => insertGroup(folder, true)}
            onUpdate={updateGroup}
            onRename={(folder, name) => updateFolder(folder.id, (stored) => ({ ...stored, name }))}
            onDelete={deleteGroup}
          />

          <section className="space-y-2 border-t border-[#363b49] pt-3">
            <div className="flex items-center justify-between"><div className="text-[10px] uppercase font-mono tracking-[.18em] text-[#98a0b3]">Containers</div><button onClick={builderMode === 'map' ? addFrame : addContainer} className="obs-btn-primary rounded px-2 py-1 text-[10px] font-bold flex items-center gap-1"><Plus className="w-3 h-3" /> New</button></div>
            {containers.length === 0 && <div className="text-[11px] leading-relaxed text-[#98a0b3] border border-dashed border-[#3d4353] rounded p-2.5">เริ่มจากกด New หรือ ลาก prop ลงผืนฉาก ระบบจะสร้าง Foreground container ให้เอง</div>}
            {containers.map((container) => (
              <button key={container.id} onClick={() => { setSelectedContainerId(container.id); setSelectedItemId(null); }} className={`w-full text-left rounded border px-2.5 py-2 transition-colors ${selectedContainerId === container.id ? 'bg-[#283f76] border-[#4e7cf5]' : 'bg-[#191c23] border-[#363b49] hover:bg-[#292d38]'}`}>
                <span className="flex items-center gap-2 text-[11px] font-semibold"><Box className="w-3.5 h-3.5 text-sky-300" />{container.label}</span>
                <span className="block text-[9.5px] text-[#98a0b3] mt-1">{container.items.length} props • {container.locked ? 'locked' : 'movable'}</span>
              </button>
            ))}
          </section>

          <section className="space-y-2">
            <div className="text-[10px] uppercase font-mono tracking-[.18em] text-[#98a0b3]">Props — drag to scene</div>
            {palette.slice(0, 2).map((entry) => <PaletteButton key={entry.kind} entry={entry} onAdd={() => addPaletteEntry(entry)} />)}
            <label className="obs-btn rounded w-full cursor-pointer px-2.5 py-2 text-[10.5px] flex items-center gap-2"><Upload className="w-3.5 h-3.5 text-emerald-300" /> Upload image/video<input type="file" accept="image/*,video/*" className="hidden" multiple onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ''; void importFiles(files); }} /></label>
          </section>

          <section className="space-y-2 border-t border-[#363b49] pt-3">
            <div className="flex items-center justify-between gap-1">
              <div className="text-[10px] uppercase font-mono tracking-[.18em] text-[#98a0b3]">Media library</div>
              <div className="flex bg-[#15171d] rounded p-0.5">
                {([
                  ['hidden', 'พับ'],
                  ['compact', 'ย่อ'],
                  ['full', 'เต็ม'],
                ] as Array<[MediaDisplay, string]>).map(([id, label]) => (
                  <button key={id} onClick={() => setMediaDisplay(id)} className={`px-1.5 py-0.5 rounded text-[9px] ${mediaDisplay === id ? 'bg-[#2f5cd4] text-white' : 'text-[#98a0b3]'}`}>{label}</button>
                ))}
              </div>
            </div>
            {mediaDisplay === 'hidden' ? (
              <button onClick={() => setMediaDisplay('compact')} className="w-full border border-dashed border-[#3d4353] rounded p-2 text-[10px] text-[#98a0b3]">คลังสื่อถูกพับอยู่ • กดเพื่อเปิด</button>
            ) : mediaDisplay === 'compact' ? (
              <div className="grid grid-cols-3 gap-1.5">
                {palette.slice(2).map((entry) => <MediaTile key={`${entry.kind}-${entry.src}`} entry={entry} compact onAdd={() => addMedia(entry)} />)}
              </div>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {palette.slice(2).map((entry) => <MediaTile key={`${entry.kind}-${entry.src}`} entry={entry} onAdd={() => addMedia(entry)} />)}
              </div>
            )}
          </section>
        </aside>

        <section className="min-h-[520px] xl:min-h-0 xl:overflow-y-auto bg-[#14171d] flex flex-col p-4 md:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-[11px]">
            <div><span className="text-[#98a0b3]">Editing</span> <span className="font-semibold text-white">{activeCue.title}</span></div>
            <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => stepHistory('undo')} title="ย้อนกลับ (Ctrl+Z)" aria-label="ย้อนกลับ" className="obs-btn rounded p-1.5"><Undo2 className="w-3.5 h-3.5" /></button>
            <button onClick={() => stepHistory('redo')} title="ทำอีกครั้ง (Ctrl+Shift+Z)" aria-label="ทำอีกครั้ง" className="obs-btn rounded p-1.5"><Redo2 className="w-3.5 h-3.5" /></button>
            <button
              onClick={() => { setAlign(!align); if (!align) setBuilderMode('map'); }}
              aria-pressed={align}
              title="ให้โปรเจคเตอร์กำแพงฉายเฉพาะฉากนี้บนพื้นดำพร้อมเส้นนำ ไม่ว่า Cue ไหนกำลัง Live"
              className={`rounded px-2 py-1.5 text-[10px] font-semibold flex items-center gap-1 border ${align ? 'bg-amber-500 border-amber-300 text-black' : 'obs-btn'}`}
            >
              <Projector className="w-3.5 h-3.5" /> {align ? 'กำลัง Align • กดเพื่อปิด' : 'Align บนจอจริง'}
            </button>
            <button onClick={() => setTestPattern(!testPattern)} aria-pressed={testPattern} title="แสดงตารางเทสต์แทนภาพจริงระหว่าง Align" className={`rounded px-2 py-1.5 text-[10px] flex items-center gap-1 border ${testPattern ? 'bg-[#2f5cd4] border-[#4e7cf5] text-white' : 'obs-btn'}`}><Grid3x3 className="w-3.5 h-3.5" /> ตารางเทสต์</button>
            <div role="group" aria-label="พื้นหลังของผืนฉาก" className="flex items-center gap-1 bg-[#1a1d24] border border-[#363b49] rounded p-0.5">
              {([
                ['full', 'ฉากจริง', 'เห็นเหมือนจอกำแพง: พื้นหลัง กล่องสถานะ เวลา QR'],
                ['background', 'แค่พื้นหลัง', 'ซ่อนกล่องสถานะและเกมที่บังภาพ mapping'],
                ['none', 'ว่าง', 'พื้นเปล่า ไม่แสดงฉาก'],
              ] as Array<[Backdrop, string, string]>).map(([id, label, hint]) => (
                <button key={id} onClick={() => setBackdrop(id)} aria-pressed={backdrop === id} title={hint} className={`px-2 py-1 rounded text-[10px] font-semibold ${backdrop === id ? 'bg-[#2f5cd4] text-white' : 'text-[#98a0b3] hover:text-white'}`}>{label}</button>
              ))}
            </div>
            <div className="flex items-center gap-1 bg-[#1a1d24] border border-[#363b49] rounded p-0.5">
              {([
                ['compose', Box, 'Compose'],
                ['map', Map, 'Map'],
                ['draw', Paintbrush, 'Draw'],
              ] as Array<[BuilderMode, React.ElementType, string]>).map(([id, Icon, label]) => (
                <button key={id} onClick={() => setBuilderMode(id)} className={`px-2 py-1 rounded text-[10px] font-semibold flex items-center gap-1 ${builderMode === id ? 'bg-[#2f5cd4] text-white' : 'text-[#98a0b3] hover:text-white'}`}><Icon className="w-3.5 h-3.5" />{label}</button>
              ))}
            </div>
            </div>
          </div>
          {align && (
            <div role="status" className="mb-2 rounded border border-amber-500/60 bg-amber-950/50 px-3 py-1.5 text-[11px] text-amber-200">
              {state.clients.walls > 0
                ? 'จอกำแพงกำลังแสดงหน้า Align แทนโชว์จริง — ปิดก่อนเริ่มแสดง'
                : 'ยังไม่มีหน้า /wall เปิดอยู่ — เปิด /wall บนโปรเจคเตอร์เพื่อเห็นเส้นนำ'}
            </div>
          )}
          {notice && (
            <div role="alert" className="mb-2 rounded border border-red-700/60 bg-red-950/50 px-3 py-1.5 text-[11px] text-red-200 flex justify-between gap-3">
              <span>{notice}</span><button onClick={() => setNotice('')} className="underline shrink-0">ปิด</button>
            </div>
          )}
          <div className="mb-3 text-[10px] text-[#98a0b3] min-h-4">
            {builderMode === 'compose' && 'Compose: ลากตัวกรอบ = ย้าย • ลากจุดกลมที่มุม = ดึงเฉพาะมุมนั้น (ฟ้า = กรอบ, ส้ม = รูปที่เลือก)'}
            {builderMode === 'map' && mapTool === 'group' && 'ทั้งก้อน: ลากในกรอบ = ย้าย • ปุ่มส้ม = หมุนเอียง • ปุ่มม่วง = หันซ้าย/ขวา ก้ม/เงย • มุม = ย่อขยาย'}
            {builderMode === 'map' && mapTool !== 'group' && 'Map: ลากไฟล์มาวาง แล้วดึงมุมให้ตรงวัตถุจริง — จอกำแพงขยับตามทันที'}
            {builderMode === 'draw' && `Draw: ${drawTool === 'pen' ? 'วาดลงบนผืนฉากเดียวกัน (ไม่สร้าง layer)' : 'คลิกผืนฉากเพื่อวางข้อความ'}`}
          </div>
          <div
            ref={canvasRef}
            className="relative w-full max-w-[1280px] mx-auto my-auto aspect-video bg-gradient-to-br from-[#092634] via-[#12536a] to-[#132334] border border-[#4e6574] shadow-[0_25px_90px_rgba(0,0,0,.55)] touch-none"
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const files = [...event.dataTransfer.files];
              if (files.length > 0) {
                void importFiles(files, getCanvasPoint(event.clientX, event.clientY) ?? undefined);
                return;
              }
              const raw = event.dataTransfer.getData('application/x-mekong-scene');
              if (!raw) return;
              try {
                const entry = JSON.parse(raw) as PaletteEntry;
                const point = getCanvasPoint(event.clientX, event.clientY);
                addMedia(entry, point ?? undefined);
              } catch { /* invalid drag payload */ }
            }}
            onPointerDown={handleCanvasPointerDown}
          >
            <div className="absolute inset-0 overflow-hidden">
            {backdrop === 'none' && <div aria-hidden="true" className={`absolute inset-0 ${builderMode === 'map' ? 'opacity-20' : 'opacity-35'}`} style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.13) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.13) 1px, transparent 1px)', backgroundSize: '8.333% 11.111%' }} />}
            {backdrop === 'none' ? sceneLayers : (
              <div className="absolute inset-0 pointer-events-none isolate">
                <ScaledWallMonitor cue={activeCue} state={state} variant="preview" qrDataUrl={qrDataUrl} sceneOverlay={sceneLayers} bare={backdrop === 'background'} />
              </div>
            )}
            </div>
            {builderMode === 'compose' && containers.filter((container) => container.visible !== false).map((container) => {
              const surface = mapping.surfaces.find((candidate) => candidate.containerIds.includes(container.id));
              const frame = (
              <div
                key={container.id}
                className={`absolute border-2 ${selectedContainerId === container.id ? 'border-sky-300 shadow-[0_0_0_1px_rgba(56,189,248,.5)]' : 'border-white/35'} ${container.locked ? 'cursor-not-allowed' : 'cursor-move'}`}
                style={{ left: `${container.x * 100}%`, top: `${container.y * 100}%`, width: `${container.width * 100}%`, height: `${container.height * 100}%`, transform: 'translate(-50%, -50%)' }}
                onPointerDown={(event) => beginContainerDrag(event, container)}
              >
                <div className="absolute -top-6 left-0 px-1.5 py-0.5 text-[9px] font-mono bg-sky-950/90 text-sky-100 border border-sky-400/50 rounded-t whitespace-nowrap pointer-events-none">{container.label}</div>
                {container.items.filter((item) => item.visible !== false).map((item) => (
                  <div
                    key={item.id}
                    className={`absolute border-2 ${selectedItemId === item.id && selectedContainerId === container.id ? 'border-amber-300 bg-amber-300/10' : 'border-transparent hover:border-amber-100/70'} cursor-move`}
                    style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, width: `${item.width * 100}%`, height: `${item.height * 100}%`, transform: `translate(-50%, -50%) rotate(${item.rotationDeg ?? 0}deg)` }}
                    onPointerDown={(event) => beginItemDrag(event, container, item)}
                    title={item.label}
                  />
                ))}
              </div>
              );
              return surface ? <SurfaceSpace key={container.id} corners={surface.corners}>{frame}</SurfaceSpace> : frame;
            })}
            {builderMode === 'compose' && selectedContainer && !selectedContainer.locked && selectedContainer.visible !== false && (() => {
              const surface = mapping.surfaces.find((candidate) => candidate.containerIds.includes(selectedContainer.id));
              const picture = selectedItem?.src && selectedItem.visible !== false ? selectedItem : null;
              const corners = picture
                ? itemCorners(selectedContainer, picture, aspects[picture.src!], surface?.corners)
                : surface?.corners ?? containerCorners(selectedContainer);
              return corners.map((corner, index) => (
                <button
                  key={index}
                  type="button"
                  aria-label={`ดึงมุม ${['TL', 'TR', 'BR', 'BL'][index]}`}
                  title="ลากเพื่อดึงเฉพาะมุมนี้"
                  onPointerDown={(event) => beginWarpDrag(event, index, selectedContainer.id, picture?.id)}
                  className={`absolute z-30 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-white shadow touch-none cursor-grab active:cursor-grabbing ${picture ? 'bg-amber-500' : 'bg-sky-500'}`}
                  style={{ left: `${corner.x * 100}%`, top: `${corner.y * 100}%` }}
                />
              ));
            })()}
            {builderMode === 'map' && (
              <MappingHandles
                surfaces={mapping.surfaces}
                selectedId={selectedSurfaceId}
                tool={mapTool}
                handle={mapHandle}
                maskDrawing={maskDrawing}
                moveGroup={moveGroup}
                toPoint={toWallPoint}
                onSelect={selectSurface}
                onHandle={setMapHandle}
                onMaskDrawing={(drawing) => (drawing ? startMaskDrawing() : endMaskDrawing())}
                onDraft={(surfaces) => replaceMappingDraft({ ...mappingRef.current, surfaces })}
                onCommit={commitDraft}
              />
            )}
            {builderMode === 'map' && mapTool === 'group' && groupPose && <GroupHandles control={groupPose} toPoint={toWallPoint} />}
            <div className="absolute left-2 bottom-2 pointer-events-none text-[9px] font-mono text-white/85 bg-black/55 rounded px-1.5 py-1">WALL • 16:9 • {builderMode.toUpperCase()} • live output preview</div>
          </div>
        </section>

        <aside className="bg-[#20232d] p-3 overflow-y-auto space-y-4">
          <section className="space-y-2">
            <div className="text-[10px] uppercase font-mono tracking-[.18em] text-[#98a0b3]">{builderMode === 'map' ? 'Mapping workspace' : builderMode === 'draw' ? 'Shared canvas' : selectedItem ? 'Selected prop' : selectedContainer ? 'Selected container' : 'Inspector'}</div>
            {builderMode === 'map' ? (
              <MappingInspector
                surfaces={mapping.surfaces}
                containers={containers}
                media={mediaAssets}
                selected={selectedSurface}
                checkedIds={checkedIds}
                tool={mapTool}
                maskDrawing={maskDrawing}
                moveGroup={moveGroup}
                groupName={groupName}
                onChecked={setCheckedSurfaceIds}
                onSelect={selectSurface}
                onTool={chooseMapTool}
                onMaskDrawing={(drawing) => (drawing ? startMaskDrawing() : endMaskDrawing())}
                onMoveGroup={setMoveGroup}
                onImport={(files) => void importFiles(files)}
                onReplaceUpload={(file) => selectedSurface && void replaceSurfaceFile(selectedSurface.id, file)}
                onAddFrame={addFrame}
                onAddFromContainer={addMappingSurface}
                onChange={(patch) => selectedSurface && updateSurface(selectedSurface.id, patch)}
                onSetContainer={(containerId, included) => selectedSurface && setSurfaceContainer(selectedSurface.id, containerId, included)}
                onResetCorners={() => selectedSurface && void resetCorners(selectedSurface)}
                onReorder={(direction) => selectedSurface && reorderSurface(selectedSurface.id, direction)}
                onDuplicate={() => selectedSurface && duplicateSurface(selectedSurface)}
                onDelete={() => selectedSurface && removeSurface(selectedSurface.id)}
                groupCount={poseIds.length}
                groupPanel={
                  <GroupPosePanel
                    control={groupPose}
                    lockedCount={poseLockedCount}
                    looseCount={poseLooseCount}
                    onIncludeLoose={() => poseInstanceId && turnGroup(poseInstanceId)}
                    onSelectAll={
                      poseIds.length < mapping.surfaces.length
                        ? () => setCheckedSurfaceIds(mapping.surfaces.map((surface) => surface.id))
                        : undefined
                    }
                  />
                }
              />
            ) : builderMode === 'draw' ? (
              <DrawInspector
                tool={drawTool}
                color={drawColor}
                width={drawWidth}
                noteText={noteText}
                strokeCount={mapping.strokes.length}
                noteCount={mapping.notes.length}
                onTool={setDrawTool}
                onColor={setDrawColor}
                onWidth={setDrawWidth}
                onNoteText={setNoteText}
                onClear={clearDrawing}
              />
            ) : selectedItem && selectedContainer ? (
              <ItemInspector item={selectedItem} onWarp={() => warpNow(selectedContainer.id, selectedItem.id)} onChange={(patch) => updateItem(selectedContainer.id, selectedItem.id, patch)} onDelete={() => { const next = containersRef.current.map((container) => container.id === selectedContainer.id ? { ...container, items: container.items.filter((item) => item.id !== selectedItem.id) } : container); setSelectedItemId(null); commitContainers(next); }} />
            ) : selectedContainer ? (
              <ContainerInspector container={selectedContainer} onTurnGroup={selectedContainer.group && (() => turnGroup(selectedContainer.group!.instanceId))} onWarp={() => warpNow(selectedContainer.id)} onChange={(patch) => updateContainer(selectedContainer.id, patch)} onDelete={() => { const next = containersRef.current.filter((container) => container.id !== selectedContainer.id); setSelectedContainerId(next[0]?.id ?? null); commitContainers(next); }} />
            ) : <div className="text-[11px] text-[#98a0b3] border border-dashed border-[#3d4353] rounded p-3">เลือก container หรือ prop เพื่อปรับแต่ง</div>}
          </section>

          <section className="border-t border-[#363b49] pt-4 space-y-2.5">
            <div className="flex items-center gap-2"><Layers3 className="w-4 h-4 text-violet-300" /><div><div className="text-[11px] font-bold">Ghost Arcade Link</div><div className="text-[9.5px] text-[#98a0b3]">OSC ส่งเมื่อ Cue นี้ขึ้น Live</div></div></div>
            <label className="flex items-center justify-between text-[11px]">Enable OSC<input type="checkbox" checked={ghostLink.enabled} onChange={(event) => updateGhostLink({ enabled: event.target.checked })} className="accent-[#4e7cf5]" /></label>
            <label className="block text-[10px] text-[#98a0b3]">Ghost IP / host<input value={ghostLink.host} onChange={(event) => updateGhostLink({ host: event.target.value })} className="obs-input mt-1 w-full rounded px-2 py-1.5 text-[11px]" placeholder="127.0.0.1" /></label>
            <div className="text-[9.5px] text-amber-200 bg-amber-950/40 border border-amber-800/50 rounded px-2 py-1.5">UDP port 8000 only • accepts localhost/private LAN only</div>
            <label className="block text-[10px] text-[#98a0b3]">OSC address<input value={ghostLink.address} onChange={(event) => updateGhostLink({ address: event.target.value })} className="obs-input mt-1 w-full rounded px-2 py-1.5 text-[11px] font-mono" /></label>
            <label className="block text-[10px] text-[#98a0b3]">Trigger value<input type="number" step="0.1" value={ghostLink.value} onChange={(event) => updateGhostLink({ value: Number(event.target.value) })} className="obs-input mt-1 w-full rounded px-2 py-1.5 text-[11px] font-mono" /></label>
            <p className="text-[9.5px] leading-relaxed text-[#98a0b3]">ใน Ghost: Settings → Integrations → OSC เปิด listener ที่ 8000 และใส่คลิปไว้ตาม address นี้ เช่น layer 1 / clip 1. ไม่มีการส่งจนกว่าจะกด Transition / Go Cue</p>
          </section>
        </aside>
      </main>
    </div>
  );
};

/** Every scene of the show; clicking one opens it on the canvas. */
const CueList: React.FC<{ cues: SceneCue[]; selectedIndex: number; liveIndex: number; onSelect: (index: number) => void }> = ({ cues, selectedIndex, liveIndex, onSelect }) => {
  const selectedRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Newer browsers return a promise here, which React would take for a cleanup function
    void selectedRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);
  return (
    <div className="max-h-60 overflow-y-auto space-y-1 pr-0.5">
      {cues.map((cue, index) => {
        const surfaces = cue.sceneMapping?.surfaces.length ?? 0;
        const selected = index === selectedIndex;
        return (
          <button
            key={cue.id}
            ref={selected ? selectedRef : undefined}
            onClick={() => onSelect(index)}
            aria-current={selected}
            className={`w-full text-left rounded border px-2 py-1.5 flex items-center gap-2 text-[10.5px] ${selected ? 'bg-[#283f76] border-[#4e7cf5] text-white' : 'border-[#363b49] bg-[#191c23] text-[#c7cddb] hover:border-[#5b6480]'}`}
          >
            <span className="font-mono text-[#98a0b3]">{String(index + 1).padStart(2, '0')}</span>
            <span className="min-w-0 flex-1 truncate font-semibold">{cue.title}</span>
            {surfaces > 0 && <span title={`${surfaces} Surface`} className="flex items-center gap-0.5 font-mono text-[9px] text-sky-300"><Map className="w-2.5 h-2.5" />{surfaces}</span>}
            {index === liveIndex && <span className="rounded bg-red-600 px-1 text-[8.5px] font-bold text-white">LIVE</span>}
          </button>
        );
      })}
    </div>
  );
};

const PaletteButton: React.FC<{ entry: PaletteEntry; onAdd: () => void }> = ({ entry, onAdd }) => {
  const Icon = entry.kind === 'fire' ? Flame : entry.kind === 'text' ? Type : entry.kind === 'video' ? Video : ImageIcon;
  return (
    <button
      draggable
      onDragStart={(event) => { event.dataTransfer.setData('application/x-mekong-scene', JSON.stringify(entry)); event.dataTransfer.effectAllowed = 'copy'; }}
      onClick={onAdd}
      className="obs-btn w-full rounded px-2.5 py-2 text-left text-[10.5px] flex items-center gap-2"
      title="คลิกเพื่อเพิ่ม หรือ ลากไปวางบนฉาก"
    >
      <Icon className={`w-3.5 h-3.5 shrink-0 ${entry.kind === 'fire' ? 'text-orange-300' : entry.kind === 'text' ? 'text-violet-300' : 'text-sky-300'}`} />
      <span className="truncate">{entry.label}</span>
    </button>
  );
};

const MediaTile: React.FC<{ entry: PaletteEntry; compact?: boolean; onAdd: () => void }> = ({ entry, compact = false, onAdd }) => {
  const isVideo = entry.kind === 'video';
  return (
    <div className={`relative overflow-hidden rounded border border-[#363b49] bg-[#15171d] group ${compact ? 'aspect-square' : ''}`}>
      <button
        draggable
        onDragStart={(event) => { event.dataTransfer.setData('application/x-mekong-scene', JSON.stringify(entry)); event.dataTransfer.effectAllowed = 'copy'; }}
        onClick={onAdd}
        className={`w-full text-left ${compact ? 'h-full' : 'flex gap-2 p-1.5 items-center'}`}
        title={`${entry.label} — คลิกเพื่อเพิ่ม หรือ ลากไปวางบนฉาก`}
      >
        <span className={`relative shrink-0 overflow-hidden bg-[#0b0d12] grid place-items-center ${compact ? 'absolute inset-0' : 'w-14 h-11 rounded'}`}>
          {entry.kind === 'image' && entry.src ? <img src={entry.src} alt="" className="w-full h-full object-cover" /> : <Video className="w-5 h-5 text-violet-300" />}
          {isVideo && <span className="absolute inset-0 grid place-items-center bg-black/25"><Video className="w-4 h-4 text-white drop-shadow" /></span>}
        </span>
        {!compact && <span className="min-w-0 text-[10px] leading-snug text-[#dce1ec] line-clamp-2">{entry.label}</span>}
      </button>
      {entry.src && (
        <a href={entry.src} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} className={`absolute z-10 rounded bg-black/70 text-white opacity-0 group-hover:opacity-100 transition-opacity ${compact ? 'right-1 bottom-1 p-1' : 'right-1 top-1 p-1'}`} title="เปิดดูไฟล์ขนาดเต็ม"><ExternalLink className="w-3 h-3" /></a>
      )}
    </div>
  );
};

const DrawInspector: React.FC<{
  tool: DrawTool;
  color: string;
  width: number;
  noteText: string;
  strokeCount: number;
  noteCount: number;
  onTool: (tool: DrawTool) => void;
  onColor: (color: string) => void;
  onWidth: (width: number) => void;
  onNoteText: (text: string) => void;
  onClear: () => void;
}> = ({ tool, color, width, noteText, strokeCount, noteCount, onTool, onColor, onWidth, onNoteText, onClear }) => (
  <div className="space-y-3 bg-[#191c23] border border-[#363b49] rounded p-3">
    <div className="grid grid-cols-2 gap-1.5">
      <button onClick={() => onTool('pen')} className={`rounded py-1.5 text-[10px] flex items-center justify-center gap-1 border ${tool === 'pen' ? 'bg-[#2f5cd4] border-[#4e7cf5] text-white' : 'obs-btn'}`}><PenLine className="w-3 h-3" /> Pen</button>
      <button onClick={() => onTool('note')} className={`rounded py-1.5 text-[10px] flex items-center justify-center gap-1 border ${tool === 'note' ? 'bg-[#2f5cd4] border-[#4e7cf5] text-white' : 'obs-btn'}`}><Type className="w-3 h-3" /> Text</button>
    </div>
    <label className="block text-[10px] text-[#98a0b3]">Ink color<input type="color" value={color} onChange={(event) => onColor(event.target.value)} className="mt-1 w-full h-8 rounded bg-[#15171d] border border-[#3a3f4f]" /></label>
    {tool === 'pen' ? <RangeRow label="Brush size" value={width} min={0.002} max={0.03} step={0.001} onChange={onWidth} /> : <label className="block text-[10px] text-[#98a0b3]">Text to place<textarea value={noteText} onChange={(event) => onNoteText(event.target.value)} placeholder="พิมพ์ข้อความ แล้วคลิกบนฉาก" className="obs-input mt-1 w-full rounded px-2 py-1.5 text-[11px] min-h-20" /></label>}
    <div className="text-[9.5px] text-[#98a0b3]">Canvas เดียว: {strokeCount} strokes • {noteCount} notes — ไม่สร้าง Container หรือ layer แยก</div>
    <button onClick={onClear} className="w-full rounded py-1.5 text-[10px] bg-red-950/70 border border-red-700/60 text-red-200 flex items-center justify-center gap-1"><Trash2 className="w-3 h-3" /> Clear drawing canvas</button>
  </div>
);

const RangeRow: React.FC<{ label: string; value: number; min?: number; max?: number; step?: number; onChange: (value: number) => void }> = ({ label, value, min = 0, max = 1, step = 0.01, onChange }) => (
  <label className="block text-[10px] text-[#98a0b3]">{label}<span className="float-right font-mono text-sky-300">{value.toFixed(step < 1 ? 2 : 0)}</span><input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className="w-full mt-1 accent-[#4e7cf5]" /></label>
);

const ContainerInspector: React.FC<{ container: SceneContainer; onChange: (patch: Partial<SceneContainer>) => void; onWarp: () => void; onTurnGroup?: () => void; onDelete: () => void }> = ({ container, onChange, onWarp, onTurnGroup, onDelete }) => (
  <div className="space-y-3 bg-[#191c23] border border-[#363b49] rounded p-3">
    {onTurnGroup && <button onClick={onTurnGroup} className="w-full rounded py-2 text-[10.5px] font-bold flex items-center justify-center gap-1.5 border bg-orange-950/50 border-orange-700/60 text-orange-100"><Rotate3d className="w-3.5 h-3.5" /> หมุน / หันทั้ง Group</button>}
    <button onClick={onWarp} disabled={container.locked} className="obs-btn-primary w-full rounded py-2 text-[10.5px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"><Grid3x3 className="w-3.5 h-3.5" /> ปรับมุม / Mask</button>
    <label className="block text-[10px] text-[#98a0b3]">Name<input value={container.label} onChange={(event) => onChange({ label: event.target.value })} className="obs-input mt-1 w-full rounded px-2 py-1.5 text-[11px]" /></label>
    <RangeRow label="X position" value={container.x} onChange={(x) => onChange({ x })} />
    <RangeRow label="Y position" value={container.y} onChange={(y) => onChange({ y })} />
    <RangeRow label="Width" value={container.width} min={0.08} onChange={(width) => onChange({ width })} />
    <RangeRow label="Height" value={container.height} min={0.08} onChange={(height) => onChange({ height })} />
    <div className="flex gap-1.5"><button onClick={() => onChange({ visible: container.visible === false })} className="obs-btn flex-1 rounded py-1.5 text-[10px] flex items-center justify-center gap-1">{container.visible === false ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}{container.visible === false ? 'Show' : 'Hide'}</button><button onClick={() => onChange({ locked: !container.locked })} className="obs-btn flex-1 rounded py-1.5 text-[10px] flex items-center justify-center gap-1">{container.locked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}{container.locked ? 'Unlock' : 'Lock'}</button></div>
    <button onClick={onDelete} className="w-full rounded bg-red-950/70 border border-red-700/60 text-red-200 py-1.5 text-[10px] font-semibold flex items-center justify-center gap-1"><Trash2 className="w-3 h-3" /> Delete container</button>
  </div>
);

const ItemInspector: React.FC<{ item: SceneItem; onChange: (patch: Partial<SceneItem>) => void; onWarp: () => void; onDelete: () => void }> = ({ item, onChange, onWarp, onDelete }) => (
  <div className="space-y-3 bg-[#191c23] border border-[#363b49] rounded p-3">
    {item.src && <button onClick={onWarp} disabled={false} className="obs-btn-primary w-full rounded py-2 text-[10.5px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"><Grid3x3 className="w-3.5 h-3.5" /> ปรับมุมรูปนี้ / Mesh</button>}
    <div className="text-[10px] font-mono text-amber-300 uppercase">{item.kind} prop</div>
    <label className="block text-[10px] text-[#98a0b3]">Name<input value={item.label} onChange={(event) => onChange({ label: event.target.value })} className="obs-input mt-1 w-full rounded px-2 py-1.5 text-[11px]" /></label>
    {item.kind === 'text' && <label className="block text-[10px] text-[#98a0b3]">Text<textarea value={item.text ?? ''} onChange={(event) => onChange({ text: event.target.value })} className="obs-input mt-1 w-full rounded px-2 py-1.5 text-[11px] min-h-16" /></label>}
    <RangeRow label="X position" value={item.x} onChange={(x) => onChange({ x })} />
    <RangeRow label="Y position" value={item.y} onChange={(y) => onChange({ y })} />
    <RangeRow label="Width" value={item.width} min={0.03} max={1} onChange={(width) => onChange({ width })} />
    <RangeRow label="Height" value={item.height} min={0.03} max={1} onChange={(height) => onChange({ height })} />
    <RangeRow label="Rotation" value={item.rotationDeg ?? 0} min={-180} max={180} step={1} onChange={(rotationDeg) => onChange({ rotationDeg })} />
    <RangeRow label="Opacity" value={item.opacity ?? 1} onChange={(opacity) => onChange({ opacity })} />
    <div className="flex gap-1.5"><button onClick={() => onChange({ visible: item.visible === false })} className="obs-btn flex-1 rounded py-1.5 text-[10px] flex items-center justify-center gap-1">{item.visible === false ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}{item.visible === false ? 'Show' : 'Hide'}</button><button onClick={onDelete} className="bg-red-950/70 border border-red-700/60 text-red-200 flex-1 rounded py-1.5 text-[10px] flex items-center justify-center gap-1"><Trash2 className="w-3 h-3" /> Delete</button></div>
  </div>
);
