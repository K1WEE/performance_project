import type {
  Point,
  SceneContainer,
  SceneFolder,
  SceneGroupTag,
  SceneItem,
  SceneMapping,
  SceneMappingSurface,
  SceneMesh,
} from './types';
import { IDENTITY_CORNERS, computeHomography, projectPoint } from './homography';

export type Corners = SceneMappingSurface['corners'];

/** What is being dragged or nudged. null means the whole surface. */
export type SurfaceHandle = { kind: 'corner' | 'mesh' | 'mask'; index: number } | null;

export const MAX_MESH_CELLS = 8;
/** Corners may sit a little outside the projector frame, for objects cut by its edge. */
const EDGE_MIN = -0.25;
const EDGE_MAX = 1.25;
const MAX_OFFSET = 0.75;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const clampToFrame = (p: Point): Point => ({
  x: clamp(p.x, EDGE_MIN, EDGE_MAX),
  y: clamp(p.y, EDGE_MIN, EDGE_MAX),
});

/** A projective warp only works on a convex quad. Mirrored (reversed) quads are allowed. */
export function isConvexQuad(corners: Corners): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    const c = corners[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-5) return false;
    if (sign !== 0 && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
}

/** Interpolates four values; Catmull-Rom passes through b and c. */
function catmullRom(a: number, b: number, c: number, d: number, t: number): number {
  return (
    b +
    0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
  );
}

/** Mesh displacement at any surface position (u, v in 0..1). */
export function meshOffsetAt(mesh: SceneMesh, u: number, v: number): Point {
  const { cols, rows, offsets, smooth } = mesh;
  const fx = clamp(u, 0, 1) * cols;
  const fy = clamp(v, 0, 1) * rows;
  const cx = Math.min(cols - 1, Math.floor(fx));
  const cy = Math.min(rows - 1, Math.floor(fy));
  const tx = fx - cx;
  const ty = fy - cy;

  const at = (col: number, row: number, axis: 'x' | 'y') =>
    offsets[row * (cols + 1) + col]?.[axis] ?? 0;
  // Past the border, continue the edge in a straight line so it does not flatten out.
  const column = (col: number, row: number, axis: 'x' | 'y'): number => {
    if (col < 0) return 2 * at(0, row, axis) - at(1, row, axis);
    if (col > cols) return 2 * at(cols, row, axis) - at(cols - 1, row, axis);
    return at(col, row, axis);
  };
  const rowValue = (row: number, axis: 'x' | 'y'): number =>
    smooth
      ? catmullRom(
          column(cx - 1, row, axis),
          column(cx, row, axis),
          column(cx + 1, row, axis),
          column(cx + 2, row, axis),
          tx
        )
      : at(cx, row, axis) * (1 - tx) + at(cx + 1, row, axis) * tx;
  const sampleRow = (row: number, axis: 'x' | 'y'): number => {
    if (row < 0) return 2 * rowValue(0, axis) - rowValue(1, axis);
    if (row > rows) return 2 * rowValue(rows, axis) - rowValue(rows - 1, axis);
    return rowValue(row, axis);
  };
  const value = (axis: 'x' | 'y') =>
    smooth
      ? catmullRom(sampleRow(cy - 1, axis), sampleRow(cy, axis), sampleRow(cy + 1, axis), sampleRow(cy + 2, axis), ty)
      : rowValue(cy, axis) * (1 - ty) + rowValue(cy + 1, axis) * ty;

  return { x: value('x'), y: value('y') };
}

/** Creates a mesh, keeping the shape of the previous one when only the density changes. */
export function createMesh(cols: number, rows: number, previous?: SceneMesh): SceneMesh {
  const c = clamp(Math.round(cols), 1, MAX_MESH_CELLS);
  const r = clamp(Math.round(rows), 1, MAX_MESH_CELLS);
  const offsets: Point[] = [];
  for (let row = 0; row <= r; row++) {
    for (let col = 0; col <= c; col++) {
      offsets.push(previous ? meshOffsetAt(previous, col / c, row / r) : { x: 0, y: 0 });
    }
  }
  return { cols: c, rows: r, offsets, smooth: previous?.smooth ?? true };
}

