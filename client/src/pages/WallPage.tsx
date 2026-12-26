import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Maximize, Radio, Volume2, VolumeX } from 'lucide-react';
import type { ScenePreview } from '@shared/types';
import { useShowSocket } from '../lib/socket';
import { stageAudio } from '../lib/audioEngine';
import { WarpContainer } from '../components/WarpContainer';
import { DamageFlashLayer } from '../components/DamageFlashLayer';
import { WallStageView } from '../components/WallStageView';
import { SceneLayersOverlay } from '../components/SceneLayersOverlay';
import { SurfaceGuides } from '../components/MappingEditor';

export const WallPage: React.FC = () => {
  const { socket, connected, state, lastSfx, lastWallFishEffect } = useShowSocket('wall');
  const [scenePreview, setScenePreview] = useState<ScenePreview | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [fishToast, setFishToast] = useState<{ count: number; id: number } | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastSfxTsRef = useRef<number>(0);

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

  // Unsaved Scene Builder edits, so mapping can be aligned by eye on the real object
  useEffect(() => {
    const clear = () => setScenePreview(null);
    socket.on('scene:preview', setScenePreview);
    socket.on('disconnect', clear);
    return () => {
      socket.off('scene:preview', setScenePreview);
      socket.off('disconnect', clear);
    };
  }, [socket]);

  useEffect(() => {
    const url = state?.network.activeVoteUrl;
    if (!url) return;
    void QRCode.toDataURL(url, {
      width: 400,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    }).then(setQrDataUrl);
  }, [state?.network.activeVoteUrl]);

  useEffect(() => {
    if (!state) return;
    const isAudioOwner = state.audioTarget === 'wall';
    stageAudio.setVolume(state.masterVolume, !isAudioOwner);
    if (isAudioOwner) {
      stageAudio.setBgm(state.currentCue.audio.bgmSrc);
    } else {
      stageAudio.setBgm('');
    }
  }, [state?.audioTarget, state?.masterVolume, state?.currentCue.audio.bgmSrc]);

  useEffect(() => {
    if (!state || !lastSfx || lastSfx.timestamp === lastSfxTsRef.current) return;
    lastSfxTsRef.current = lastSfx.timestamp;
    if (state.audioTarget === 'wall') {
      stageAudio.playSfx(lastSfx.sfx);
    }
  }, [lastSfx, state?.audioTarget]);

  useEffect(() => {
    if (!lastWallFishEffect) return;
    setFishToast({ count: lastWallFishEffect.count, id: lastWallFishEffect.timestamp });
    const t = window.setTimeout(() => setFishToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [lastWallFishEffect]);

  const handleUnlockAudio = () => {
    stageAudio.unlock();
    setAudioUnlocked(true);
  };

  const toggleFullscreen = () => {
    handleUnlockAudio();
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => {});
    } else {
      void document.exitFullscreen().catch(() => {});
    }
  };

  if (!state) {
    return (
      <div className="w-screen h-screen bg-[#f1f5f9] flex flex-col items-center justify-center text-slate-700 gap-3">
        <Radio className="w-8 h-8 text-sky-600 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
        <span className="font-display tracking-widest uppercase text-sm font-bold">
          Connecting to Stage Server (Wall Projector)...
        </span>
      </div>
    );
  }

  const liveCue =
    scenePreview?.cueId === state.currentCue.id
      ? { ...state.currentCue, sceneContainers: scenePreview.containers, sceneMapping: scenePreview.mapping }
      : state.currentCue;

  return (
    <div onClick={handleUnlockAudio} onDoubleClick={toggleFullscreen}>
      <WarpContainer
        warp={state.calibration.wallWarp}
        label="WALL PROJECTOR"
        blackout={state.blackout}
        transition={state.lastTransition}
        overlay={<DamageFlashLayer className="z-[45]" />}
      >
        {scenePreview?.align ? (
          <div className="relative w-full h-full bg-black">
            <SceneLayersOverlay
              containers={scenePreview.containers}
              mapping={scenePreview.mapping}
              testPattern={scenePreview.testPattern}
              showEmptyFrames
            />
            <SurfaceGuides
              surfaces={scenePreview.mapping.surfaces}
              selectedId={scenePreview.selectedSurfaceId}
              strokePx={3}
            />
          </div>
        ) : (
          <WallStageView
            cue={liveCue}
            state={state}
            qrDataUrl={qrDataUrl}
            variant="program"
            fishToast={fishToast}
          />
        )}

        {/* Auto-hiding Floating Projector Controls */}
        <div
          className={`fixed bottom-4 right-4 z-50 flex items-center gap-2 transition-opacity duration-300 ${
            showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="bg-white/90 border border-slate-300 text-xs font-mono font-bold px-3 py-2 rounded-lg text-slate-800 flex items-center gap-2 shadow-md backdrop-blur-md">
            <span
              className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-red-500'}`}
            />
            WALL OUTPUT
          </div>
          {!audioUnlocked && state.audioTarget === 'wall' && (
            <button
              onClick={handleUnlockAudio}
              className="bg-amber-500 hover:bg-amber-400 text-white font-bold text-xs px-3.5 py-2 rounded-lg flex items-center gap-1.5 shadow-md transition-colors"
            >
              <Volume2 className="w-4 h-4" aria-hidden="true" /> Enable Audio
            </button>
          )}
          {state.audioTarget !== 'wall' && (
            <div className="bg-white/90 border border-slate-300 text-xs px-3 py-2 rounded-lg text-slate-700 flex items-center gap-1.5 shadow-md">
              <VolumeX className="w-3.5 h-3.5" aria-hidden="true" /> Audio: {state.audioTarget}
            </div>
          )}
          <button
            onClick={toggleFullscreen}
            aria-label="Toggle Fullscreen Wall Projector"
            className="bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs px-3.5 py-2 rounded-lg flex items-center gap-1.5 shadow-md transition-colors"
          >
            <Maximize className="w-4 h-4" aria-hidden="true" /> Fullscreen
          </button>
        </div>
      </WarpContainer>
    </div>
  );
};
