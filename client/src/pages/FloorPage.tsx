import React, { useEffect, useRef, useState } from 'react';
import { Fish, Maximize, Radio } from 'lucide-react';
import { useShowSocket } from '../lib/socket';
import { WarpContainer } from '../components/WarpContainer';
import { FloorRiverCanvas } from '../components/FloorRiverCanvas';
import { FollowObjectsLayer } from '../components/FollowObjectsLayer';
import { CampfireLayer } from '../components/CampfireLayer';
import { normalizeCampfireConfig } from '@shared/campfire';
import { normalizeAdBreakConfig } from '@shared/adBreak';
import { AdBreakLayer } from '../components/AdBreakLayer';
import { normalizeWhackMoleConfig } from '@shared/whackMole';
import { WhackMoleLayer } from '../components/WhackMoleLayer';

export const FloorPage: React.FC = () => {
  const { socket, connected, state, floorPointers, lastForceCatch, lastFishClick } = useShowSocket('floor');
  const [showControls, setShowControls] = useState(true);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onMove = () => {
      setShowControls(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = window.setTimeout(() => setShowControls(false), 3000);
    };
    window.addEventListener('mousemove', onMove);
    onMove();
    return () => {
      window.removeEventListener('mousemove', onMove);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => {});
    } else {
      void document.exitFullscreen().catch(() => {});
    }
  };

  if (!state) {
    return (
      <div className="w-screen h-screen bg-[#f1f5f9] flex flex-col items-center justify-center text-slate-700 gap-3">
        <Radio className="w-8 h-8 text-emerald-600 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
        <span className="font-display tracking-widest uppercase text-sm font-bold">
          Connecting to Stage Server (Floor Projector)...
        </span>
      </div>
    );
  }

  const activePointers =
    Date.now() - floorPointers.timestamp < 500 ? floorPointers.pointers : [];

  return (
    <div onDoubleClick={toggleFullscreen}>
      <WarpContainer
        warp={state.calibration.floorWarp}
        label="FLOOR PROJECTOR"
        blackout={state.blackout}
        transition={state.lastTransition}
      >
        <FloorRiverCanvas
          floorSettings={state.currentCue.floorSettings}
          layout={state.calibration.floorRiverLayout}
          pointers={activePointers}
          forceCatchEvent={lastForceCatch}
          fishClickEvent={lastFishClick}
          onFishCaught={(payload) => {
            socket.emit('floor:fishCaught', payload);
          }}
          onFishState={(fish) => {
            socket.volatile.emit('floor:fishState', { fish });
          }}
        />

        {state.currentCue.mode === 'follow' && state.currentCue.followConfig?.display === 'floor' && (
          <FollowObjectsLayer
            cueId={state.currentCue.id}
            config={state.currentCue.followConfig}
            visibility={state.followVisibility}
            className="z-10"
          />
        )}

        {state.currentCue.mode === 'campfire' &&
          normalizeCampfireConfig(state.currentCue.campfireConfig).display === 'floor' && (
            <CampfireLayer
              config={normalizeCampfireConfig(state.currentCue.campfireConfig)}
              runtime={state.campfire?.cueId === state.currentCue.id ? state.campfire : null}
              className="z-10"
            />
          )}

        {state.currentCue.mode === 'adbreak' &&
          normalizeAdBreakConfig(state.currentCue.adBreakConfig).display === 'floor' && (
            <AdBreakLayer
              config={normalizeAdBreakConfig(state.currentCue.adBreakConfig)}
              runtime={state.adBreak?.cueId === state.currentCue.id ? state.adBreak : null}
              className="z-[15]"
            />
          )}

        {state.currentCue.mode === 'whackmole' && (
          <WhackMoleLayer
            config={normalizeWhackMoleConfig(state.currentCue.whackMoleConfig)}
            runtime={state.whackMole?.cueId === state.currentCue.id ? state.whackMole : null}
            className="z-[15]"
          />
        )}

        {/* Daylight Tactical Fishing Active HUD Pill */}
        {state.currentCue.floorSettings.fishingActive && (
          <div className="pointer-events-none absolute top-6 right-6 z-20 hud-panel hud-panel-amber rounded-full px-5 py-2.5 flex items-center gap-2.5 text-amber-900 font-display font-bold text-sm tracking-[0.16em] uppercase">
            <Fish className="w-4 h-4 text-amber-600" aria-hidden="true" />
            <span>FISHING MODE ACTIVE</span>
            <span className="text-amber-700 font-mono tabular-nums">
              • CAUGHT: {state.fishCaughtCount}
            </span>
          </div>
        )}

        {/* Auto-hiding Controls */}
        <div
          className={`fixed bottom-4 right-4 z-50 flex items-center gap-2 transition-opacity duration-300 ${
            showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="bg-white/90 border border-slate-300 text-xs font-mono font-bold px-3 py-2 rounded-lg text-slate-800 flex items-center gap-2 shadow-md backdrop-blur-md">
            <span
              className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-red-500'}`}
            />
            FLOOR OUTPUT
          </div>
          <button
            onClick={toggleFullscreen}
            aria-label="Toggle Fullscreen Floor Projector"
            className="bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs px-3.5 py-2 rounded-lg flex items-center gap-1.5 shadow-md transition-colors"
          >
            <Maximize className="w-4 h-4" aria-hidden="true" /> Fullscreen
          </button>
        </div>
      </WarpContainer>
    </div>
  );
};