/** Returns a function placing a surface position (u, v) on the wall, including the mesh. */
export function surfaceProjector(surface: Pick<SceneMappingSurface, 'corners' | 'mesh'>): (u: number, v: number) => Point {
  const H = computeHomography(IDENTITY_CORNERS, surface.corners);
  const { mesh } = surface;
  return (u, v) => {
    if (!mesh) return projectPoint(H, { x: u, y: v });
    const offset = meshOffsetAt(mesh, u, v);
    return projectPoint(H, { x: u + offset.x, y: v + offset.y });
  };
}

/** Wall positions of every mesh lattice point, row by row. */
export function meshHandlePoints(surface: SceneMappingSurface): Point[] {
  const { mesh } = surface;
  if (!mesh) return [];
  const project = surfaceProjector(surface);
  return mesh.offsets.map((_, index) =>
    project((index % (mesh.cols + 1)) / mesh.cols, Math.floor(index / (mesh.cols + 1)) / mesh.rows)
  );
}

/** Which of the 4 corners a lattice point is, or -1. */
export function meshCornerIndex(mesh: SceneMesh, index: number): number {
  const last = (mesh.cols + 1) * (mesh.rows + 1) - 1;
  return [0, mesh.cols, last, last - mesh.cols].indexOf(index);
}

export interface SurfaceGeometry {
  /** x, y pairs in normalized wall coordinates */
  positions: Float32Array;
  /** u, v pairs, origin top-left */
  uvs: Float32Array;
  indices: Uint16Array;
}

/** Splits a surface into triangles small enough to look smooth on a projector. */
export function tessellateSurface(surface: Pick<SceneMappingSurface, 'corners' | 'mesh'>): SurfaceGeometry {
  // A multiple of the cell count keeps every lattice point (and every straight fold) on a vertex.
  const divisions = (cells: number) => cells * Math.ceil(40 / cells);
  const nx = divisions(surface.mesh?.cols ?? 1);
  const ny = divisions(surface.mesh?.rows ?? 1);
  const project = surfaceProjector(surface);
  const positions = new Float32Array((nx + 1) * (ny + 1) * 2);
  const uvs = new Float32Array(positions.length);
  const indices = new Uint16Array(nx * ny * 6);
  let p = 0;
  for (let row = 0; row <= ny; row++) {
    for (let col = 0; col <= nx; col++) {
      const point = project(col / nx, row / ny);
      positions[p] = point.x;
      positions[p + 1] = point.y;
      uvs[p] = col / nx;
      uvs[p + 1] = row / ny;
      p += 2;
    }
  }
  let i = 0;
  for (let row = 0; row < ny; row++) {
    for (let col = 0; col < nx; col++) {
      const a = row * (nx + 1) + col;
      const b = a + nx + 1;
      indices.set([a, a + 1, b, b, a + 1, b + 1], i);
      i += 6;
    }
  }
  return { positions, uvs, indices };
}

export function translateSurface(surface: SceneMappingSurface, delta: Point): SceneMappingSurface {
  const move = (p: Point): Point => ({ x: p.x + delta.x, y: p.y + delta.y });
  return {
    ...surface,
    corners: surface.corners.map(move) as Corners,
    mask: surface.mask && { ...surface.mask, points: surface.mask.points.map(move) },
  };
}

/** Limits a move so the centre of what is moved stays inside the frame and can be grabbed again. */
export function limitMove(surfaces: SceneMappingSurface[], delta: Point): Point {
  const points = surfaces.flatMap((surface) => surface.corners);
  if (points.length === 0) return delta;
  const cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / points.length;
  return {
    x: clamp(delta.x, Math.min(0, -cx), Math.max(0, 1 - cx)),
    y: clamp(delta.y, Math.min(0, -cy), Math.max(0, 1 - cy)),
  };
}

