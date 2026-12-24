import { describe, expect, it } from 'vitest';
import type { SceneFolder, SceneMappingSurface } from '../shared/types';
import {
  REST_POSE,
  containerCorners,
  containerToSurface,
  cornersForAspect,
  createMesh,
  extractGroup,
  groupBox,
  instantiateGroup,
  isConvexQuad,
  itemCorners,
  limitPose,
  meshHandlePoints,
  meshOffsetAt,
  moveSurfaceHandle,
  poseSurface,
  poseTransform,
  surfaceProjector,
  tessellateSurface,
} from '../shared/surfaceMapping';

const surface = (patch: Partial<SceneMappingSurface> = {}): SceneMappingSurface => ({
  id: 's1',
  label: 'Box',
  containerIds: [],
  corners: [
    { x: 0.2, y: 0.1 },
    { x: 0.8, y: 0.2 },
    { x: 0.7, y: 0.9 },
    { x: 0.1, y: 0.7 },
  ],
  ...patch,
});

describe('surface warp', () => {
  it('a new mesh leaves the 4-corner warp unchanged', () => {
    const plain = surfaceProjector(surface());
    const meshed = surfaceProjector(surface({ mesh: createMesh(4, 3) }));
    for (const [u, v] of [[0, 0], [1, 1], [0.37, 0.61]]) {
      expect(meshed(u, v).x).toBeCloseTo(plain(u, v).x, 8);
      expect(meshed(u, v).y).toBeCloseTo(plain(u, v).y, 8);
    }
  });

  it('puts a dragged mesh point exactly where it was dropped, and moves no other point', () => {
    const start = surface({ mesh: createMesh(4, 4) });
    const before = meshHandlePoints(start);
    const next = moveSurfaceHandle(start, { kind: 'mesh', index: 12 }, { x: 0.05, y: -0.04 })!;
    const after = meshHandlePoints(next);
    after.forEach((p, i) => {
      expect(p.x).toBeCloseTo(before[i].x + (i === 12 ? 0.05 : 0), 6);
      expect(p.y).toBeCloseTo(before[i].y + (i === 12 ? -0.04 : 0), 6);
    });
  });

  it('dragging a mesh point that is a corner moves the corner itself', () => {
    const start = surface({ mesh: createMesh(2, 2) });
    const next = moveSurfaceHandle(start, { kind: 'mesh', index: 8 }, { x: 0.05, y: 0.05 })!;
    expect(next.corners[2].x).toBeCloseTo(0.75, 8);
    expect(next.mesh).toEqual(start.mesh);
  });

  it('refuses a corner move that would fold the quad, but allows a mirrored quad', () => {
    expect(moveSurfaceHandle(surface(), { kind: 'corner', index: 0 }, { x: 0.45, y: 0.6 })).toBeNull();
    const [tl, tr, br, bl] = surface().corners;
    expect(isConvexQuad([tr, tl, bl, br])).toBe(true);
  });

  it('keeps the shape when the mesh density changes', () => {
    const coarse = createMesh(2, 2);
    coarse.offsets[4] = { x: 0.1, y: -0.05 };
    const fine = createMesh(4, 4, coarse);
    expect(meshOffsetAt(fine, 0.5, 0.5).x).toBeCloseTo(0.1, 8);
    expect(meshOffsetAt(fine, 0, 0).x).toBeCloseTo(0, 8);
  });

  it('tessellates every mesh density within 16-bit indices and hits the corners', () => {
    for (let cells = 1; cells <= 8; cells++) {
      const s = surface({ mesh: createMesh(cells, 9 - cells) });
      const { positions, indices } = tessellateSurface(s);
      const vertices = positions.length / 2;
      expect(vertices).toBeLessThan(65536);
      expect(Math.max(...indices)).toBe(vertices - 1);
      expect(positions[0]).toBeCloseTo(0.2, 5);
      expect(positions[positions.length - 2]).toBeCloseTo(0.7, 5);
    }
  });

  it('moves the mask together with the whole surface', () => {
    const start = surface({ mask: { points: [{ x: 0.3, y: 0.3 }], feather: 0, invert: false } });
    const next = moveSurfaceHandle(start, null, { x: 0.1, y: 0 })!;
    expect(next.corners[0].x).toBeCloseTo(0.3, 8);
    expect(next.mask!.points[0].x).toBeCloseTo(0.4, 8);
  });

  it('keeps the proportions of an imported file on the 16:9 wall', () => {
    const [tl, , br] = cornersForAspect(1);
    expect(((br.x - tl.x) * 16) / ((br.y - tl.y) * 9)).toBeCloseTo(1, 6);
  });
});

