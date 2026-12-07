import * as THREE from 'three';
import { defaultSlabStorey, maxSlabStorey, minSlabStorey } from './plan-core.mjs';

export const podiumKinds = { solid: 'Plain base', layered: 'Layered podium' };
export const screenKinds = { none: 'No screen', shade: 'Shade fins', perforated: 'Perforated panels', view: 'Viewing gaps' };

const cube = [
  [-.5,-.5,-.5], [.5,-.5,-.5], [.5,-.5,.5], [-.5,-.5,.5],
  [-.5,.5,-.5], [.5,.5,-.5], [.5,.5,.5], [-.5,.5,.5],
];
const faces = [0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,1,5,6,1,6,2,2,6,7,2,7,3,3,7,4,3,4,0];

export function podiumPostSurface(posts) {
  const positions = [], indices = [];
  const profile = [[0, 1], [.53, .95], [.76, 1.25], [.91, 1.97], [1, 1 / .32]];
  for (const { x, y, z, top, polygon } of posts) {
    const first = positions.length / 3, sides = polygon.length;
    for (const [t, spread] of profile) {
      for (const point of polygon) positions.push(x + (point.x - x) * spread, y + (top - y) * t, z + (point.z - z) * spread);
    }
    for (let ring = 0; ring < profile.length - 1; ring++) for (let side = 0; side < sides; side++) {
      const a = first + ring * sides + side, b = first + ring * sides + (side + 1) % sides;
      indices.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  return { positions, indices };
}

export function podiumGlazingSurface(bases, ground) {
  const positions = [], indices = [];
  for (const { polygon, holes, top, grade } of bases) for (const ring of [polygon, ...holes]) {
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length];
      const segments = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3.3));
      for (let j = 0; j < segments; j++) {
        const ends = [j / segments, (j + 1) / segments].map(at => ({ x: a.x + at * (b.x - a.x), z: a.z + at * (b.z - a.z) }));
        const floors = ends.map(({ x, z }) => ground(x, z, grade) + .06);
        if (top - Math.min(...floors) < .65) continue;
        const start = positions.length / 3;
        for (const [end, { x, z }] of ends.entries()) positions.push(x, Math.min(floors[end], top), z, x, top, z);
        indices.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
      }
    }
  }
  return { positions, indices, glazing: true };
}

const slabProfiles = { apartments: [.24, .26, true], row: [.19, .23, true], detached: [.12, .19, true], shallow: [.10, .22], projecting: [.30, .3] };
const exposedSlabFaces = faces.slice(0, -6); // The massing wall closes the inner side of the slab edge.

export function storeySlabMesh(form) {
  const mesh = { positions: [], indices: [] };
  if (!Object.hasOwn(slabProfiles, form.storeySlabs?.profile)) return mesh;
  const [projection, depth, shell] = slabProfiles[form.storeySlabs.profile];
  const storey = THREE.MathUtils.clamp(form.storeySlabs.height ?? defaultSlabStorey, minSlabStorey, maxSlabStorey);
  const orientation = Math.sign(THREE.ShapeUtils.area(form.polygon.map(({ x, z }) => new THREE.Vector2(x, z))));
  for (const ring of form.wallRings) {
    const normals = ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: orientation * (b.z - a.z) / length, z: orientation * (a.x - b.x) / length };
    });
    const corners = normals.map((next, i) => {
      const prev = normals[(i + ring.length - 1) % ring.length];
      const scale = projection / Math.max(.65, 1 + prev.x * next.x + prev.z * next.z);
      return { x: ring[i].x + (prev.x + next.x) * scale, z: ring[i].z + (prev.z + next.z) * scale };
    });
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      const a = ring[i], b = ring[j];
      for (let level = storey; level + .12 < Math.max(a.roof, b.roof); level += storey) {
        const bottom = level - depth;
        // Clip the storey edge wherever the roof or the ground meets it along a sloping façade.
        const belowRoof = facingInterval(a.roof - level - .12, b.roof - level - .12);
        const aboveGround = facingInterval(bottom - (a.base ?? 0) - .10, bottom - (b.base ?? 0) - .10);
        if (!belowRoof || !aboveGround) continue;
        const start = Math.max(belowRoof[0], aboveGround[0]);
        const end = Math.min(belowRoof[1], aboveGround[1]);
        if ((end - start) * Math.hypot(b.x - a.x, b.z - a.z) < .01) continue;
        const edge = [interpolate(a, b, start), interpolate(corners[i], corners[j], start),
          interpolate(corners[i], corners[j], end), interpolate(a, b, end)];
        const offset = mesh.positions.length / 3;
        for (const y of [bottom, level]) for (const { x, z } of edge) mesh.positions.push(x, form.y + y, z);
        mesh.indices.push(...exposedSlabFaces.map(index => index + offset));
      }
    }
  }
  if (shell) connectSlabEdges(mesh, form, storey, projection, depth, orientation);
  return mesh;

  function facingInterval(a, b) {
    if (a >= 0 && b >= 0) return [0, 1];
    if (a < 0 && b < 0) return null;
    const crossing = a / (a - b);
    return a < 0 ? [crossing, 1] : [0, crossing];
  }

  function interpolate(a, b, t) {
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }
}