/** Moves one handle (or the whole surface) by a wall-space distance. null = the move is not possible. */
export function moveSurfaceHandle(
  surface: SceneMappingSurface,
  handle: SurfaceHandle,
  delta: Point
): SceneMappingSurface | null {
  if (!handle) return translateSurface(surface, limitMove([surface], delta));
  const moved = (p: Point) => clampToFrame({ x: p.x + delta.x, y: p.y + delta.y });

  if (handle.kind === 'mask') {
    if (!surface.mask?.points[handle.index]) return null;
    const points = surface.mask.points.map((p, i) => (i === handle.index ? moved(p) : p));
    return { ...surface, mask: { ...surface.mask, points } };
  }

  const corner =
    handle.kind === 'corner' ? handle.index : surface.mesh ? meshCornerIndex(surface.mesh, handle.index) : -1;
  if (corner >= 0) {
    const corners = surface.corners.map((p, i) => (i === corner ? moved(p) : p)) as Corners;
    return isConvexQuad(corners) ? { ...surface, corners } : null;
  }

  const mesh = surface.mesh;
  if (!mesh?.offsets[handle.index]) return null;
  const target = moved(meshHandlePoints(surface)[handle.index]);
  const local = projectPoint(computeHomography(surface.corners, IDENTITY_CORNERS), target);
  const u = (handle.index % (mesh.cols + 1)) / mesh.cols;
  const v = Math.floor(handle.index / (mesh.cols + 1)) / mesh.rows;
  const offset = {
    x: clamp(local.x - u, -MAX_OFFSET, MAX_OFFSET),
    y: clamp(local.y - v, -MAX_OFFSET, MAX_OFFSET),
  };
  return {
    ...surface,
    mesh: { ...mesh, offsets: mesh.offsets.map((o, i) => (i === handle.index ? offset : o)) },
  };
}

/** A centred rectangle that keeps the file's proportions on the 16:9 wall. */
export function cornersForAspect(aspect: number, center: Point = { x: 0.5, y: 0.5 }, size = 0.5): Corners {
  const relative = (Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9) / (16 / 9);
  const w = relative >= 1 ? size : size * relative;
  const h = relative >= 1 ? size / relative : size;
  const x = clamp(center.x, w / 2, 1 - w / 2);
  const y = clamp(center.y, h / 2, 1 - h / 2);
  return [
    { x: x - w / 2, y: y - h / 2 },
    { x: x + w / 2, y: y - h / 2 },
    { x: x + w / 2, y: y + h / 2 },
    { x: x - w / 2, y: y + h / 2 },
  ];
}

/** An empty frame: it can be warped first and filled with a picture later. */
export const isEmptyFrame = (surface: SceneMappingSurface) => !surface.src && surface.containerIds.length === 0;

/** The 4 corners of a container as it stands on the wall. */
export function containerCorners(container: Pick<SceneContainer, 'x' | 'y' | 'width' | 'height'>): Corners {
  const { x, y, width, height } = container;
  return [
    { x: x - width / 2, y: y - height / 2 },
    { x: x + width / 2, y: y - height / 2 },
    { x: x + width / 2, y: y + height / 2 },
    { x: x - width / 2, y: y + height / 2 },
  ];
}

/**
 * The 4 corners of the visible picture of an item (without the empty bands of object-contain).
 * outer = corners of the surface its container is on, if any.
 */
export function itemCorners(container: SceneContainer, item: SceneItem, aspect: number | undefined, outer?: Corners): Corners {
  // Work in 16:9 units so rotation does not skew the picture.
  const boxW = container.width * item.width * 16;
  const boxH = container.height * item.height * 9;
  const ratio = aspect && aspect > 0 ? aspect : boxW / boxH;
  const w = Math.min(boxW, boxH * ratio) / 2;
  const h = Math.min(boxH, boxW / ratio) / 2;
  const cx = (container.x + (item.x - 0.5) * container.width) * 16;
  const cy = (container.y + (item.y - 0.5) * container.height) * 9;
  const angle = ((item.rotationDeg ?? 0) * Math.PI) / 180;
  const H = outer && computeHomography(IDENTITY_CORNERS, outer);
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => {
    const point = {
      x: (cx + x * Math.cos(angle) - y * Math.sin(angle)) / 16,
      y: (cy + x * Math.sin(angle) + y * Math.cos(angle)) / 9,
    };
    return H ? projectPoint(H, point) : point;
  }) as Corners;
}

