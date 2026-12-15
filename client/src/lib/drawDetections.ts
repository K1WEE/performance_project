import type { TrackerFrameResult } from './cameraTracker';

/** Canvas font for labels: Thai-capable sans, matching the app's UI font */
export const TAG_FONT = '600 13px "IBM Plex Sans Thai", "Noto Sans Thai", system-ui, sans-serif';

export const DETECTION_COLORS = {
  body: '#f59e0b',
  pointer: '#10b981',
  face: '#f43f5e',
};

/** Filled label pill, kept inside the canvas. (x, y) = bottom-left of the pill. */
export function drawTag(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bg: string,
  fg = '#ffffff'
): void {
  ctx.save();
  ctx.font = TAG_FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const padX = 6;
  const h = 20;
  const w = ctx.measureText(text).width + padX * 2;
  const left = Math.max(2, Math.min(ctx.canvas.width - w - 2, x));
  const top = Math.max(2, Math.min(ctx.canvas.height - h - 2, y - h));
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 5);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.fillText(text, left + padX, top + h / 2 + 1);
  ctx.restore();
}

/**
 * Draw what the tracker found on the Operator camera view:
 * people (skeleton + box), faces (box + confidence) and tracked points.
 */
export function drawDetections(
  ctx: CanvasRenderingContext2D,
  result: TrackerFrameResult,
  cw: number,
  ch: number
): void {
  ctx.save();

  // People: skeleton lines, joints and a dashed box with "คน N"
  result.bodies.forEach((body, i) => {
    ctx.strokeStyle = DETECTION_COLORS.body;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [a, b] of body.bones) {
      ctx.moveTo(a.x * cw, a.y * ch);
      ctx.lineTo(b.x * cw, b.y * ch);
    }
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    for (const p of body.points) {
      ctx.beginPath();
      ctx.arc(p.x * cw, p.y * ch, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const pad = 8;
    const bx = body.box.x * cw - pad;
    const by = body.box.y * ch - pad;
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, body.box.w * cw + pad * 2, body.box.h * ch + pad * 2);
    ctx.setLineDash([]);
    drawTag(ctx, `คน ${i + 1}`, bx, by, DETECTION_COLORS.body, '#1c1917');
  });

  // Faces: solid box with confidence
  for (const face of result.faces) {
    const fx = face.box.x * cw;
    const fy = face.box.y * ch;
    ctx.strokeStyle = DETECTION_COLORS.face;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(fx, fy, face.box.w * cw, face.box.h * ch);
    ctx.fillStyle = '#ffffff';
    for (const k of face.keypoints) {
      ctx.beginPath();
      ctx.arc(k.x * cw, k.y * ch, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    drawTag(ctx, `ใบหน้า ${Math.round(face.score * 100)}%`, fx, fy - 2, DETECTION_COLORS.face);
  }

  // Tracked points that drive the floor (hands, feet, prop color, motion)
  for (const dp of result.debugPoints) {
    const px = dp.camX * cw;
    const py = dp.camY * ch;
    ctx.strokeStyle = DETECTION_COLORS.pointer;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(px, py, 12, 0, Math.PI * 2);
    ctx.stroke();
    drawTag(ctx, dp.label, px + 14, py - 6, DETECTION_COLORS.pointer);
  }

  ctx.restore();
}
