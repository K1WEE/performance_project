import React, { useEffect, useRef, useState } from 'react';
import { Fish } from 'lucide-react';
import type {
  ActiveTransitionEvent,
  FishClickEvent,
  FishSnapshot,
  Point,
  SceneCue,
  ShowRuntimeState,
  TrackingPointer,
} from '@shared/types';
import { FollowObjectsLayer } from './FollowObjectsLayer';
import { CampfireLayer } from './CampfireLayer';
import { normalizeCampfireConfig } from '@shared/campfire';
import { normalizeAdBreakConfig } from '@shared/adBreak';
import { AdBreakLayer } from './AdBreakLayer';
import { normalizeWhackMoleConfig } from '@shared/whackMole';
import { WhackMoleLayer } from './WhackMoleLayer';
import { getSocket } from '../lib/socket';
import { FloorRiverCanvas } from './FloorRiverCanvas';
import { DamageFlashLayer } from './DamageFlashLayer';
import { WallStageView } from './WallStageView';

export type MonitorFeed = 'wall' | 'floor' | 'dual';

interface StageMonitorPreviewProps {
  cue: SceneCue;
  state: ShowRuntimeState;
  feed: MonitorFeed;
  /** 'program' shows live blackout, live vote progress, live transition fx & allows Floor click override */
  variant: 'preview' | 'program';
  qrDataUrl?: string;
  transition?: ActiveTransitionEvent | null;
  syncedFish?: { fish: FishSnapshot[]; timestamp: number } | null;
  floorPointers?: TrackingPointer[];
  manualPointer?: Point | null;
  onManualFloorPointer?: (pt: Point) => void;
  onManualFloorLeave?: () => void;
  /** Operator fish click (catch / miss) to mirror on the program floor feed */
  fishClickEvent?: FishClickEvent | null;
}

const VIRTUAL_W = 1280;
const VIRTUAL_H = 720;

/**
 * Renders the exact WallStageView at 1280×720 and scales it smoothly to fit the monitor container,
 * guaranteeing 1:1 visual parity with the live /wall projector output.
 */
export const ScaledWallMonitor: React.FC<{
  cue: SceneCue;
  state: ShowRuntimeState;
  variant: 'preview' | 'program';
  qrDataUrl: string;
  sceneOverlay?: React.ReactNode;
  bare?: boolean;
}> = ({ cue, state, variant, qrDataUrl, sceneOverlay, bare }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.35);
  // Live ad break: the Operator can click a falling object to count it as caught
  const adClickable = variant === 'program' && cue.mode === 'adbreak';

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setScale(Math.min(w / VIRTUAL_W, h / VIRTUAL_H));
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={hostRef}
      className="relative w-full h-full overflow-hidden bg-black flex items-center justify-center"
    >
      <div
        style={{
          width: VIRTUAL_W * scale,
          height: VIRTUAL_H * scale,
        }}
        className="relative overflow-hidden shrink-0"
      >
        <div
          style={{
            width: VIRTUAL_W,
            height: VIRTUAL_H,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
          className={adClickable ? '' : 'pointer-events-none'}
        >
          <WallStageView
            cue={cue}
            state={state}
            qrDataUrl={qrDataUrl}
            variant={variant}
            adClickToCatch={adClickable}
            sceneOverlay={sceneOverlay}
            bare={bare}
          />
          {variant === 'program' && <DamageFlashLayer paintWidth={800} className="z-[45]" />}
        </div>
      </div>
    </div>
  );
};

