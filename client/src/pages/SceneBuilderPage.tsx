import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronLeft,
  Eye,
  EyeOff,
  Flame,
  Image as ImageIcon,
  Layers3,
  Lock,
  Plus,
  Save,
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
  SceneItem,
  SceneItemKind,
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

const OSC_DEFAULT: GhostArcadeCueLink = {
  enabled: false,
  host: '127.0.0.1',
  port: 8000,
  address: '/ghost/vj/a/layer/1/clip/1',
  value: 1,
};

const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const cloneContainers = (containers?: SceneContainer[]) => structuredClone(containers ?? []);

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
  const [selectedContainerId, setSelectedContainerId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const activeCue = state?.script.cues[cueIndex];
  const selectedContainer = containers.find((container) => container.id === selectedContainerId) ?? null;
  const selectedItem = selectedContainer?.items.find((item) => item.id === selectedItemId) ?? null;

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

  const persistContainers = (next: SceneContainer[]) => {
    if (!activeCue) return;
    void saveCue({ ...activeCue, sceneContainers: next });
  };

  const commitContainers = (next: SceneContainer[]) => {
    replaceDraft(next);
    persistContainers(next);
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
    setSelectedContainerId(next[0]?.id ?? null);
    setSelectedItemId(null);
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
            {palette.length > 2 && <div className="text-[9.5px] text-[#778096] pt-1">Uploaded media</div>}
            {palette.slice(2).map((entry) => <PaletteButton key={`${entry.kind}-${entry.src}`} entry={entry} onAdd={() => addPaletteEntry(entry)} />)}
            <label className="obs-btn rounded w-full cursor-pointer px-2.5 py-2 text-[10.5px] flex items-center gap-2"><Upload className="w-3.5 h-3.5 text-emerald-300" /> Upload image/video<input type="file" accept="image/*,video/*" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void uploadMedia(file); }} /></label>
          </section>
        </aside>

        <section className="min-h-[520px] bg-[#14171d] flex flex-col p-4 md:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-[11px]">
            <div><span className="text-[#98a0b3]">Editing</span> <span className="font-semibold text-white">{activeCue.title}</span></div>
            <div className="flex items-center gap-2 text-[10px] text-[#98a0b3]"><span className="w-2 h-2 rounded-full bg-amber-400" /> Drag container border or prop box to move</div>
          </div>
          <div
            ref={canvasRef}
            className="relative w-full max-w-[1280px] mx-auto my-auto aspect-video bg-gradient-to-br from-[#092634] via-[#12536a] to-[#132334] border border-[#4e6574] shadow-[0_25px_90px_rgba(0,0,0,.55)] overflow-hidden touch-none"
            onPointerMove={moveDragged}
            onPointerUp={endDragged}
            onPointerCancel={endDragged}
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
            onPointerDown={() => { setSelectedItemId(null); }}
          >
            <div aria-hidden="true" className="absolute inset-0 opacity-35" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.13) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.13) 1px, transparent 1px)', backgroundSize: '8.333% 11.111%' }} />
            <SceneLayersOverlay containers={containers} />
            {containers.filter((container) => container.visible !== false).map((container) => (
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
            <div className="absolute left-2 bottom-2 text-[9px] font-mono text-white/85 bg-black/55 rounded px-1.5 py-1">WALL • 16:9 • output preview</div>
          </div>
        </section>

        <aside className="bg-[#20232d] p-3 overflow-y-auto space-y-4">
          <section className="space-y-2">
            <div className="text-[10px] uppercase font-mono tracking-[.18em] text-[#98a0b3]">{selectedItem ? 'Selected prop' : selectedContainer ? 'Selected container' : 'Inspector'}</div>
            {selectedItem && selectedContainer ? (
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
