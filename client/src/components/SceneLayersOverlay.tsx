import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  SceneContainer,
  SceneInkNote,
  SceneInkStroke,
  SceneItem,
  SceneMapping,
  SceneMappingSurface,
  SceneMask,
} from '@shared/types';
import { computeCssMatrix3d } from '@shared/homography';
import { isEmptyFrame, tessellateSurface } from '@shared/surfaceMapping';
import { drawMesh, releaseMeshSource } from '../lib/meshRenderer';

interface SceneLayersOverlayProps {
  containers?: SceneContainer[];
  mapping?: SceneMapping;
  /** Thumbnails: show videos as a still first frame */
  still?: boolean;
  /** Replace the content of every surface with an alignment grid */
  testPattern?: boolean;
  /** Show empty frames as a grid (editing views only) */
  showEmptyFrames?: boolean;
}

interface Size {
  width: number;
  height: number;
}

/** Layout size, unaffected by CSS transforms on a parent (projector warp, scaled monitors). */
function useLayoutSize(ref: React.RefObject<HTMLElement>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const update = () => setSize({ width: host.clientWidth, height: host.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** Places children in the perspective of a surface; percentages inside refer to the whole wall. */
export const SurfaceSpace: React.FC<{ corners: SceneMappingSurface['corners']; children: React.ReactNode }> = ({ corners, children }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const size = useLayoutSize(hostRef);
  return (
    <div ref={hostRef} className="absolute inset-0 pointer-events-none">
      {size.width > 0 && (
        <div className="absolute left-0 top-0 pointer-events-none [&>*]:pointer-events-auto" style={{ ...size, transform: computeCssMatrix3d(size.width, size.height, corners), transformOrigin: '0 0' }}>
          {children}
        </div>
      )}
    </div>
  );
};

const svgUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

const TEST_PATTERN_SRC = svgUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">` +
    `<rect width="1024" height="1024" fill="#062a3a"/>` +
    `<path d="${Array.from({ length: 9 }, (_, i) => `M${i * 128} 0V1024M0 ${i * 128}H1024`).join('')}" stroke="#67e8f9" stroke-width="5"/>` +
    `<path d="M0 0L1024 1024M1024 0L0 1024" stroke="#facc15" stroke-width="4"/>` +
    `<circle cx="512" cy="512" r="384" fill="none" stroke="#fff" stroke-width="6"/>` +
    `<rect x="7" y="7" width="1010" height="1010" fill="none" stroke="#f43f5e" stroke-width="14"/>` +
    `<text x="40" y="110" font-family="Arial" font-weight="700" font-size="84" fill="#fff">TL</text></svg>`
);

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

const SceneItemView: React.FC<{ item: SceneItem; still?: boolean }> = ({ item, still = false }) => {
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
      {item.kind === 'video' && item.src && <video src={item.src} className="w-full h-full object-contain" autoPlay={!still} loop muted playsInline />}
      {item.kind === 'text' && <div className="w-full h-full flex items-center justify-center text-center font-display font-extrabold text-white leading-tight whitespace-pre-wrap drop-shadow-[0_3px_4px_rgba(0,0,0,0.9)]" style={{ fontSize: 'clamp(13px, 2.4vw, 54px)' }}>{item.text || item.label}</div>}
    </div>
  );
};

/** Renders a container collection in one unwarped normalized composition. */
const SceneContainersContent: React.FC<{ containers: SceneContainer[]; still?: boolean }> = ({ containers, still }) => (
  <>
    {containers.filter((container) => container.target === 'wall' && container.visible !== false).map((container) => {
      const style: React.CSSProperties = {
        left: `${clampPercent(container.x, 0.5) * 100}%`, top: `${clampPercent(container.y, 0.5) * 100}%`,
        width: `${Math.max(0.04, clampPercent(container.width, 1)) * 100}%`, height: `${Math.max(0.04, clampPercent(container.height, 1)) * 100}%`, transform: 'translate(-50%, -50%)',
      };
      return <div key={container.id} className="absolute overflow-visible" style={style}>{container.items.map((item) => <SceneItemView key={item.id} item={item} still={still} />)}</div>;
    })}
  </>
);

/** Image or video drawn through a bendable mesh. */
const MeshMedia: React.FC<{ surface: SceneMappingSurface; src: string; isVideo: boolean; size: Size; still?: boolean }> = ({
  surface,
  src,
  isVideo,
  size,
  still = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [source, setSource] = useState<HTMLImageElement | HTMLVideoElement | null>(null);
  const geometry = useMemo(() => tessellateSurface(surface), [surface.corners, surface.mesh]);
  const scale = still ? 1 : Math.min(2, window.devicePixelRatio || 1);
  const width = Math.round(size.width * scale);
  const height = Math.round(size.height * scale);

  useEffect(() => {
    let cancelled = false;
    let media: HTMLImageElement | HTMLVideoElement;
    const ready = () => {
      if (!cancelled) setSource(media);
    };
    if (isVideo) {
      const video = document.createElement('video');
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.addEventListener('loadeddata', ready, { once: true });
      video.src = src;
      if (!still) void video.play().catch(() => {});
      media = video;
    } else {
      const image = new Image();
      image.addEventListener('load', ready, { once: true });
      image.src = src;
      media = image;
    }
    return () => {
      cancelled = true;
      setSource(null);
      releaseMeshSource(media);
      if (media instanceof HTMLVideoElement) {
        media.pause();
        media.removeAttribute('src');
        media.load();
      }
    };
  }, [src, isVideo, still]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !source || width === 0 || height === 0) return;
    // Setting the size clears the canvas, so only do it when it really changes.
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    drawMesh(canvas, source, geometry);
    if (!(source instanceof HTMLVideoElement) || still) return;
    let frame = 0;
    let lastTime = source.currentTime;
    const tick = () => {
      if (source.readyState >= 2 && source.currentTime !== lastTime) {
        lastTime = source.currentTime;
        drawMesh(canvas, source, geometry);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [source, geometry, width, height, still]);

  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />;
};

/** CSS mask cutting everything outside (or inside, when inverted) the polygon. */
function maskStyle(mask: SceneMask | undefined, { width, height }: Size): React.CSSProperties | undefined {
  if (!mask || mask.points.length < 3 || width === 0 || height === 0) return undefined;
  const polygon = `M${mask.points.map((p) => `${(p.x * width).toFixed(2)} ${(p.y * height).toFixed(2)}`).join('L')}Z`;
  const blur = Math.max(0, mask.feather) * height;
  // The outer box reaches past the frame so feathering an inverted mask does not fade the frame edge.
  const margin = Math.ceil(blur * 4 + Math.max(width, height));
  const outer = `M${-margin} ${-margin}H${width + margin}V${height + margin}H${-margin}Z`;
  const image = `url("${svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
      (blur > 0
        ? `<filter id="f" filterUnits="userSpaceOnUse" x="${-margin}" y="${-margin}" width="${width + margin * 2}" height="${height + margin * 2}"><feGaussianBlur stdDeviation="${(blur / 2).toFixed(2)}"/></filter>`
        : '') +
      `<path fill-rule="evenodd" d="${mask.invert ? outer : ''}${polygon}"${blur > 0 ? ' filter="url(#f)"' : ''}/></svg>`
  )}")`;
  return {
    maskImage: image,
    WebkitMaskImage: image,
    maskSize: '100% 100%',
    WebkitMaskSize: '100% 100%',
    maskRepeat: 'no-repeat',
    WebkitMaskRepeat: 'no-repeat',
  };
}

/** One projected surface: 4-corner warp, optional mesh for imported files, optional mask. */
const ProjectedSurface: React.FC<{
  surface: SceneMappingSurface;
  containers: SceneContainer[];
  size: Size;
  still?: boolean;
  testPattern?: boolean;
  showEmptyFrames?: boolean;
}> = ({ surface, containers, size, still, testPattern: testAll, showEmptyFrames }) => {
  const testPattern = testAll || (showEmptyFrames && isEmptyFrame(surface));
  const mask = useMemo(() => maskStyle(surface.mask, size), [surface.mask, size]);
  if (surface.visible === false || size.width === 0 || size.height === 0) return null;
  const src = testPattern ? TEST_PATTERN_SRC : surface.src;
  const isVideo = !testPattern && surface.mediaKind === 'video';
  const className = 'block w-full h-full object-fill max-w-none';
  return (
    <div className="absolute inset-0" style={{ opacity: testPattern ? 1 : clampPercent(surface.opacity, 1), ...mask }}>
      {src && surface.mesh && surface.containerIds.length === 0 ? (
        <MeshMedia surface={surface} src={src} isVideo={isVideo} size={size} still={still} />
      ) : (
        <div
          className="absolute left-0 top-0 overflow-visible"
          style={{
            width: size.width,
            height: size.height,
            transform: computeCssMatrix3d(size.width, size.height, surface.corners),
            transformOrigin: '0 0',
          }}
        >
          {src && isVideo ? (
            <video key={src} src={src} className={className} autoPlay={!still} loop muted playsInline />
          ) : src ? (
            <img src={src} alt="" className={className} draggable={false} />
          ) : (
            <SceneContainersContent containers={containers} still={still} />
          )}
        </div>
      )}
    </div>
  );
};

const SceneInkOverlay: React.FC<{ strokes: SceneInkStroke[]; notes: SceneInkNote[]; size: Size }> = ({ strokes, notes, size }) => {
  if (strokes.length === 0 && notes.length === 0) return null;
  return (
    <svg className="absolute inset-0 w-full h-full" viewBox="0 0 1 1" preserveAspectRatio="none" aria-label="Scene annotations">
      {/* A non-scaling stroke is measured in screen pixels, so the stored fraction becomes pixels here. */}
      {strokes.map((stroke) => <polyline key={stroke.id} points={stroke.points.map((point) => `${point.x},${point.y}`).join(' ')} fill="none" stroke={stroke.color} strokeWidth={stroke.width * size.height} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
      {notes.map((note) => <text key={note.id} x={note.x} y={note.y} fill={note.color} fontSize={note.size} fontWeight="700" fontFamily="IBM Plex Sans Thai, Noto Sans Thai, system-ui, sans-serif" paintOrder="stroke" stroke="rgba(0,0,0,.75)" strokeWidth="0.006">{note.text}</text>)}
    </svg>
  );
};

/** Renders direct containers, projected surfaces, and one shared drawing canvas on Wall/preview. */
export const SceneLayersOverlay: React.FC<SceneLayersOverlayProps> = ({ containers = [], mapping, still = false, testPattern = false, showEmptyFrames = false }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const size = useLayoutSize(hostRef);
  const surfaces = mapping?.surfaces ?? [];
  const mappedIds = new Set(surfaces.flatMap((surface) => surface.containerIds));
  const directContainers = containers.filter((container) => !mappedIds.has(container.id));
  return (
    <div ref={hostRef} className="absolute inset-0 z-[8] pointer-events-none overflow-hidden">
      <SceneContainersContent containers={directContainers} still={still} />
      {surfaces.map((surface) => (
        <ProjectedSurface
          key={surface.id}
          surface={surface}
          containers={containers.filter((container) => surface.containerIds.includes(container.id))}
          size={size}
          still={still}
          testPattern={testPattern}
          showEmptyFrames={showEmptyFrames}
        />
      ))}
      <SceneInkOverlay strokes={mapping?.strokes ?? []} notes={mapping?.notes ?? []} size={size} />
    </div>
  );
};