/** Starter mask outline following the current shape of the surface. */
export function maskPreset(surface: SceneMappingSurface, shape: 'rect' | 'ellipse'): Point[] {
  const project = surfaceProjector(surface);
  if (shape === 'rect') return [project(0, 0), project(1, 0), project(1, 1), project(0, 1)];
  return Array.from({ length: 16 }, (_, i) => {
    const angle = (i / 16) * Math.PI * 2;
    return project(0.5 + Math.cos(angle) / 2, 0.5 + Math.sin(angle) / 2);
  });
}

type SceneContent = { containers: SceneContainer[]; mapping: SceneMapping };

/** Copies the chosen surfaces, and the containers they show, into a storable group. */
export function extractGroup(scene: SceneContent, surfaceIds: string[]): SceneContent {
  const surfaces = scene.mapping.surfaces.filter((surface) => surfaceIds.includes(surface.id));
  const containerIds = new Set(surfaces.flatMap((surface) => surface.containerIds));
  return untag({
    containers: scene.containers.filter((container) => containerIds.has(container.id)),
    mapping: { surfaces, strokes: [], notes: [] },
  });
}

/** Everything in the scene that belongs to one inserted copy of a group. */
export function extractInstance(scene: SceneContent, instanceId: string): SceneContent {
  return untag({
    containers: scene.containers.filter((container) => container.group?.instanceId === instanceId),
    mapping: {
      surfaces: scene.mapping.surfaces.filter((surface) => surface.group?.instanceId === instanceId),
      strokes: [],
      notes: [],
    },
  });
}

/** Deep copy without group tags. */
export function untag(scene: SceneContent): SceneContent {
  const copy = structuredClone(scene);
  copy.containers.forEach((container) => delete container.group);
  copy.mapping.surfaces.forEach((surface) => delete surface.group);
  return copy;
}

/** Makes an independent copy of a stored group with fresh ids, ready to put in a scene. */
export function instantiateGroup(folder: SceneFolder, makeId: (prefix: string) => string): SceneContent {
  const { containers, mapping } = structuredClone({ containers: folder.containers, mapping: folder.mapping });
  const group: SceneGroupTag = { instanceId: makeId('group'), folderId: folder.id };
  const newIds = new Map(containers.map((container) => [container.id, makeId('container')]));
  return {
    containers: containers.map((container) => ({
      ...container,
      id: newIds.get(container.id)!,
      group,
      items: container.items.map((item) => ({ ...item, id: makeId('item') })),
    })),
    mapping: {
      surfaces: mapping.surfaces.map((surface) => ({
        ...surface,
        id: makeId('surface'),
        group,
        containerIds: surface.containerIds.flatMap((id) => newIds.get(id) ?? []),
      })),
      strokes: mapping.strokes.map((stroke) => ({ ...stroke, id: makeId('stroke') })),
      notes: mapping.notes.map((note) => ({ ...note, id: makeId('note') })),
    },
  };
}

/** Placement of a whole group, relative to where it was when the adjustment started. Angles in degrees. */
export interface GroupPose {
  /** Shift on the wall, 0..1 */
  x: number;
  y: number;
  scale: number;
  /** Turn in the picture plane, clockwise */
  roll: number;
  /** Turn to face right (+) or left (-): that side moves away */
  yaw: number;
  /** Turn to face up (+) or down (-) */
  pitch: number;
}