const FloorMiniPreview: React.FC<{
  cue: SceneCue;
  state: ShowRuntimeState;
  variant: 'preview' | 'program';
  syncedFish?: { fish: FishSnapshot[]; timestamp: number } | null;
  floorPointers?: TrackingPointer[];
  manualPointer?: Point | null;
  onManualFloorPointer?: (pt: Point) => void;
  onManualFloorLeave?: () => void;
  fishClickEvent?: FishClickEvent | null;
}> = ({
  cue,
  state,
  variant,
  syncedFish = null,
  floorPointers = [],
  manualPointer,
  onManualFloorPointer,
  onManualFloorLeave,
  fishClickEvent = null,
}) => {
  const interactive = variant === 'program' && Boolean(onManualFloorPointer);
  const followConfig =
    cue.mode === 'follow' && cue.followConfig?.display === 'floor' ? cue.followConfig : null;
  const campfireConfig = cue.mode === 'campfire' ? normalizeCampfireConfig(cue.campfireConfig) : null;
  const adBreakConfig = cue.mode === 'adbreak' ? normalizeAdBreakConfig(cue.adBreakConfig) : null;

  const emitPoint = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onManualFloorPointer) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onManualFloorPointer({ x, y });
  };

  return (
    <div
      onMouseDown={interactive ? emitPoint : undefined}
      onMouseMove={
        interactive
          ? (e) => {
              if (e.buttons === 1) emitPoint(e);
            }
          : undefined
      }
      onMouseLeave={interactive ? onManualFloorLeave : undefined}
      className={`relative w-full h-full overflow-hidden bg-[#161b22] select-none ${
        interactive ? 'cursor-crosshair' : ''
      }`}
    >
      <FloorRiverCanvas
        floorSettings={cue.floorSettings}
        layout={state.calibration.floorRiverLayout}
        pointers={variant === 'program' ? floorPointers : []}
        previewOnly
        syncedFish={variant === 'program' ? syncedFish : null}
        fishClickEvent={variant === 'program' ? fishClickEvent : null}
      />

      {followConfig && (
        <FollowObjectsLayer
          cueId={cue.id}
          config={followConfig}
          visibility={variant === 'program' ? state.followVisibility : {}}
          showPeople={variant === 'program'}
          className="z-10"
        />
      )}

      {campfireConfig?.display === 'floor' && (
        <CampfireLayer
          config={campfireConfig}
          runtime={variant === 'program' && state.campfire?.cueId === cue.id ? state.campfire : null}
          className="z-10"
        />
      )}

      {adBreakConfig?.display === 'floor' && (
        <AdBreakLayer
          config={adBreakConfig}
          runtime={variant === 'program' && state.adBreak?.cueId === cue.id ? state.adBreak : null}
          clickToCatch={variant === 'program'}
          className="z-[15]"
        />
      )}

      {cue.mode === 'whackmole' && (
        <WhackMoleLayer
          config={normalizeWhackMoleConfig(cue.whackMoleConfig)}
          runtime={variant === 'program' && state.whackMole?.cueId === cue.id ? state.whackMole : null}
          onHole={interactive ? (hole) => getSocket().emit('mole:whack', { hole }) : undefined}
          className="z-[15]"
        />
      )}

      {cue.floorSettings.fishingActive && (
        <div className="pointer-events-none absolute top-2 right-2 z-20 bg-amber-500/90 text-slate-950 text-[8.5px] font-mono font-extrabold px-2 py-0.5 rounded-full flex items-center gap-1 shadow">
          <Fish className="w-3 h-3" aria-hidden="true" />
          FISHING • {state.fishCaughtCount}
        </div>
      )}

      {interactive && manualPointer && (
        <div
          style={{
            left: `${manualPointer.x * 100}%`,
            top: `${manualPointer.y * 100}%`,
          }}
          className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border-2 border-amber-400 bg-amber-400/25 shadow-[0_0_10px_rgba(251,191,36,0.7)]"
        />
      )}

      <div className="pointer-events-none absolute bottom-1.5 right-2 z-20 text-[8.5px] font-mono text-slate-200/90 bg-black/60 px-1.5 py-0.5 rounded">
        {!interactive ? 'FLOOR PREVIEW' : cue.mode === 'whackmole' ? 'คลิกที่ตุ่นเพื่อทุบ' : 'คลิก/ลากบนปลาเพื่อจับ'}
      </div>
    </div>
  );
};

