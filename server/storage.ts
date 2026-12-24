import fs from 'fs';
import path from 'path';
import type { CalibrationConfig, MediaAsset, ShowScript } from '../shared/types';
import { DEFAULT_CALIBRATION, DEFAULT_SHOW_SCRIPT } from '../shared/defaultShow';

const DATA_DIR = path.resolve(process.cwd(), 'server/data');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const SCRIPT_PATH = path.join(DATA_DIR, 'show-script.json');
const CALIBRATION_PATH = path.join(DATA_DIR, 'calibration.json');
const NETWORK_PATH = path.join(DATA_DIR, 'network.json');

export function ensureDataDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
}

export function getMediaDir(): string {
  ensureDataDirs();
  return MEDIA_DIR;
}

export function loadShowScript(): ShowScript {
  ensureDataDirs();
  if (!fs.existsSync(SCRIPT_PATH)) {
    saveShowScript(DEFAULT_SHOW_SCRIPT);
    return structuredClone(DEFAULT_SHOW_SCRIPT);
  }
  try {
    const raw = fs.readFileSync(SCRIPT_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as ShowScript;
    if (!parsed || !Array.isArray(parsed.cues) || parsed.cues.length === 0) {
      return structuredClone(DEFAULT_SHOW_SCRIPT);
    }
    return parsed;
  } catch {
    return structuredClone(DEFAULT_SHOW_SCRIPT);
  }
}

export function saveShowScript(script: ShowScript): void {
  ensureDataDirs();
  fs.writeFileSync(SCRIPT_PATH, JSON.stringify(script, null, 2), 'utf-8');
}

export function resetShowScript(): ShowScript {
  const fresh = structuredClone(DEFAULT_SHOW_SCRIPT);
  saveShowScript(fresh);
  return fresh;
}

export function loadCalibration(): CalibrationConfig {
  ensureDataDirs();
  if (!fs.existsSync(CALIBRATION_PATH)) {
    saveCalibration(DEFAULT_CALIBRATION);
    return structuredClone(DEFAULT_CALIBRATION);
  }
  try {
    const raw = fs.readFileSync(CALIBRATION_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<CalibrationConfig>;
    return {
      wallWarp: parsed.wallWarp ?? structuredClone(DEFAULT_CALIBRATION.wallWarp),
      floorWarp: parsed.floorWarp ?? structuredClone(DEFAULT_CALIBRATION.floorWarp),
      floorRiverLayout: {
        ...DEFAULT_CALIBRATION.floorRiverLayout,
        ...(parsed.floorRiverLayout ?? {}),
      },
      cameraCalibration: {
        ...DEFAULT_CALIBRATION.cameraCalibration,
        ...(parsed.cameraCalibration ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_CALIBRATION);
  }
}

export function saveCalibration(config: CalibrationConfig): void {
  ensureDataDirs();
  fs.writeFileSync(CALIBRATION_PATH, JSON.stringify(config, null, 2), 'utf-8');
}

export function loadPublicUrl(): string {
  ensureDataDirs();
  if (!fs.existsSync(NETWORK_PATH)) {
    return '';
  }
  try {
    const raw = fs.readFileSync(NETWORK_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as { publicUrl?: string };
    return typeof parsed.publicUrl === 'string' ? parsed.publicUrl.trim() : '';
  } catch {
    return '';
  }
}

export function savePublicUrl(publicUrl: string): void {
  ensureDataDirs();
  fs.writeFileSync(
    NETWORK_PATH,
    JSON.stringify({ publicUrl: publicUrl.trim() }, null, 2),
    'utf-8'
  );
}

function classifyMediaKind(filename: string): 'image' | 'video' | 'audio' | null {
  const ext = path.extname(filename).toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext)) return 'image';
  if (['.mp4', '.webm', '.mov', '.m4v'].includes(ext)) return 'video';
  if (['.mp3', '.wav', '.ogg', '.m4a'].includes(ext)) return 'audio';
  return null;
}

export function listMediaAssets(): MediaAsset[] {
  ensureDataDirs();
  const entries = fs.readdirSync(MEDIA_DIR);
  const assets: MediaAsset[] = [];

  for (const name of entries) {
    const kind = classifyMediaKind(name);
    if (!kind) continue;
    const fullPath = path.join(MEDIA_DIR, name);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;
      assets.push({
        filename: name,
        url: `/media/${encodeURIComponent(name)}`,
        kind,
        size: stat.size,
        uploadedAt: stat.mtimeMs,
      });
    } catch {
      // skip unreadable file
    }
  }

  return assets.sort((a, b) => b.uploadedAt - a.uploadedAt);
}

export function deleteMediaAsset(filename: string): boolean {
  const safeName = path.basename(filename);
  const fullPath = path.join(MEDIA_DIR, safeName);
  if (fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
    return true;
  }
  return false;
}