export const REST_POSE: GroupPose = { x: 0, y: 0, scale: 1, roll: 0, yaw: 0, pitch: 0 };
/** Beyond this a group is seen almost edge-on and can no longer be used */
export const MAX_TURN = 75;
export const MIN_GROUP_SCALE = 0.1;
export const MAX_GROUP_SCALE = 5;
/** Viewing distance in group radii: smaller = stronger perspective. Must stay above 1. */
const VIEW_DISTANCE = 2.5;

/** The upright box around everything in a group. */
export function groupBox(surfaces: Array<Pick<SceneMappingSurface, 'corners'>>): Corners {
  const points = surfaces.flatMap((surface) => surface.corners);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
}

/** Keeps a pose usable: the middle of the group stays on the wall, so it can always be grabbed again. */
export function limitPose(box: Corners, pose: GroupPose): GroupPose {
  const cx = (box[0].x + box[2].x) / 2;
  const cy = (box[0].y + box[2].y) / 2;
  return {
    x: clamp(pose.x, Math.min(0, -cx), Math.max(0, 1 - cx)),
    y: clamp(pose.y, Math.min(0, -cy), Math.max(0, 1 - cy)),
    scale: clamp(pose.scale, MIN_GROUP_SCALE, MAX_GROUP_SCALE),
    roll: pose.roll - 360 * Math.round(pose.roll / 360),
    yaw: clamp(pose.yaw, -MAX_TURN, MAX_TURN),
    pitch: clamp(pose.pitch, -MAX_TURN, MAX_TURN),
  };
}

/**
 * Where every wall point goes when the group is posed as one flat board: scaled, rolled, turned in 3D
 * around its middle, seen in perspective, then shifted. This is itself a projective map, so applying it
 * to the corners of a surface moves the picture inside (and its mesh) exactly along.
 */
export function poseTransform(box: Corners, pose: GroupPose): (p: Point) => Point {
  const cx = (box[0].x + box[2].x) / 2;
  const cy = (box[0].y + box[2].y) / 2;
  const rad = Math.PI / 180;
  const [cr, sr] = [Math.cos(pose.roll * rad), Math.sin(pose.roll * rad)];
  const [cYaw, sYaw] = [Math.cos(pose.yaw * rad), Math.sin(pose.yaw * rad)];
  const [cPitch, sPitch] = [Math.cos(pose.pitch * rad), Math.sin(pose.pitch * rad)];
  // 16:9 units, so turning does not skew the picture
  const radius = Math.hypot((box[2].x - box[0].x) * 16, (box[2].y - box[0].y) * 9) / 2;
  const distance = Math.max(1e-6, radius * VIEW_DISTANCE);
  return (p) => {
    const px = (p.x - cx) * 16;
    const py = (p.y - cy) * 9;
    const a = px * cr - py * sr;
    const b = px * sr + py * cr;
    const depthYaw = a * sYaw;
    const away = depthYaw * cPitch - b * sPitch;
    const zoom = (pose.scale * distance) / (distance + away);
    return {
      x: cx + pose.x + (a * cYaw * zoom) / 16,
      y: cy + pose.y + ((b * cPitch + depthYaw * sPitch) * zoom) / 9,
    };
  };
}

/** The parts of a surface that change when its group is posed. */
export function poseSurface(
  surface: SceneMappingSurface,
  place: (p: Point) => Point,
  scale = 1
): Pick<SceneMappingSurface, 'corners' | 'mask'> {
  return {
    corners: surface.corners.map(place) as Corners,
    mask: surface.mask && {
      ...surface.mask,
      points: surface.mask.points.map(place),
      feather: surface.mask.feather * scale,
    },
  };
}

/** Puts a container on a surface of its own at exactly the same place. */
export function containerToSurface(
  container: SceneContainer,
  id: string
): { surface: SceneMappingSurface; container: SceneContainer } {
  return {
    surface: {
      id,
      label: container.label,
      containerIds: [container.id],
      corners: containerCorners(container),
      visible: true,
      locked: false,
      group: container.group,
    },
    // It now fills its surface; items are placed relative to it, so nothing moves.
    container: { ...container, x: 0.5, y: 0.5, width: 1, height: 1 },
  };
}
