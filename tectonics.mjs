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
  const profile = [[0, 1], [.64, .96], [.85, 1.58], [1, 1 / .32]];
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
  const startsAtPodium = form.podium === 'layered';
  const firstFloor = startsAtPodium ? 1 : 2;
  for (const [i, a] of form.polygon.entries()) {
    const b = form.polygon[(i + 1) % form.polygon.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 2 || length <= (facade?.length ?? 0)) continue;
    const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
    const half = Math.min(1.8, length * .26);
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    const roof = [{ x: x - half * dx, z: z - half * dz }, { x: x + half * dx, z: z + half * dz }, ...form.wallRings[0].filter(({ x, z }) => {
      const along = (x - a.x) * dx + (z - a.z) * dz;
      return Math.abs(along - length / 2) < half && Math.abs((x - a.x) * dz - (z - a.z) * dx) < .002;
    })];
    const limit = Math.min(...roof.map(form.roofAt)) - .14;
    if (limit >= firstFloor * storey) facade = { x, z, dx, dz, orientation, length, half, limit };
  }
  if (!facade) return;
  for (let floor = firstFloor; floor * storey <= facade.limit; floor++) {
    appendSlabJoin(mesh, { ...facade, projection: projection - .015,
      bottom: form.y + (floor - 1) * storey, top: form.y + floor * storey - depth,
      lowerProjection: floor === 1 ? 0 : projection - .015 });
  }
}

export function slabJoinMesh(joins) {
  const mesh = { positions: [], indices: [] };
  for (const join of joins) appendSlabJoin(mesh, join);
  return mesh;
}

function appendSlabJoin(mesh, { x, z, dx, dz, orientation, half, bottom, top, projection, lowerProjection = projection }) {
  // Two slab edges bound three straight faces: the lower flare, the narrow web and the upper flare.
  const profile = [[0, 1, lowerProjection], [.23, .31, projection * .46],
    [.72, .36, projection * .5], [1, 1, projection]];
  const start = mesh.positions.length / 3;
  for (const [i, [t, width, front]] of profile.entries()) {
    const y = bottom + (top - bottom) * t;
    const edge = half * width;
    for (const [s, out] of [[-edge, -.025], [-edge, front], [edge, front], [edge, -.025]]) {
      mesh.positions.push(x + s * dx + orientation * dz * out, y, z + s * dz - orientation * dx * out);
    }
    if (i === 0) continue;
    for (let face = 0; face < 3; face++) {
      const a = start + (i - 1) * 4 + face, b = a + 4;
      mesh.indices.push(a, b, a + 1, a + 1, b, b + 1);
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
