import { useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import type {
  AdBreakRuntimeState,
  CampfireRuntimeState,
  FishClickEvent,
  FishSnapshot,
  ShowRuntimeState,
  SfxName,
  TrackingPointer,
  VoteRuntimeState,
  WhackMoleRuntimeState,
} from '@shared/types';
import { noteMoleRuntime } from './moleTracking';

export type ClientRole = 'operator' | 'wall' | 'floor' | 'voter';

let sharedSocket: Socket | null = null;

export function getSocket(): Socket {
  if (!sharedSocket) {
    sharedSocket = io(window.location.origin, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 500,
    });
  }
  return sharedSocket;
}

export function useShowSocket(role: ClientRole) {
  const [socket] = useState<Socket>(() => getSocket());
  const [connected, setConnected] = useState<boolean>(() => socket.connected);
  const [state, setState] = useState<ShowRuntimeState | null>(null);
  const [lastSfx, setLastSfx] = useState<{ sfx: SfxName; timestamp: number } | null>(null);
  const [floorPointers, setFloorPointers] = useState<{
    pointers: TrackingPointer[];
    triggerCatch: boolean;
    timestamp: number;
  }>({ pointers: [], triggerCatch: false, timestamp: 0 });
  const [lastForceCatch, setLastForceCatch] = useState<{
    x: number;
    y: number;
    timestamp: number;
  } | null>(null);
  const [lastWallFishEffect, setLastWallFishEffect] = useState<{
    x: number;
    y: number;
    count: number;
    timestamp: number;
  } | null>(null);
  const [lastFishClick, setLastFishClick] = useState<FishClickEvent | null>(null);
  const [syncedFish, setSyncedFish] = useState<{
    fish: FishSnapshot[];
    timestamp: number;
  }>({ fish: [], timestamp: 0 });

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      socket.emit('client:register', { role });
    };
    const onDisconnect = () => setConnected(false);

    const onStateSync = (nextState: ShowRuntimeState) => {
      if (nextState.whackMole) noteMoleRuntime(nextState.whackMole);
      setState(nextState);
    };

    const onVoteUpdate = (vote: VoteRuntimeState | null) => {
      setState((prev) => (prev ? { ...prev, vote } : prev));
    };

    const onCampfireUpdate = (campfire: CampfireRuntimeState | null) => {
      setState((prev) => (prev ? { ...prev, campfire } : prev));
    };

    const onAdUpdate = (adBreak: AdBreakRuntimeState | null) => {
      setState((prev) => (prev ? { ...prev, adBreak } : prev));
    };

    const onMoleUpdate = (whackMole: WhackMoleRuntimeState) => {
      noteMoleRuntime(whackMole);
      setState((prev) => (prev ? { ...prev, whackMole } : prev));
    };

    const onSfx = (payload: { sfx: SfxName; timestamp: number }) => {
      setLastSfx(payload);
    };

    const onFloorPointers = (payload: {
      pointers: TrackingPointer[];
      triggerCatch: boolean;
      timestamp: number;
    }) => {
      setFloorPointers(payload);
    };

    const onForceCatch = (payload: { x: number; y: number; timestamp: number }) => {
      setLastForceCatch(payload);
    };

    const onWallFishEffect = (payload: {
      x: number;
      y: number;
      count: number;
      timestamp: number;
    }) => {
      setLastWallFishEffect(payload);
    };

    const onFishClick = (payload: FishClickEvent) => {
      setLastFishClick(payload);
    };

    const onFishState = (payload: { fish: FishSnapshot[]; timestamp: number }) => {
      setSyncedFish(payload);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('state:sync', onStateSync);
    socket.on('vote:update', onVoteUpdate);
    socket.on('campfire:update', onCampfireUpdate);
    socket.on('ad:update', onAdUpdate);
    socket.on('mole:update', onMoleUpdate);
    socket.on('audio:sfx', onSfx);
    socket.on('floor:pointers', onFloorPointers);
    socket.on('floor:forceCatch', onForceCatch);
    socket.on('wall:fishCaughtEffect', onWallFishEffect);
    socket.on('floor:fishState', onFishState);
    socket.on('floor:fishClick', onFishClick);

    if (socket.connected) {
      socket.emit('client:register', { role });
    }

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('state:sync', onStateSync);
      socket.off('vote:update', onVoteUpdate);
      socket.off('campfire:update', onCampfireUpdate);
      socket.off('ad:update', onAdUpdate);
      socket.off('mole:update', onMoleUpdate);
      socket.off('audio:sfx', onSfx);
      socket.off('floor:pointers', onFloorPointers);
      socket.off('floor:forceCatch', onForceCatch);
      socket.off('wall:fishCaughtEffect', onWallFishEffect);
      socket.off('floor:fishState', onFishState);
      socket.off('floor:fishClick', onFishClick);
    };
  }, [socket, role]);

  return {
    socket,
    connected,
    state,
    lastSfx,
    floorPointers,
    lastForceCatch,
    lastWallFishEffect,
    lastFishClick,
    syncedFish,
  };
}
