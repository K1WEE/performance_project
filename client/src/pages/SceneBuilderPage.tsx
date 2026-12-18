import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronLeft,
  Eye,
  EyeOff,
  ExternalLink,
  Flame,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Layers3,
  Lock,
  Map,
  Paintbrush,
  PenLine,
  Plus,
  Trash2,
  Type,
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
} from '@shared/types';
import { SceneLayersOverlay } from '../components/SceneLayersOverlay';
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
  | null;

type BuilderMode = 'compose' | 'map' | 'draw';
type MediaDisplay = 'hidden' | 'compact' | 'full';
type MapDrag = { surfaceId: string; cornerIndex: number } | null;
type DrawTool = 'pen' | 'note';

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
  const { state, connected } = useShowSocket('operator');
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>([]);
  const [cueIndex, setCueIndex] = useState(0);
  const [containers, setContainers] = useState<SceneContainer[]>([]);
  const containersRef = useRef<SceneContainer[]>([]);
  const [mapping, setMapping] = useState<SceneMapping>(EMPTY_MAPPING);
  const mappingRef = useRef<SceneMapping>(EMPTY_MAPPING());
  const [builderMode, setBuilderMode] = useState<BuilderMode>('compose');
  const [selectedSurfaceId, setSelectedSurfaceId] = useState<string | null>(null);
  const [mediaDisplay, setMediaDisplay] = useState<MediaDisplay>('compact');
  const [folderName, setFolderName] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [drawTool, setDrawTool] = useState<DrawTool>('pen');
  const [drawColor, setDrawColor] = useState('#facc15');
  const [drawWidth, setDrawWidth] = useState(0.008);
  const [noteText, setNoteText] = useState('');
  const [selectedContainerId, setSelectedContainerId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState>(null);
  const mapDragRef = useRef<MapDrag>(null);
  const strokeIdRef = useRef<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const activeCue = state?.script.cues[cueIndex];
  const selectedContainer = containers.find((container) => container.id === selectedContainerId) ?? null;
  const selectedItem = selectedContainer?.items.find((item) => item.id === selectedItemId) ?? null;
  const selectedSurface = mapping.surfaces.find((surface) => surface.id === selectedSurfaceId) ?? null;
  const sceneFolders = state?.script.sceneFolders ?? [];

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

  const replaceDraft = (next: SceneContainer[]) => {
    containersRef.current = next;
    setContainers(next);
  };

  const replaceMappingDraft = (next: SceneMapping) => {
    mappingRef.current = next;
    setMapping(next);
  };

  const saveCue = async (cue: SceneCue) => {
    const current = stateRef.current;
    if (!current) return;
    const nextScript = {
      ...current.script,
      cues: current.script.cues.map((candidate) => (candidate.id === cue.id ? cue : candidate)),
    };
    await fetch('/api/script', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nextScript),
    });
  };

  const persistScene = (nextContainers: SceneContainer[], nextMapping: SceneMapping) => {
    if (!activeCue) return;
    void saveCue({ ...activeCue, sceneContainers: nextContainers, sceneMapping: nextMapping });
  };

  const persistContainers = (next: SceneContainer[]) => {
    persistScene(next, mappingRef.current);
  };

  const commitContainers = (next: SceneContainer[]) => {
    replaceDraft(next);
    persistContainers(next);
  };

  const persistMapping = (next: SceneMapping) => {
    persistScene(containersRef.current, next);
  };

  const commitMapping = (next: SceneMapping) => {
    replaceMappingDraft(next);
    persistMapping(next);
  };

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

  useEffect(() => {
    if (!state) return;
    setCueIndex((index) => Math.max(0, Math.min(index, state.script.cues.length - 1)));
  }, [state?.script.cues.length]);

  useEffect(() => {
    const next = cloneContainers(activeCue?.sceneContainers);
    replaceDraft(next);
    const nextMapping = cloneMapping(activeCue?.sceneMapping);
    replaceMappingDraft(nextMapping);
    setSelectedContainerId(next[0]?.id ?? null);
    setSelectedItemId(null);
    setSelectedSurfaceId(nextMapping.surfaces[0]?.id ?? null);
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
    persistContainers(next);
  };

  const getCanvasPoint = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: clamp((clientX - rect.left) / rect.width),
      y: clamp((clientY - rect.top) / rect.height),
    };
  };

  const beginContainerDrag = (event: React.PointerEvent, container: SceneContainer) => {
    if (container.locked) return;
    const point = getCanvasPoint(event.clientX, event.clientY);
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
    const point = getCanvasPoint(event.clientX, event.clientY);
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
    const point = getCanvasPoint(event.clientX, event.clientY);
    if (!drag || !point) return;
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
    if (!dragRef.current) return;
    dragRef.current = null;
    persistContainers(containersRef.current);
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
    const point = getCanvasPoint(event.clientX, event.clientY);
    if (!point) return;
    const mapDrag = mapDragRef.current;
    if (mapDrag) {
      const surface = mappingRef.current.surfaces.find((candidate) => candidate.id === mapDrag.surfaceId);
      if (!surface) return;
      const corners = surface.corners.map((corner, index) => index === mapDrag.cornerIndex ? point : corner) as SceneMappingSurface['corners'];
      updateSurface(surface.id, { corners }, false);
      return;
    }
    if (builderMode === 'draw') {
      drawTo(point);
      return;
    }
    if (builderMode === 'compose') moveDragged(event);
  };

  const handleCanvasPointerUp = () => {
    if (mapDragRef.current) {
      mapDragRef.current = null;
      persistMapping(mappingRef.current);
      return;
    }
    if (builderMode === 'draw') {
      endDrawing();
      return;
    }
    if (builderMode === 'compose') endDragged();
  };

  const uploadMedia = async (file: File) => {
    const body = new FormData();
    body.append('file', file);
    const res = await fetch('/api/media/upload', { method: 'POST', body });
    if (!res.ok) return;
    const uploaded = (await res.json()) as { filename: string; url: string };
    const kind: 'image' | 'video' = /\.(mp4|webm|mov|m4v)$/i.test(file.name) ? 'video' : 'image';
    setMediaAssets((items) => [
      { filename: uploaded.filename, url: uploaded.url, kind, size: file.size, uploadedAt: Date.now() },
      ...items,
    ]);
    addPaletteEntry({ kind, label: uploaded.filename, src: uploaded.url });
  };

  const addMappingSurface = () => {
    const assigned = new Set(mappingRef.current.surfaces.flatMap((surface) => surface.containerIds));
    const sourceIds = selectedContainerId
      ? [selectedContainerId]
      : containersRef.current.filter((container) => !assigned.has(container.id)).map((container) => container.id);
    if (sourceIds.length === 0) {
      window.alert('เพิ่มหรือเลือก Container อย่างน้อย 1 ชิ้นก่อนสร้าง Mapping Surface');
      return;
    }
    const surface: SceneMappingSurface = {
      id: `surface-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: `Surface ${mappingRef.current.surfaces.length + 1}`,
      containerIds: sourceIds,
      corners: [
        { x: 0.14, y: 0.14 },
        { x: 0.86, y: 0.14 },
        { x: 0.86, y: 0.86 },
        { x: 0.14, y: 0.86 },
      ],
      visible: true,
      locked: false,
    };
    const next = { ...mappingRef.current, surfaces: [...mappingRef.current.surfaces, surface] };
    setSelectedSurfaceId(surface.id);
    commitMapping(next);
  };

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

  const saveFolder = () => {
    const current = stateRef.current;
    const name = folderName.trim();
    if (!current || !name) return;
    const folder: SceneFolder = {
      id: `folder-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      containers: cloneContainers(containersRef.current),
      mapping: cloneMapping(mappingRef.current),
      updatedAt: Date.now(),
    };
    const nextScript = {
      ...current.script,
      cues: current.script.cues.map((candidate) =>
        candidate.id === activeCue?.id
          ? { ...candidate, sceneContainers: cloneContainers(containersRef.current), sceneMapping: cloneMapping(mappingRef.current) }
          : candidate
      ),
      sceneFolders: [...(current.script.sceneFolders ?? []), folder],
    };
    setFolderName('');
    setSelectedFolderId(folder.id);
    void fetch('/api/script', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(nextScript),
    });
  };

  const loadFolder = () => {
    const folder = sceneFolders.find((candidate) => candidate.id === selectedFolderId);
    if (!folder) return;
    const nextContainers = cloneContainers(folder.containers);
    const nextMapping = cloneMapping(folder.mapping);
    replaceDraft(nextContainers);
    replaceMappingDraft(nextMapping);
    setSelectedContainerId(nextContainers[0]?.id ?? null);
    setSelectedItemId(null);
    setSelectedSurfaceId(nextMapping.surfaces[0]?.id ?? null);
    persistScene(nextContainers, nextMapping);
  };

  const deleteFolder = () => {
    const current = stateRef.current;
    if (!current || !selectedFolderId) return;
    const nextFolders = (current.script.sceneFolders ?? []).filter((folder) => folder.id !== selectedFolderId);
    setSelectedFolderId('');
    void fetch('/api/script', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...current.script, sceneFolders: nextFolders }),
    });
  };

  const startCornerDrag = (event: React.PointerEvent, surface: SceneMappingSurface, cornerIndex: number) => {
    if (surface.locked) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedSurfaceId(surface.id);
    mapDragRef.current = { surfaceId: surface.id, cornerIndex };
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
    persistMapping(mappingRef.current);
  };

  const clearDrawing = () => commitMapping({ ...mappingRef.current, strokes: [], notes: [] });

  const updateGhostLink = (patch: Partial<GhostArcadeCueLink>) => {
    if (!activeCue) return;
    const previous = activeCue.ghostArcadeLink ?? OSC_DEFAULT;
    void saveCue({ ...activeCue, ghostArcadeLink: { ...previous, ...patch, port: 8000 } });
  };

  if (!state || !activeCue) {
    return <div className="obs-theme h-screen grid place-items-center text-[#98a0b3] font-display">Connecting Scene Builder…</div>;
  }

  const ghostLink = { ...OSC_DEFAULT, ...activeCue.ghostArcadeLink, port: 8000 };

  return (
    <div className="obs-theme min-h-screen text-[#e6e9f0] flex flex-col">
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
        <span className={`text-[10px] font-mono rounded px-2 py-1 border ${connected ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300' : 'border-red-700/60 bg-red-950/60 text-red-300'}`}>
          {connected ? 'STAGE SERVER ONLINE' : 'OFFLINE'}
        </span>
      </header>

      <main className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-[230px_minmax(0,1fr)_285px] gap-px bg-[#12141a]">
        <aside className="bg-[#20232d] p-3 space-y-4 overflow-y-auto">
          <section>
            <div className="text-[10px] uppercase font-mono tracking-[.18em] text-[#98a0b3] mb-2">Cue / Scene</div>
            <select value={cueIndex} onChange={(event) => setCueIndex(Number(event.target.value))} className="obs-input w-full rounded px-2 py-2 text-xs">
              {state.script.cues.map((cue, index) => <option key={cue.id} value={index}>#{String(index + 1).padStart(2, '0')} — {cue.title}</option>)}
            </select>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between"><div className="text-[10px] uppercase font-mono tracking-[.18em] text-[#98a0b3]">Containers</div><button onClick={addContainer} className="obs-btn-primary rounded px-2 py-1 text-[10px] font-bold flex items-center gap-1"><Plus className="w-3 h-3" /> New</button></div>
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
            <label className="obs-btn rounded w-full cursor-pointer px-2.5 py-2 text-[10.5px] flex items-center gap-2"><Upload className="w-3.5 h-3.5 text-emerald-300" /> Upload image/video<input type="file" accept="image/*,video/*" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void uploadMedia(file); }} /></label>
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
                {palette.slice(2).map((entry) => <MediaTile key={`${entry.kind}-${entry.src}`} entry={entry} compact onAdd={() => addPaletteEntry(entry)} />)}
              </div>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {palette.slice(2).map((entry) => <MediaTile key={`${entry.kind}-${entry.src}`} entry={entry} onAdd={() => addPaletteEntry(entry)} />)}
              </div>
            )}
          </section>

          <section className="space-y-2 border-t border-[#363b49] pt-3">
            <div className="text-[10px] uppercase font-mono tracking-[.18em] text-[#98a0b3]">Scene folders</div>
            <div className="flex gap-1">
              <input value={folderName} onChange={(event) => setFolderName(event.target.value)} placeholder="ชื่อชุดฉาก" className="obs-input min-w-0 flex-1 rounded px-2 py-1.5 text-[10px]" />
              <button onClick={saveFolder} disabled={!folderName.trim()} className="obs-btn-primary rounded px-2 text-[10px] disabled:opacity-40" title="บันทึก Containers + Mapping ชุดนี้เป็น Folder"><FolderPlus className="w-3.5 h-3.5" /></button>
            </div>
            <select value={selectedFolderId} onChange={(event) => setSelectedFolderId(event.target.value)} className="obs-input w-full rounded px-2 py-1.5 text-[10px]">
              <option value="">-- เลือก Scene Folder --</option>
              {sceneFolders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-1">
              <button onClick={loadFolder} disabled={!selectedFolderId} className="obs-btn rounded py-1.5 text-[10px] disabled:opacity-40 flex justify-center items-center gap-1"><FolderOpen className="w-3 h-3 text-sky-300" /> ใช้กับ Cue นี้</button>
              <button onClick={deleteFolder} disabled={!selectedFolderId} className="rounded py-1.5 text-[10px] disabled:opacity-40 bg-red-950/60 border border-red-800/60 text-red-200 flex justify-center items-center gap-1"><Trash2 className="w-3 h-3" /> ลบ Folder</button>
            </div>
          </section>
        </aside>

        <section className="min-h-[520px] bg-[#14171d] flex flex-col p-4 md:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-[11px]">
            <div><span className="text-[#98a0b3]">Editing</span> <span className="font-semibold text-white">{activeCue.title}</span></div>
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
          <div className="mb-3 text-[10px] text-[#98a0b3] min-h-4">
            {builderMode === 'compose' && 'Compose: ลากกรอบ Container หรือ prop เพื่อจัดวางก่อนนำไป Mapping'}
            {builderMode === 'map' && 'Map: เลือก Surface แล้วลาก 4 จุดให้พอดีกับหน้าวัตถุจริง — ภาพบน Wall อัปเดตทันที'}
            {builderMode === 'draw' && `Draw: ${drawTool === 'pen' ? 'วาดลงบนผืนฉากเดียวกัน (ไม่สร้าง layer)' : 'คลิกผืนฉากเพื่อวางข้อความ'}`}
          </div>
          <div
            ref={canvasRef}
            className="relative w-full max-w-[1280px] mx-auto my-auto aspect-video bg-gradient-to-br from-[#092634] via-[#12536a] to-[#132334] border border-[#4e6574] shadow-[0_25px_90px_rgba(0,0,0,.55)] overflow-hidden touch-none"
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const raw = event.dataTransfer.getData('application/x-mekong-scene');
              if (!raw) return;
              try {
                const entry = JSON.parse(raw) as PaletteEntry;
                const point = getCanvasPoint(event.clientX, event.clientY);
                addPaletteEntry(entry, point ?? undefined);
              } catch { /* invalid drag payload */ }
            }}
            onPointerDown={handleCanvasPointerDown}
          >
            <div aria-hidden="true" className={`absolute inset-0 ${builderMode === 'map' ? 'opacity-20' : 'opacity-35'}`} style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.13) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.13) 1px, transparent 1px)', backgroundSize: '8.333% 11.111%' }} />
            <SceneLayersOverlay containers={containers} mapping={mapping} />
            {builderMode === 'compose' && containers.filter((container) => container.visible !== false).map((container) => (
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
            ))}
            {builderMode === 'map' && (
              <>
                <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible" viewBox="0 0 1 1" preserveAspectRatio="none">
                  {mapping.surfaces.map((surface) => (
                    <polygon
                      key={surface.id}
                      points={surface.corners.map((corner) => `${corner.x},${corner.y}`).join(' ')}
                      fill={surface.id === selectedSurfaceId ? 'rgba(59,130,246,.16)' : 'rgba(148,163,184,.08)'}
                      stroke={surface.id === selectedSurfaceId ? '#60a5fa' : 'rgba(226,232,240,.72)'}
                      strokeWidth="0.004"
                      strokeDasharray={surface.locked ? '0' : '0.015 0.012'}
                    />
                  ))}
                </svg>
                {mapping.surfaces.map((surface) => (
                  <React.Fragment key={`handles-${surface.id}`}>
                    <button onPointerDown={(event) => startCornerDrag(event, surface, 0)} onClick={() => setSelectedSurfaceId(surface.id)} className={`absolute z-30 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 shadow ${surface.id === selectedSurfaceId ? 'bg-sky-400 border-white' : 'bg-slate-700 border-slate-200'} ${surface.locked ? 'cursor-not-allowed opacity-65' : 'cursor-grab active:cursor-grabbing'}`} style={{ left: `${surface.corners[0].x * 100}%`, top: `${surface.corners[0].y * 100}%` }} aria-label={`${surface.label} top-left corner`} />
                    <button onPointerDown={(event) => startCornerDrag(event, surface, 1)} onClick={() => setSelectedSurfaceId(surface.id)} className={`absolute z-30 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 shadow ${surface.id === selectedSurfaceId ? 'bg-sky-400 border-white' : 'bg-slate-700 border-slate-200'} ${surface.locked ? 'cursor-not-allowed opacity-65' : 'cursor-grab active:cursor-grabbing'}`} style={{ left: `${surface.corners[1].x * 100}%`, top: `${surface.corners[1].y * 100}%` }} aria-label={`${surface.label} top-right corner`} />
                    <button onPointerDown={(event) => startCornerDrag(event, surface, 2)} onClick={() => setSelectedSurfaceId(surface.id)} className={`absolute z-30 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 shadow ${surface.id === selectedSurfaceId ? 'bg-sky-400 border-white' : 'bg-slate-700 border-slate-200'} ${surface.locked ? 'cursor-not-allowed opacity-65' : 'cursor-grab active:cursor-grabbing'}`} style={{ left: `${surface.corners[2].x * 100}%`, top: `${surface.corners[2].y * 100}%` }} aria-label={`${surface.label} bottom-right corner`} />
                    <button onPointerDown={(event) => startCornerDrag(event, surface, 3)} onClick={() => setSelectedSurfaceId(surface.id)} className={`absolute z-30 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 shadow ${surface.id === selectedSurfaceId ? 'bg-sky-400 border-white' : 'bg-slate-700 border-slate-200'} ${surface.locked ? 'cursor-not-allowed opacity-65' : 'cursor-grab active:cursor-grabbing'}`} style={{ left: `${surface.corners[3].x * 100}%`, top: `${surface.corners[3].y * 100}%` }} aria-label={`${surface.label} bottom-left corner`} />
                    <button onClick={() => setSelectedSurfaceId(surface.id)} className="absolute z-20 -translate-x-1/2 -translate-y-1/2 px-1.5 py-0.5 bg-slate-950/90 border border-sky-400/70 rounded text-[9px] font-mono text-sky-100" style={{ left: `${((surface.corners[0].x + surface.corners[1].x) / 2) * 100}%`, top: `${((surface.corners[0].y + surface.corners[1].y) / 2) * 100}%` }}>{surface.label}</button>
                  </React.Fragment>
                ))}
              </>
            )}
            <div className="absolute left-2 bottom-2 text-[9px] font-mono text-white/85 bg-black/55 rounded px-1.5 py-1">WALL • 16:9 • {builderMode.toUpperCase()} • live output preview</div>
          </div>
        </section>

        <aside className="bg-[#20232d] p-3 overflow-y-auto space-y-4">
          <section className="space-y-2">
            <div className="text-[10px] uppercase font-mono tracking-[.18em] text-[#98a0b3]">{builderMode === 'map' ? 'Mapping workspace' : builderMode === 'draw' ? 'Shared canvas' : selectedItem ? 'Selected prop' : selectedContainer ? 'Selected container' : 'Inspector'}</div>
            {builderMode === 'map' ? (
              <MappingInspector
                surfaces={mapping.surfaces}
                containers={containers}
                selectedSurface={selectedSurface}
                onAdd={addMappingSurface}
                onSelect={setSelectedSurfaceId}
                onChange={(patch) => selectedSurface && updateSurface(selectedSurface.id, patch)}
                onSetContainer={(containerId, included) => selectedSurface && setSurfaceContainer(selectedSurface.id, containerId, included)}
                onDelete={() => selectedSurface && removeSurface(selectedSurface.id)}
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
              <ItemInspector item={selectedItem} onChange={(patch) => updateItem(selectedContainer.id, selectedItem.id, patch)} onDelete={() => { const next = containersRef.current.map((container) => container.id === selectedContainer.id ? { ...container, items: container.items.filter((item) => item.id !== selectedItem.id) } : container); setSelectedItemId(null); commitContainers(next); }} />
            ) : selectedContainer ? (
              <ContainerInspector container={selectedContainer} onChange={(patch) => updateContainer(selectedContainer.id, patch)} onDelete={() => { const next = containersRef.current.filter((container) => container.id !== selectedContainer.id); setSelectedContainerId(next[0]?.id ?? null); commitContainers(next); }} />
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
        title="คลิกเพื่อเพิ่มลง Container หรือ ลากไปวางบนฉาก"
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

const MappingInspector: React.FC<{
  surfaces: SceneMappingSurface[];
  containers: SceneContainer[];
  selectedSurface: SceneMappingSurface | null;
  onAdd: () => void;
  onSelect: (id: string) => void;
  onChange: (patch: Partial<SceneMappingSurface>) => void;
  onSetContainer: (id: string, included: boolean) => void;
  onDelete: () => void;
}> = ({ surfaces, containers, selectedSurface, onAdd, onSelect, onChange, onSetContainer, onDelete }) => (
  <div className="space-y-3">
    <button onClick={onAdd} className="obs-btn-primary w-full rounded py-2 text-[10.5px] font-bold flex items-center justify-center gap-1.5"><Plus className="w-3.5 h-3.5" /> New 4-corner surface</button>
    {surfaces.length === 0 && <div className="text-[11px] leading-relaxed text-[#98a0b3] border border-dashed border-[#3d4353] rounded p-3">เลือก Container ทางซ้าย แล้วกด New 4-corner surface เพื่อสร้างหน้าสำหรับ mapping</div>}
    <div className="space-y-1 max-h-36 overflow-y-auto">
      {surfaces.map((surface) => <button key={surface.id} onClick={() => onSelect(surface.id)} className={`w-full text-left rounded border px-2 py-1.5 text-[10px] flex items-center justify-between ${surface.id === selectedSurface?.id ? 'bg-[#283f76] border-[#4e7cf5] text-white' : 'border-[#363b49] bg-[#191c23] text-[#c7cddb]'}`}><span className="truncate">{surface.label}</span><span className="text-[9px] text-[#98a0b3]">{surface.containerIds.length} containers</span></button>)}
    </div>
    {selectedSurface && (
      <div className="space-y-3 bg-[#191c23] border border-[#363b49] rounded p-3">
        <label className="block text-[10px] text-[#98a0b3]">Surface name<input value={selectedSurface.label} onChange={(event) => onChange({ label: event.target.value })} className="obs-input mt-1 w-full rounded px-2 py-1.5 text-[11px]" /></label>
        <div className="grid grid-cols-2 gap-1.5">
          <button onClick={() => onChange({ visible: selectedSurface.visible === false })} className="obs-btn rounded py-1.5 text-[10px] flex items-center justify-center gap-1">{selectedSurface.visible === false ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}{selectedSurface.visible === false ? 'Show' : 'Hide'}</button>
          <button onClick={() => onChange({ locked: !selectedSurface.locked })} className="obs-btn rounded py-1.5 text-[10px] flex items-center justify-center gap-1">{selectedSurface.locked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}{selectedSurface.locked ? 'Unlock' : 'Lock'}</button>
        </div>
        <div>
          <div className="text-[10px] text-[#98a0b3] mb-1.5">Compose these Containers</div>
          <div className="max-h-40 overflow-y-auto space-y-1">
            {containers.map((container) => {
              const checked = selectedSurface.containerIds.includes(container.id);
              return <label key={container.id} className="flex items-center gap-2 rounded bg-[#15171d] px-2 py-1.5 text-[10px] cursor-pointer"><input type="checkbox" checked={checked} onChange={(event) => onSetContainer(container.id, event.target.checked)} className="accent-[#4e7cf5]" /><span className="truncate">{container.label}</span></label>;
            })}
          </div>
        </div>
        <div className="text-[9.5px] leading-relaxed text-sky-200 bg-sky-950/40 border border-sky-800/50 rounded px-2 py-1.5">ลากจุด TL / TR / BR / BL บนผืนฉากเพื่อแก้ perspective แบบ real-time. Container หนึ่งอยู่ได้ใน Surface เดียว เพื่อผลฉายไม่ซ้ำซ้อน</div>
        <button onClick={onDelete} className="w-full rounded py-1.5 text-[10px] bg-red-950/70 border border-red-700/60 text-red-200 flex items-center justify-center gap-1"><Trash2 className="w-3 h-3" /> Delete surface</button>
      </div>
    )}
  </div>
);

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

const ContainerInspector: React.FC<{ container: SceneContainer; onChange: (patch: Partial<SceneContainer>) => void; onDelete: () => void }> = ({ container, onChange, onDelete }) => (
  <div className="space-y-3 bg-[#191c23] border border-[#363b49] rounded p-3">
    <label className="block text-[10px] text-[#98a0b3]">Name<input value={container.label} onChange={(event) => onChange({ label: event.target.value })} className="obs-input mt-1 w-full rounded px-2 py-1.5 text-[11px]" /></label>
    <RangeRow label="X position" value={container.x} onChange={(x) => onChange({ x })} />
    <RangeRow label="Y position" value={container.y} onChange={(y) => onChange({ y })} />
    <RangeRow label="Width" value={container.width} min={0.08} onChange={(width) => onChange({ width })} />
    <RangeRow label="Height" value={container.height} min={0.08} onChange={(height) => onChange({ height })} />
    <div className="flex gap-1.5"><button onClick={() => onChange({ visible: container.visible === false })} className="obs-btn flex-1 rounded py-1.5 text-[10px] flex items-center justify-center gap-1">{container.visible === false ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}{container.visible === false ? 'Show' : 'Hide'}</button><button onClick={() => onChange({ locked: !container.locked })} className="obs-btn flex-1 rounded py-1.5 text-[10px] flex items-center justify-center gap-1">{container.locked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}{container.locked ? 'Unlock' : 'Lock'}</button></div>
    <button onClick={onDelete} className="w-full rounded bg-red-950/70 border border-red-700/60 text-red-200 py-1.5 text-[10px] font-semibold flex items-center justify-center gap-1"><Trash2 className="w-3 h-3" /> Delete container</button>
  </div>
);

const ItemInspector: React.FC<{ item: SceneItem; onChange: (patch: Partial<SceneItem>) => void; onDelete: () => void }> = ({ item, onChange, onDelete }) => (
  <div className="space-y-3 bg-[#191c23] border border-[#363b49] rounded p-3">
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
