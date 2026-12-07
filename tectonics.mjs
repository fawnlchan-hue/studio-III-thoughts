import * as THREE from 'three';
import { defaultSlabStorey, maxSlabStorey, minSlabStorey } from './plan-core.mjs';

export const podiumKinds = { solid: 'Plain base', layered: 'Layered podium' };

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

export function podiumGlazingSurface(panes, ground) {
  const positions = [], indices = [];
  for (const { a, b, floor, top, followsGround, grade } of panes) {
    const segments = followsGround ? Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.4) : 1;
    const cap = top - .045;
    for (let j = 0; j < segments; j++) {
      const ends = [j / segments, (j + 1) / segments].map(at => ({ x: a.x + at * (b.x - a.x), z: a.z + at * (b.z - a.z) }));
      const floors = ends.map(({ x, z }) => followsGround ? ground(x, z, grade) + .06 : floor + .045);
      if (cap - Math.min(...floors) < .65) continue;
      const start = positions.length / 3;
      for (const [end, { x, z }] of ends.entries()) positions.push(x, Math.min(floors[end], cap), z, x, cap, z);
      indices.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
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
  if (shell) mesh.joins = storeySlabJoins(form, storey, projection, depth, orientation);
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
function storeySlabJoins(form, storey, projection, depth, orientation) {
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
  const joins = [];
  if (!facade) return slabJoinMesh(joins);
  for (let floor = firstFloor; floor * storey <= facade.limit; floor++) {
    joins.push({ ...facade, projection: projection - .015,
      bottom: form.y + (floor - 1) * storey, top: form.y + floor * storey - depth,
      lowerProjection: floor === 1 ? 0 : projection - .015 });
  }
  return slabJoinMesh(joins);
}

export function slabJoinMesh(joins) {
  const mesh = { positions: [], indices: [], flatShading: false };
  for (const join of joins) appendSlabJoin(mesh, join);
  return mesh;
}

const joinStations = [0, .04, .09, .15, .23, .33, .5, .67, .77, .85, .91, .96, 1];
const shoulder = Array.from({ length: 4 }, (_, i) => [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6)]);
const oppositeShoulder = shoulder.slice().reverse();
const flare = distance => Math.max(0, 1 - 2 * distance) ** 3;

function appendSlabJoin(mesh, { x, z, dx, dz, orientation, half, bottom, top, projection, lowerProjection = projection }) {
  const back = -.025, waist = projection * .48;
  const columns = 2 * shoulder.length + 2;
  const start = mesh.positions.length / 3;
  for (const [i, t] of joinStations.entries()) {
    const fromBottom = flare(t), fromTop = flare(1 - t);
    const y = bottom + (top - bottom) * t;
    const edge = half * (.32 + .68 * (fromBottom + fromTop));
    const front = waist + (lowerProjection - waist) * fromBottom + (projection - waist) * fromTop;
    const radius = Math.min(edge * .5, (front - back) * .78);
    const profile = [[-edge, back],
      ...shoulder.map(([across, forward]) => [-edge + radius * (1 - across), front - radius * (1 - forward)]),
      ...oppositeShoulder.map(([across, forward]) => [edge - radius * (1 - across), front - radius * (1 - forward)]),
      [edge, back]];
    for (const [s, out] of profile) {
      mesh.positions.push(x + s * dx + orientation * dz * out, y, z + s * dz - orientation * dx * out);
    }
    if (i === 0) continue;
    for (let column = 0; column < columns - 1; column++) {
      const a = start + (i - 1) * columns + column, b = a + columns;
      if (orientation > 0) mesh.indices.push(a, b, a + 1, a + 1, b, b + 1);
      else mesh.indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
}
