import fs from 'fs';
import path from 'path';
import https from 'https';

const DEST_DIR = path.resolve(process.cwd(), 'client/public/mediapipe');
const ML5_DIR = path.resolve(process.cwd(), 'client/public/ml5');
const ML5_DEST = path.join(ML5_DIR, 'ml5.min.js');
const ML5_URL = 'https://unpkg.com/ml5@1/dist/ml5.min.js';
const WASM_SRC = path.resolve(process.cwd(), 'node_modules/@mediapipe/tasks-vision/wasm');
const WASM_DEST = path.join(DEST_DIR, 'wasm');
const MODEL_DEST = path.join(DEST_DIR, 'pose_landmarker_lite.task');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const FACE_MODEL_DEST = path.join(DEST_DIR, 'blaze_face_short_range.tflite');
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https
      .get(url, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          file.close();
          const nextUrl = new URL(res.headers.location, url).toString();
          downloadFile(nextUrl, dest).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          file.close();
          fs.unlink(dest, () => {});
          reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
          return;
        }
        res.pipe(file);
        file.on('finish', () => {
          file.close(() => resolve());
        });
      })
      .on('error', (err) => {
        file.close();
        fs.unlink(dest, () => {});
        reject(err);
      });
  });
}

async function main() {
  fs.mkdirSync(DEST_DIR, { recursive: true });

  if (fs.existsSync(WASM_SRC)) {
    copyDir(WASM_SRC, WASM_DEST);
    console.log('[setup:mediapipe] Copied offline WASM files to client/public/mediapipe/wasm');
  } else {
    console.warn('[setup:mediapipe] Warning: @mediapipe/tasks-vision wasm directory not found yet.');
  }

  if (fs.existsSync(MODEL_DEST) && fs.statSync(MODEL_DEST).size > 1_000_000) {
    console.log('[setup:mediapipe] pose_landmarker_lite.task already exists locally.');
  } else {
    console.log('[setup:mediapipe] Downloading pose_landmarker_lite.task for 100% offline stage use...');
    await downloadFile(MODEL_URL, MODEL_DEST);
    const sizeMb = (fs.statSync(MODEL_DEST).size / (1024 * 1024)).toFixed(2);
    console.log(`[setup:mediapipe] Saved offline model (${sizeMb} MB) to ${MODEL_DEST}`);
  }

  if (fs.existsSync(FACE_MODEL_DEST) && fs.statSync(FACE_MODEL_DEST).size > 50_000) {
    console.log('[setup:mediapipe] blaze_face_short_range.tflite already exists locally.');
  } else {
    console.log('[setup:mediapipe] Downloading blaze_face_short_range.tflite (face detection)...');
    await downloadFile(FACE_MODEL_URL, FACE_MODEL_DEST);
    const sizeKb = (fs.statSync(FACE_MODEL_DEST).size / 1024).toFixed(0);
    console.log(`[setup:mediapipe] Saved face model (${sizeKb} KB) to ${FACE_MODEL_DEST}`);
  }

  fs.mkdirSync(ML5_DIR, { recursive: true });
  if (fs.existsSync(ML5_DEST) && fs.statSync(ML5_DEST).size > 100_000) {
    console.log('[setup:mediapipe] ml5.min.js already exists locally.');
  } else {
    console.log('[setup:mediapipe] Downloading official ml5.min.js browser bundle...');
    await downloadFile(ML5_URL, ML5_DEST);
    const sizeMb = (fs.statSync(ML5_DEST).size / (1024 * 1024)).toFixed(2);
    console.log(`[setup:mediapipe] Saved ml5.min.js (${sizeMb} MB) to ${ML5_DEST}`);
  }
}

main().catch((err) => {
  console.error('[setup:mediapipe] Failed:', err.message);
  process.exit(1);
});