function connectSlabEdges(mesh, form, storey, projection, depth, orientation) {
  let facade;
  for (const [i, a] of form.polygon.entries()) {
    const b = form.polygon[(i + 1) % form.polygon.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 2 || length <= (facade?.length ?? 0)) continue;
    const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
    const half = Math.min(1.8, length * .26);
    const point = (along, out = 0) => ({ x: a.x + along * dx + orientation * dz * out, z: a.z + along * dz - orientation * dx * out });
    const center = length * .5, width = half * 1.32;
    const roof = [point(center - width), point(center + width), ...form.wallRings[0].filter(({ x, z }) => {
      const along = (x - a.x) * dx + (z - a.z) * dz;
      return Math.abs(along - center) < width && Math.abs((x - a.x) * dz - (z - a.z) * dx) < .002;
    })];
    facade = { length, half, point, center, limit: Math.min(...roof.map(form.roofAt)) - .14 };
  }
  if (!facade) return;
  const { half, point, center, limit } = facade;
  const profile = [[0, .86], [.16, .48], [.40, .27], [.64, .34], [.84, .59], [1, 1]];
  for (let floor = 1; floor * storey <= limit; floor++) {
    const start = mesh.positions.length / 3;
    const lower = (floor - 1) * storey, upper = floor * storey - depth;
    const sweep = floor % 2 ? half * .31 : -half * .31;
    for (const [i, [t, width]] of profile.entries()) {
      const y = form.y + lower + (upper - lower) * t;
      const centerline = center + sweep * (2 * t - 1);
      const left = centerline - half * width, right = centerline + half * width;
      const face = projection - .012 + .08 * Math.sin(Math.PI * t);
      for (const [s, out] of [[left, .008], [left, face], [centerline, face + .06 * Math.sin(Math.PI * t)], [right, face], [right, .008]]) {
        const { x, z } = point(s, out);
        mesh.positions.push(x, y, z);
      }
      if (!i) continue;
      for (let column = 0; column < 4; column++) {
        const a = start + (i - 1) * 5 + column, b = a + 5;
        mesh.indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
}

export function tectonicMesh(form, pathIsClear) {
  const { polygon, y, screen = 'none', openness = 55 } = form;
  const mesh = { positions: [], indices: [] };
  if (screen === 'none') return mesh;
  const orientation = Math.sign(polygon.reduce((area, point, index) => {
    const next = polygon[(index + 1) % polygon.length];
    return area + point.x * next.z - next.x * point.z;
  }, 0));
  const edges = polygon.map((a, index) => {
    const b = polygon[(index + 1) % polygon.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = orientation * (b.z - a.z) / length, nz = -orientation * (b.x - a.x) / length;
    return { length, turn: -Math.atan2(b.z - a.z, b.x - a.x), point: (t, offset = 0) =>
      ({ x: a.x + (b.x - a.x) * t + nx * offset, z: a.z + (b.z - a.z) * t + nz * offset }) };
  }).filter(edge => edge.length >= 2.5);

  function box(x, y, z, width, height, depth, rotation) {
    if (height <= .1) return;
    const offset = mesh.positions.length / 3;
    for (const [a, b, c] of cube) {
      const vertex = new THREE.Vector3(a * width, b * height, c * depth).applyQuaternion(rotation);
      mesh.positions.push(x + vertex.x, y + vertex.y, z + vertex.z);
    }
    mesh.indices.push(...faces.map(index => index + offset));
  }

  const score = edge => edge.length + ([2, 5, 9].some(offset => {
    const p = edge.point(.5, offset);
    return !pathIsClear(p.x, p.z);
  }) ? 25 : 0);
  const edge = edges.slice().sort((a, b) => score(b) - score(a))[0];
  if (!edge) return mesh;
  const bays = Math.max(3, Math.min(12, Math.round(edge.length / 1.65)));
  const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), edge.turn);
  const base = y + .2;
  const height = Math.min(4.8, form.height * .65);
  const width = edge.length / bays * (1 - openness / 100);
  for (let i = 0; i < bays; i++) {
    const at = (i + .5) / bays;
    if (screen === 'view' && Math.abs(at - .5) <= openness / 250) continue;
    const p = edge.point(at, .05);
    const half = (1 - openness / 100) / (2 * bays);
    if ([edge.point(at - half, .05), p, edge.point(at + half, .05)].some(point => !pathIsClear(point.x, point.z))) continue;
    if (screen === 'perforated') {
      box(p.x, base + height * .16, p.z, width, height * .32, .16, rotation);
      box(p.x, base + height * .83, p.z, width, height * .34, .16, rotation);
    } else box(p.x, base + height * .5, p.z, width, height, screen === 'shade' ? .48 : .20, rotation);
  }
  return mesh;
}
