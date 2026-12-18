import React, { useEffect, useRef, useState } from 'react';
import type {
  SceneContainer,
  SceneInkNote,
  SceneInkStroke,
  SceneItem,
  SceneMapping,
  SceneMappingSurface,
} from '@shared/types';
import { computeCssMatrix3d } from '@shared/homography';

interface SceneLayersOverlayProps {
  containers?: SceneContainer[];
  mapping?: SceneMapping;
}

function clampPercent(value: number | undefined, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value!));
}

/** A lightweight, self-contained flame so an authored campfire never needs a copyrighted asset. */
const Campfire: React.FC = () => (
  <div className="scene-fire" aria-label="Campfire effect">
    <span className="scene-fire-log scene-fire-log-a" />
    <span className="scene-fire-log scene-fire-log-b" />
    <span className="scene-fire-flame scene-fire-flame-outer" />
    <span className="scene-fire-flame scene-fire-flame-mid" />
    <span className="scene-fire-flame scene-fire-flame-core" />
    <span className="scene-fire-spark scene-fire-spark-a" />
    <span className="scene-fire-spark scene-fire-spark-b" />
  </div>
);

const SceneItemView: React.FC<{ item: SceneItem }> = ({ item }) => {
  if (item.visible === false) return null;
  const rotation = Number.isFinite(item.rotationDeg) ? item.rotationDeg : 0;
  const opacity = clampPercent(item.opacity, 1);
  const style: React.CSSProperties = {
    left: `${clampPercent(item.x, 0.5) * 100}%`,
    top: `${clampPercent(item.y, 0.5) * 100}%`,
    width: `${Math.max(0.02, clampPercent(item.width, 0.18)) * 100}%`,
    height: `${Math.max(0.02, clampPercent(item.height, 0.18)) * 100}%`,
    opacity,
    transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
  };
  return (
    <div className="absolute pointer-events-none" style={style}>
      {item.kind === 'fire' && <Campfire />}
      {item.kind === 'image' && item.src && <img src={item.src} alt={item.label} className="w-full h-full object-contain" draggable={false} />}
      {item.kind === 'video' && item.src && <video src={item.src} className="w-full h-full object-contain" autoPlay loop muted playsInline />}
      {item.kind === 'text' && <div className="w-full h-full flex items-center justify-center text-center font-display font-extrabold text-white leading-tight whitespace-pre-wrap drop-shadow-[0_3px_4px_rgba(0,0,0,0.9)]" style={{ fontSize: 'clamp(13px, 2.4vw, 54px)' }}>{item.text || item.label}</div>}
    </div>
  );
};

/** Renders a container collection in one unwarped normalized composition. */
const SceneContainersContent: React.FC<{ containers: SceneContainer[] }> = ({ containers }) => (
  <>
    {containers.filter((container) => container.target === 'wall' && container.visible !== false).map((container) => {
      const style: React.CSSProperties = {
        left: `${clampPercent(container.x, 0.5) * 100}%`, top: `${clampPercent(container.y, 0.5) * 100}%`,
        width: `${Math.max(0.04, clampPercent(container.width, 1)) * 100}%`, height: `${Math.max(0.04, clampPercent(container.height, 1)) * 100}%`, transform: 'translate(-50%, -50%)',
      };
      return <div key={container.id} className="absolute overflow-visible" style={style}>{container.items.map((item) => <SceneItemView key={item.id} item={item} />)}</div>;
    })}
  </>
);

/** Maps a composition to an arbitrary 4-corner surface with a CSS projective matrix. */
const PerspectiveSurface: React.FC<{ surface: SceneMappingSurface; containers: SceneContainer[] }> = ({ surface, containers }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const update = () => setSize({ width: host.clientWidth, height: host.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);
  if (surface.visible === false) return null;
  const transform = size.width > 0 && size.height > 0 ? computeCssMatrix3d(size.width, size.height, surface.corners) : undefined;
  return (
    <div ref={hostRef} className="absolute inset-0 overflow-visible">
      <div className="absolute left-0 top-0 overflow-visible" style={{ width: size.width || '100%', height: size.height || '100%', transform, transformOrigin: '0 0' }}>
        <SceneContainersContent containers={containers} />
      </div>
    </div>
  );
};

const SceneInkOverlay: React.FC<{ strokes: SceneInkStroke[]; notes: SceneInkNote[] }> = ({ strokes, notes }) => {
  if (strokes.length === 0 && notes.length === 0) return null;
  return (
    <svg className="absolute inset-0 w-full h-full" viewBox="0 0 1 1" preserveAspectRatio="none" aria-label="Scene annotations">
      {strokes.map((stroke) => <polyline key={stroke.id} points={stroke.points.map((point) => `${point.x},${point.y}`).join(' ')} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
      {notes.map((note) => <text key={note.id} x={note.x} y={note.y} fill={note.color} fontSize={note.size} fontWeight="700" fontFamily="IBM Plex Sans Thai, Noto Sans Thai, system-ui, sans-serif" paintOrder="stroke" stroke="rgba(0,0,0,.75)" strokeWidth="0.006">{note.text}</text>)}
    </svg>
  );
};

/** Renders direct containers, 4-corner surfaces, and one shared drawing canvas on Wall/preview. */
export const SceneLayersOverlay: React.FC<SceneLayersOverlayProps> = ({ containers = [], mapping }) => {
  const surfaces = mapping?.surfaces ?? [];
  const mappedIds = new Set(surfaces.flatMap((surface) => surface.containerIds));
  const directContainers = containers.filter((container) => !mappedIds.has(container.id));
  return (
    <div className="absolute inset-0 z-[8] pointer-events-none overflow-hidden">
      <SceneContainersContent containers={directContainers} />
      {surfaces.map((surface) => <PerspectiveSurface key={surface.id} surface={surface} containers={containers.filter((container) => surface.containerIds.includes(container.id))} />)}
      <SceneInkOverlay strokes={mapping?.strokes ?? []} notes={mapping?.notes ?? []} />
    </div>
  );
};