describe('scene groups', () => {
  const container = (id: string) => ({
    id, label: id, target: 'wall' as const, x: 0.5, y: 0.5, width: 1, height: 1, items: [],
  });
  it('finds the corners of the visible picture, also inside a warped container', () => {
    const box = { ...container('c1'), width: 0.5, height: 0.5 };
    const item = { id: 'i', label: 'i', kind: 'image' as const, x: 0.5, y: 0.5, width: 1, height: 1 };
    // a square picture in a 16:9 box leaves bands at the sides
    const [tl, tr] = itemCorners(box, item, 1);
    expect(tl.y).toBeCloseTo(0.25, 8);
    expect((tr.x - tl.x) * 16).toBeCloseTo(0.5 * 9, 8);
    const full = { ...item, src: 'x' };
    const outer = surface().corners;
    itemCorners(container('c2'), full, 16 / 9, outer).forEach((p, i) => {
      expect(p.x).toBeCloseTo(outer[i].x, 6);
      expect(p.y).toBeCloseTo(outer[i].y, 6);
    });
    expect(containerCorners(box)[2]).toEqual({ x: 0.75, y: 0.75 });
  });

  let n = 0;
  const makeId = (prefix: string) => `${prefix}-new-${n++}`;

  it('stores only the chosen surfaces and the containers they use', () => {
    const group = extractGroup(
      {
        containers: [container('c1'), container('c2')],
        mapping: {
          surfaces: [surface({ containerIds: ['c1'] }), surface({ id: 's2', src: '/media/a.png' })],
          strokes: [],
          notes: [],
        },
      },
      ['s1']
    );
    expect(group.mapping.surfaces.map((s) => s.id)).toEqual(['s1']);
    expect(group.containers.map((c) => c.id)).toEqual(['c1']);
  });

  it('gives every use of a group its own copy, so scenes do not affect each other', () => {
    const folder: SceneFolder = {
      id: 'f1',
      name: 'กล่องซ้าย',
      containers: [container('c1')],
      mapping: { surfaces: [surface({ containerIds: ['c1'] })], strokes: [], notes: [] },
      updatedAt: 0,
    };
    const a = instantiateGroup(folder, makeId);
    const b = instantiateGroup(folder, makeId);
    expect(a.mapping.surfaces[0].containerIds).toEqual([a.containers[0].id]);
    expect(a.mapping.surfaces[0].id).not.toBe(b.mapping.surfaces[0].id);
    expect(a.mapping.surfaces[0].group!.instanceId).not.toBe(b.mapping.surfaces[0].group!.instanceId);
    a.mapping.surfaces[0].corners[0].x = 0.99;
    expect(b.mapping.surfaces[0].corners[0].x).toBe(0.2);
    expect(folder.mapping.surfaces[0].corners[0].x).toBe(0.2);
  });
});

describe('posing a whole group', () => {
  const rect = (id: string, x: number, y: number, w: number, h: number): SceneMappingSurface =>
    surface({ id, corners: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] });
  const group = [rect('a', 0.3, 0.3, 0.1, 0.2), rect('b', 0.5, 0.35, 0.2, 0.3)];
  const box = groupBox(group);
  const length = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot((a.x - b.x) * 16, (a.y - b.y) * 9);

  it('leaves everything in place at rest', () => {
    const place = poseTransform(box, REST_POSE);
    group.forEach((s) => poseSurface(s, place).corners.forEach((p, i) => {
      expect(p.x).toBeCloseTo(s.corners[i].x, 10);
      expect(p.y).toBeCloseTo(s.corners[i].y, 10);
    }));
  });

  it('rolls around the middle of the group without distorting it', () => {
    const place = poseTransform(box, { ...REST_POSE, roll: 90 });
    const all = group.flatMap((s) => s.corners);
    const turned = all.map(place);
    for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) expect(length(turned[i], turned[j])).toBeCloseTo(length(all[i], all[j]), 8);
    // Clockwise: what was on the left is now on top
    expect(turned[0].y).toBeLessThan(turned[5].y);
    expect(place({ x: 0.5, y: 0.475 })).toEqual({ x: 0.5, y: 0.475 });
  });

  it('makes the side that turns away smaller: right for yaw, top for pitch', () => {
    const [tl, tr, br, bl] = box.map(poseTransform(box, { ...REST_POSE, yaw: 45 }));
    expect(length(tr, br)).toBeLessThan(length(tl, bl));
    const [tl2, tr2, br2, bl2] = box.map(poseTransform(box, { ...REST_POSE, pitch: 45 }));
    expect(length(tl2, tr2)).toBeLessThan(length(bl2, br2));
  });

  it('carries the picture and its mesh along exactly, and keeps every quad valid at the extremes', () => {
    const mesh = createMesh(3, 3);
    mesh.offsets[5] = { x: 0.08, y: -0.05 };
    const bent = { ...group[1], mesh };
    for (const roll of [0, 40, 180]) for (const yaw of [-75, 0, 75]) for (const pitch of [-75, 20, 75]) {
      const place = poseTransform(box, { x: 0.05, y: -0.02, scale: 1.4, roll, yaw, pitch });
      const posed = { ...bent, ...poseSurface(bent, place) };
      expect(isConvexQuad(posed.corners)).toBe(true);
      const at = surfaceProjector(posed)(0.4, 0.3);
      const expected = place(surfaceProjector(bent)(0.4, 0.3));
      expect(at.x).toBeCloseTo(expected.x, 6);
      expect(at.y).toBeCloseTo(expected.y, 6);
    }
  });

  it('keeps the middle of the group on the wall', () => {
    const pose = limitPose(box, { x: 9, y: -9, scale: 99, roll: 370, yaw: 200, pitch: -200 });
    expect(pose.x).toBeCloseTo(0.5, 10);
    expect(pose.y).toBeCloseTo(-0.475, 10);
    expect([pose.scale, pose.roll, pose.yaw, pose.pitch]).toEqual([5, 10, 75, -75]);
  });

  it('lifts a container onto a surface at the same place', () => {
    const container = { id: 'c', label: 'C', target: 'wall' as const, x: 0.4, y: 0.6, width: 0.2, height: 0.3, items: [] };
    const lifted = containerToSurface(container, 's');
    expect(lifted.surface.corners).toEqual(containerCorners(container));
    expect(lifted.surface.containerIds).toEqual(['c']);
    expect(containerCorners(lifted.container)).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
  });
});
