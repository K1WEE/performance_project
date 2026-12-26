import express from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import multer from 'multer';
import { Server as SocketIOServer } from 'socket.io';
import type {
  AudioTarget,
  CalibrationConfig,
  CampfireGesture,
  DamageFlashEvent,
  FishClickResult,
  FishSnapshot,
  FollowPersonUpdate,
  GameStats,
  NetworkInfo,
  ScenePreview,
  SfxName,
  ShowScript,
  TrackingPointer,
  TransitionConfig,
} from '../shared/types';
import { ShowEngine } from './showEngine';
import { sendGhostArcadeOsc } from './ghostOsc';
import { sanitizeShadows } from '../shared/whackMole';
import {
  deleteMediaAsset,
  getMediaDir,
  listMediaAssets,
  loadCalibration,
  loadPublicUrl,
  loadShowScript,
  resetShowScript,
  saveCalibration,
  savePublicUrl,
  saveShowScript,
} from './storage';

const PORT = Number(process.env.PORT ?? 3001);
const CLIENT_DIST_DIR = path.resolve(process.cwd(), 'dist/client');

function detectLanIp(): string {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] ?? []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

function buildNetworkInfo(publicUrl: string): NetworkInfo {
  const lanIp = detectLanIp();
  const isProd = fs.existsSync(path.join(CLIENT_DIST_DIR, 'index.html'));
  const displayPort = isProd ? PORT : 5173;
  const localUrl = `http://${lanIp}:${displayPort}`;
  const cleanPublic = publicUrl.trim().replace(/\/+$/, '');
  const baseForVote = cleanPublic || localUrl;
  return {
    lanIp,
    port: displayPort,
    localUrl,
    publicUrl: cleanPublic,
    activeVoteUrl: `${baseForVote}/vote`,
  };
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

const server = http.createServer(app);
const io = new SocketIOServer(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

// Load persistent configuration
const initialScript = loadShowScript();
const initialCalibration = loadCalibration();
let currentPublicUrl = loadPublicUrl();

const engine = new ShowEngine({
  script: initialScript,
  calibration: initialCalibration,
  network: buildNetworkInfo(currentPublicUrl),
  callbacks: {
    onStateChange: (state) => {
      io.emit('state:sync', state);
    },
    onVoteUpdate: (vote) => {
      io.emit('vote:update', vote);
    },
    onSfxTrigger: (sfx) => {
      io.emit('audio:sfx', { sfx, timestamp: Date.now() });
    },
    onCueEnter: (cue, index) => {
      if (!cue.ghostArcadeLink?.enabled) return;
      void sendGhostArcadeOsc(cue.ghostArcadeLink).then((result) => {
        const prefix = `[Ghost OSC] Cue ${index + 1} (${cue.title}):`;
        if (result.sent) console.log(`${prefix} sent ${cue.ghostArcadeLink?.address}`);
        else console.warn(`${prefix} not sent — ${result.reason ?? 'unknown reason'}`);
      });
    },
    onCampfireUpdate: (campfire) => {
      io.emit('campfire:update', campfire);
    },
    // Falling objects only matter to the screens that draw them (not to every phone)
    onAdDrops: (runId, drops) => {
      io.to(SCREEN_ROOMS).emit('ad:drops', { runId, drops });
    },
    onAdCaught: (runId, dropId) => {
      io.to(SCREEN_ROOMS).emit('ad:caught', { runId, dropId });
    },
    onAdUpdate: (adBreak) => {
      io.emit('ad:update', adBreak);
    },
    onWhackMoleUpdate: (whackMole) => {
      io.emit('mole:update', whackMole);
    },
  },
});

// Track connected client roles
type ClientRole = 'operator' | 'wall' | 'floor' | 'voter' | 'unknown';
const ROLE_ROOMS: ClientRole[] = ['operator', 'wall', 'floor', 'voter'];
/** Socket.IO rooms of the clients that draw the stage */
const SCREEN_ROOMS = ['operator', 'wall', 'floor'];
const socketRoles = new Map<string, ClientRole>();

/** Unsaved Scene Builder edits shown on the wall, and the Builder tab they belong to. */
// Hits closer together than this are dropped: more than 3 full-screen flashes per second can trigger
// photosensitive seizures in the audience
const DAMAGE_FLASH_MIN_GAP_MS = 400;
let lastDamageFlashAt = 0;
let damageFlashId = 0;

let scenePreview: { ownerId: string; preview: ScenePreview } | null = null;

/** Only wall outputs need this; audience phones must not receive a 30fps drag stream. */
function sendScenePreviewToWalls(): void {
  for (const [id, role] of socketRoles) {
    if (role === 'wall') io.to(id).emit('scene:preview', scenePreview?.preview ?? null);
  }
}

function broadcastClientCounts(): void {
  const counts = { operators: 0, walls: 0, floors: 0, voters: 0 };
  for (const role of socketRoles.values()) {
    if (role === 'operator') counts.operators += 1;
    else if (role === 'wall') counts.walls += 1;
    else if (role === 'floor') counts.floors += 1;
    else if (role === 'voter') counts.voters += 1;
  }
  engine.setClients(counts);
}

// Media upload storage
const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, getMediaDir()),
  filename: (_req, file, cb) => {
    // Multer reads the name as latin1; without this a Thai file name is stripped to nothing.
    const decoded = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const originalName = decoded.includes('\uFFFD') ? file.originalname : decoded;
    const ext = path.extname(originalName).toLowerCase();
    const base = path
      .basename(originalName, path.extname(originalName))
      .replace(/[^a-zA-Z0-9ก-๙_-]+/g, '_')
      .slice(0, 60);
    cb(null, `${Date.now()}_${base || 'asset'}${ext}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 250 * 1024 * 1024 }, // Up to 250MB for HD stage videos
});

// Static media route
app.use('/media', express.static(getMediaDir()));

// REST APIs
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, uptimeSec: Math.round(process.uptime()) });
});

app.get('/api/state', (_req, res) => {
  res.json(engine.getState());
});

app.get('/api/network-info', (_req, res) => {
  res.json(buildNetworkInfo(currentPublicUrl));
});

app.put('/api/network-info', (req, res) => {
  const publicUrl = typeof req.body?.publicUrl === 'string' ? req.body.publicUrl : '';
  currentPublicUrl = publicUrl.trim();
  savePublicUrl(currentPublicUrl);
  const info = buildNetworkInfo(currentPublicUrl);
  engine.setNetwork(info);
  res.json(info);
});

app.get('/api/script', (_req, res) => {
  res.json(engine.getState().script);
});

app.put('/api/script', (req, res) => {
  const script = req.body as ShowScript;
  if (!script || !Array.isArray(script.cues) || script.cues.length === 0) {
    res.status(400).json({ error: 'Invalid script payload' });
    return;
  }
  saveShowScript(script);
  engine.setScript(script);
  res.json(engine.getState().script);
});

app.post('/api/script/reset', (_req, res) => {
  const fresh = resetShowScript();
  engine.setScript(fresh);
  engine.resetShow();
  res.json(fresh);
});

app.get('/api/calibration', (_req, res) => {
  res.json(engine.getState().calibration);
});

app.put('/api/calibration', (req, res) => {
  const config = req.body as CalibrationConfig;
  if (!config || !config.wallWarp || !config.floorWarp) {
    res.status(400).json({ error: 'Invalid calibration payload' });
    return;
  }
  saveCalibration(config);
  engine.setCalibration(config);
  res.json(config);
});

app.get('/api/media', (_req, res) => {
  res.json(listMediaAssets());
});

app.post('/api/media/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No file uploaded' });
    return;
  }
  res.json({
    filename: req.file.filename,
    url: `/media/${encodeURIComponent(req.file.filename)}`,
    size: req.file.size,
  });
});

app.delete('/api/media/:filename', (req, res) => {
  const removed = deleteMediaAsset(req.params.filename);
  res.json({ removed });
});

// Serve built client in production mode
if (fs.existsSync(path.join(CLIENT_DIST_DIR, 'index.html'))) {
  app.use(express.static(CLIENT_DIST_DIR));
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
}

// Socket.IO realtime coordination
io.on('connection', (socket) => {
  socketRoles.set(socket.id, 'unknown');
  socket.emit('state:sync', engine.getState());

  socket.on('client:register', (payload: { role?: ClientRole }) => {
    const role = payload?.role ?? 'unknown';
    socketRoles.set(socket.id, role);
    for (const r of ROLE_ROOMS) if (r !== role) void socket.leave(r);
    if (ROLE_ROOMS.includes(role)) void socket.join(role);
    broadcastClientCounts();
    if (role === 'wall') socket.emit('scene:preview', scenePreview?.preview ?? null);
  });

  // Scene Builder: show unsaved mapping edits on the wall while dragging (null = back to the show)
  socket.on('scene:preview', (preview?: ScenePreview | null) => {
    if (!preview) {
      if (scenePreview?.ownerId !== socket.id) return;
      scenePreview = null;
    } else {
      const valid =
        typeof preview.cueId === 'string' &&
        Array.isArray(preview.containers) &&
        Array.isArray(preview.mapping?.surfaces);
      if (!valid) return;
      scenePreview = { ownerId: socket.id, preview };
    }
    sendScenePreviewToWalls();
  });

  // Operator Show Controls
  socket.on(
    'operator:goToCue',
    (payload: {
      index?: number;
      cueId?: string;
      applyEnterDelta?: boolean;
      transition?: Partial<TransitionConfig>;
    }) => {
      if (typeof payload?.cueId === 'string') {
        engine.goToCueById(payload.cueId, payload.applyEnterDelta ?? true, payload.transition);
      } else if (typeof payload?.index === 'number') {
        engine.goToCueByIndex(payload.index, payload.applyEnterDelta ?? true, payload.transition);
      }
    }
  );

  socket.on('operator:nextCue', (payload?: { transition?: Partial<TransitionConfig> }) =>
    engine.nextCue(payload?.transition)
  );
  socket.on('operator:prevCue', (payload?: { transition?: Partial<TransitionConfig> }) =>
    engine.prevCue(payload?.transition)
  );
  socket.on('operator:setTransitionConfig', (payload?: Partial<TransitionConfig>) => {
    if (payload) {
      engine.setTransitionConfig(payload);
    }
  });
  socket.on('operator:resetShow', () => engine.resetShow());

  socket.on('operator:adjustStats', (payload: { delta: Partial<GameStats>; label?: string }) => {
    if (payload?.delta) {
      engine.adjustStats(payload.delta, payload.label);
    }
  });

  socket.on('operator:setStats', (payload: { stats: Partial<GameStats> }) => {
    if (payload?.stats) {
      engine.setStats(payload.stats);
    }
  });

  socket.on('operator:setBlackout', (payload: { blackout: boolean }) => {
    engine.setBlackout(Boolean(payload?.blackout));
  });

  socket.on('operator:damageFlash', () => {
    const now = Date.now();
    if (now - lastDamageFlashAt < DAMAGE_FLASH_MIN_GAP_MS) return;
    lastDamageFlashAt = now;
    const event: DamageFlashEvent = { id: ++damageFlashId };
    io.emit('wall:damage', event);
  });

  socket.on('operator:setShowQrBadge', (payload: { show: boolean }) => {
    engine.setShowQrBadge(Boolean(payload?.show));
  });

  socket.on('operator:setAudioConfig', (payload: { audioTarget: AudioTarget; masterVolume?: number }) => {
    if (payload?.audioTarget) {
      engine.setAudioConfig(payload.audioTarget, payload.masterVolume);
    }
  });

  socket.on('operator:playSfx', (payload: { sfx: SfxName }) => {
    if (payload?.sfx) {
      io.emit('audio:sfx', { sfx: payload.sfx, timestamp: Date.now() });
    }
  });

  // Kahoot Vote Controls
  socket.on('operator:startVote', (payload?: { cueId?: string }) => {
    engine.startVote(payload?.cueId);
  });

  socket.on('operator:lockVote', (payload?: { overrideOptionId?: string }) => {
    engine.lockVote(payload?.overrideOptionId);
  });

  socket.on('operator:resetVote', () => {
    engine.resetVote();
  });

  // Operator adds votes to a choice by hand (+1 button)
  socket.on('operator:addVote', (payload?: { optionId?: string; amount?: number }) => {
    if (typeof payload?.optionId === 'string') {
      engine.addManualVote(payload.optionId, typeof payload.amount === 'number' ? payload.amount : 1);
    }
  });

  // Audience Voting
  socket.on(
    'voter:cast',
    (
      payload: { voterId: string; optionId: string },
      ack?: (res: { accepted: boolean; reason?: string }) => void
    ) => {
      const res = engine.castVote(payload?.voterId ?? '', payload?.optionId ?? '');
      if (typeof ack === 'function') {
        ack(res);
      }
    }
  );

  // Real-time Floor Tracking Pointers (Camera 4-mode or Manual Mini-Map)
  socket.on('floor:pointers', (payload: { pointers: TrackingPointer[]; triggerCatch?: boolean }) => {
    io.emit('floor:pointers', {
      pointers: Array.isArray(payload?.pointers) ? payload.pointers : [],
      triggerCatch: Boolean(payload?.triggerCatch),
      timestamp: Date.now(),
    });
  });

  // Follow-mode: live show/hide of the current cue's objects (objectId omitted = all)
  socket.on('operator:setFollowVisible', (payload?: { objectId?: string; visible?: boolean }) => {
    engine.setFollowVisible(Boolean(payload?.visible), payload?.objectId || undefined);
  });

  // Follow-mode: tracked people -> object assignments from the Operator camera loop (~30fps)
  socket.on('follow:people', (payload?: { people?: FollowPersonUpdate[] }) => {
    const people = Array.isArray(payload?.people)
      ? payload.people.filter(
          (p) =>
            p &&
            typeof p.objectId === 'string' &&
            Number.isFinite(p.x) &&
            Number.isFinite(p.y) &&
            Number.isFinite(p.trackId)
        )
      : [];
    io.volatile.emit('follow:people', { people, timestamp: Date.now() });
  });

  // Campfire cue: a fast arm sweep seen by the Operator camera loop
  socket.on('campfire:gesture', (payload?: { gesture?: CampfireGesture }) => {
    if (payload?.gesture === 'up' || payload?.gesture === 'side') {
      engine.handleCampfireGesture(payload.gesture);
    }
  });

  // Campfire cue: Operator moves the scene on by hand (same as the right gesture), or starts it over
  socket.on('operator:campfireAdvance', () => {
    engine.handleCampfireGesture('manual');
  });
  socket.on('operator:campfireReset', () => {
    engine.resetCampfire();
  });

  // Ad break: batched taps from an audience phone (rate-limited per phone inside the engine)
  socket.on('ad:tap', (payload?: { byObject?: Record<string, number>; random?: number }) => {
    if (!payload || typeof payload !== 'object') return;
    const byObject =
      payload.byObject && typeof payload.byObject === 'object' && !Array.isArray(payload.byObject)
        ? payload.byObject
        : undefined;
    engine.adTap(socket.id, { byObject, random: Number(payload.random) || 0 });
  });

  // Ad break: objects that touched the performer (Operator camera loop) or were clicked
  socket.on('ad:catch', (payload?: { runId?: string; dropIds?: string[] }) => {
    if (typeof payload?.runId !== 'string' || !Array.isArray(payload.dropIds)) return;
    engine.adCatch(
      payload.runId,
      payload.dropIds.filter((id): id is string => typeof id === 'string')
    );
  });

  // Ad break: detected bodies on the screen (only sent when the outline is switched on)
  socket.on('ad:bodies', (payload?: { bodies?: unknown }) => {
    if (!Array.isArray(payload?.bodies)) return;
    io.to(SCREEN_ROOMS).volatile.emit('ad:bodies', { bodies: payload.bodies.slice(0, 6) });
  });

  socket.on('ad:close', () => {
    engine.adClose();
  });
  socket.on('operator:adForceDrop', (payload?: { count?: number; objectIndex?: number }) => {
    engine.adForceDrop(Number(payload?.count) || 1, Number.isInteger(payload?.objectIndex) ? payload!.objectIndex : -1);
  });
  socket.on('operator:adEndNow', () => engine.adEndNow());
  socket.on('operator:adRestart', () => engine.adRestart());

  // Whack-a-mole: only the stage side scores here. Phones play on their own and send nothing.
  const fromStage = () => socketRoles.get(socket.id) !== 'voter';
  socket.on('mole:whack', (payload?: { hole?: number }) => {
    if (fromStage()) engine.moleWhack(Number(payload?.hole));
  });
  socket.on('mole:stomp', (payload?: { runId?: string; moleIds?: string[] }) => {
    if (!fromStage() || typeof payload?.runId !== 'string' || !Array.isArray(payload.moleIds)) return;
    engine.moleStomp(payload.runId, payload.moleIds);
  });
  // Where people stand on the floor, for the shadows (~30 per second, losing one is fine)
  socket.on('mole:shadows', (payload?: { people?: unknown }) => {
    if (fromStage()) io.to(SCREEN_ROOMS).volatile.emit('mole:shadows', { people: sanitizeShadows(payload?.people) });
  });
  socket.on('operator:molePop', (payload?: { hole?: number }) => {
    engine.molePop(Number.isInteger(payload?.hole) ? payload!.hole : -1);
  });
  socket.on('operator:moleStartNow', () => engine.moleStartNow());
  socket.on('operator:moleEndNow', () => engine.moleEndNow());
  socket.on('operator:moleRestart', () => engine.moleRestart());

  // Manual immediate catch trigger from Operator
  socket.on('operator:manualCatch', (payload?: { x?: number; y?: number }) => {
    io.emit('floor:forceCatch', {
      x: typeof payload?.x === 'number' ? payload.x : 0.32,
      y: typeof payload?.y === 'number' ? payload.y : 0.5,
      timestamp: Date.now(),
    });
  });

  // Operator clicked a fish: count it (+1) or show a miss. The server counts here, so the
  // floor canvases only play the effect and never report this catch back.
  socket.on(
    'operator:fishClick',
    (payload?: { x?: number; y?: number; fishId?: number; result?: FishClickResult }) => {
      const result: FishClickResult = payload?.result === 'miss' ? 'miss' : 'catch';
      const x = Number.isFinite(payload?.x) ? Math.max(0, Math.min(1, payload!.x!)) : 0.5;
      const y = Number.isFinite(payload?.y) ? Math.max(0, Math.min(1, payload!.y!)) : 0.5;
      const fishId = Number.isFinite(payload?.fishId) ? payload!.fishId : undefined;

      if (result === 'catch') {
        engine.handleFishCaught('จับปลาสำเร็จ!');
        io.emit('wall:fishCaughtEffect', {
          x,
          y,
          count: engine.getState().fishCaughtCount,
          timestamp: Date.now(),
        });
      } else {
        io.emit('audio:sfx', { sfx: 'splash', timestamp: Date.now() });
      }
      io.emit('floor:fishClick', { x, y, fishId, result, timestamp: Date.now() });
    }
  );

  // Live swimming fish positions from Floor Projector -> Operator previews (~18fps)
  socket.on('floor:fishState', (payload?: { fish?: FishSnapshot[] }) => {
    const fish = Array.isArray(payload?.fish) ? payload.fish.slice(0, 40) : [];
    io.volatile.emit('floor:fishState', { fish, timestamp: Date.now() });
  });

  // Floor reports a fish caught!
  socket.on('floor:fishCaught', (payload?: { x?: number; y?: number; source?: string }) => {
    engine.handleFishCaught(payload?.source === 'manual' ? 'จับปลาสำเร็จ!' : 'จับปลาได้จากพื้นเวที!');
    io.emit('wall:fishCaughtEffect', {
      x: payload?.x ?? 0.5,
      y: payload?.y ?? 0.5,
      count: engine.getState().fishCaughtCount,
      timestamp: Date.now(),
    });
  });

  // Calibration live sync
  socket.on('operator:updateCalibration', (config: CalibrationConfig) => {
    if (config && config.wallWarp && config.floorWarp) {
      saveCalibration(config);
      engine.setCalibration(config);
    }
  });

  socket.on('disconnect', () => {
    socketRoles.delete(socket.id);
    broadcastClientCounts();
    if (scenePreview?.ownerId === socket.id) {
      scenePreview = null;
      sendScenePreviewToWalls();
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const info = buildNetworkInfo(currentPublicUrl);
  console.log(`\n=============================================================`);
  console.log(`  SURVIVE THE MEKONG — STAGE SERVER RUNNING`);
  console.log(`  Local API/Socket : http://localhost:${PORT}`);
  console.log(`  LAN Network      : ${info.localUrl}`);
  console.log(`  Active Vote URL  : ${info.activeVoteUrl}`);
  console.log(`=============================================================\n`);
});