export const StageMonitorPreview: React.FC<StageMonitorPreviewProps> = ({
  cue,
  state,
  feed,
  variant,
  qrDataUrl = '',
  transition = null,
  syncedFish = null,
  floorPointers = [],
  manualPointer,
  onManualFloorPointer,
  onManualFloorLeave,
  fishClickEvent = null,
}) => {
  const [activeFx, setActiveFx] = useState<ActiveTransitionEvent | null>(null);
  const lastSeqRef = useRef<number>(transition?.seq ?? 0);

  useEffect(() => {
    if (variant !== 'program' || !transition || transition.seq === lastSeqRef.current) return;
    lastSeqRef.current = transition.seq;
    if (transition.type === 'cut' || transition.durationMs <= 0) {
      setActiveFx(null);
      return;
    }
    setActiveFx(transition);
    const timer = window.setTimeout(() => {
      setActiveFx((curr) => (curr?.seq === transition.seq ? null : curr));
    }, transition.durationMs + 40);
    return () => window.clearTimeout(timer);
  }, [variant, transition?.seq]);

  const content =
    feed === 'wall' ? (
      <ScaledWallMonitor cue={cue} state={state} variant={variant} qrDataUrl={qrDataUrl} />
    ) : feed === 'floor' ? (
      <FloorMiniPreview
        cue={cue}
        state={state}
        variant={variant}
        syncedFish={syncedFish}
        floorPointers={floorPointers}
        manualPointer={manualPointer}
        onManualFloorPointer={onManualFloorPointer}
        onManualFloorLeave={onManualFloorLeave}
        fishClickEvent={fishClickEvent}
      />
    ) : (
      <div className="w-full h-full grid grid-cols-2 gap-0.5 bg-[#0e1015]">
        <div className="relative overflow-hidden">
          <ScaledWallMonitor cue={cue} state={state} variant={variant} qrDataUrl={qrDataUrl} />
          <span className="pointer-events-none absolute bottom-1 left-1 text-[8px] font-mono font-bold bg-black/70 text-amber-300 px-1.5 py-0.5 rounded">
            WALL
          </span>
        </div>
        <div className="relative overflow-hidden">
          <FloorMiniPreview
            cue={cue}
            state={state}
            variant={variant}
            syncedFish={syncedFish}
            floorPointers={floorPointers}
            manualPointer={manualPointer}
            onManualFloorPointer={onManualFloorPointer}
            onManualFloorLeave={onManualFloorLeave}
            fishClickEvent={fishClickEvent}
          />
          <span className="pointer-events-none absolute bottom-1 left-1 text-[8px] font-mono font-bold bg-black/70 text-emerald-300 px-1.5 py-0.5 rounded">
            FLOOR
          </span>
        </div>
      </div>
    );

  return (
    <div className="relative w-full h-full bg-black overflow-hidden">
      <div
        key={activeFx?.type === 'fade' ? `mon-fade-${activeFx.seq}` : 'mon-body'}
        className="w-full h-full"
        style={
          activeFx?.type === 'fade'
            ? { animation: `stageFadeIn ${activeFx.durationMs}ms ease-out forwards` }
            : undefined
        }
      >
        {content}
      </div>

      {/* Transition Fade-to-Black mirror on Program monitor */}
      {variant === 'program' && activeFx?.type === 'fade_to_black' && (
        <div
          key={`mon-ftb-${activeFx.seq}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-40 bg-black"
          style={{ animation: `stageFadeToBlack ${activeFx.durationMs}ms ease-in-out forwards` }}
        />
      )}

      {/* Program Blackout indicator */}
      {variant === 'program' && state.blackout && (
        <div className="absolute inset-0 z-50 bg-black/95 flex flex-col items-center justify-center gap-1 text-red-400">
          <span className="font-mono text-xs font-extrabold tracking-[0.25em] px-2.5 py-1 rounded border border-red-500/60 bg-red-950/60">
            BLACKOUT ACTIVE
          </span>
          <span className="text-[10px] text-slate-400">Wall & Floor projectors muted to black</span>
        </div>
      )}
    </div>
  );
};
