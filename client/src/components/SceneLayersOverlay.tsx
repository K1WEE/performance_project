import React from 'react';
import type { SceneContainer, SceneItem } from '@shared/types';

interface SceneLayersOverlayProps {
  containers?: SceneContainer[];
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
      {item.kind === 'image' && item.src && (
        <img src={item.src} alt={item.label} className="w-full h-full object-contain" draggable={false} />
      )}
      {item.kind === 'video' && item.src && (
        <video src={item.src} className="w-full h-full object-contain" autoPlay loop muted playsInline />
      )}
      {item.kind === 'text' && (
        <div className="w-full h-full flex items-center justify-center text-center font-display font-extrabold text-white leading-tight whitespace-pre-wrap drop-shadow-[0_3px_4px_rgba(0,0,0,0.9)]" style={{ fontSize: 'clamp(13px, 2.4vw, 54px)' }}>
          {item.text || item.label}
        </div>
      )}
    </div>
  );
};

/** Renders Scene Builder containers on the real wall projector and OBS previews. */
export const SceneLayersOverlay: React.FC<SceneLayersOverlayProps> = ({ containers = [] }) => (
  <div className="absolute inset-0 z-[8] pointer-events-none overflow-hidden">
    {containers
      .filter((container) => container.target === 'wall' && container.visible !== false)
      .map((container) => {
        const style: React.CSSProperties = {
          left: `${clampPercent(container.x, 0.5) * 100}%`,
          top: `${clampPercent(container.y, 0.5) * 100}%`,
          width: `${Math.max(0.04, clampPercent(container.width, 1)) * 100}%`,
          height: `${Math.max(0.04, clampPercent(container.height, 1)) * 100}%`,
          transform: 'translate(-50%, -50%)',
        };
        return (
          <div key={container.id} className="absolute overflow-visible" style={style}>
            {container.items.map((item) => (
              <SceneItemView key={item.id} item={item} />
            ))}
          </div>
        );
      })}
  </div>
);
