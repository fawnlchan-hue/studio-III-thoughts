import { ShapeUtils, Vector2 } from 'three';
import { facadeOrientation, storeySlabSpec, storeySlabStrips } from './plan-core.mjs';
import { balconySlabRings } from './cell-massing.mjs';

export const podiumKinds = { solid: 'Plain base', layered: 'Layered podium' };

const faces = [0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,1,5,6,1,6,2,2,6,7,2,7,3,3,7,4,3,4,0];

export function podiumPostSurface(posts, closed = false) {
  const positions = [], indices = [];
  const stations = [0, .06, .13, .23, .35, .5, .65, .77, .87, .94, 1];
  const sides = 16;
  const shoulder = t => Math.max(0, 1 - t / .48) ** 2.6;
  for (const { x, y, z, top, cap, angle, tier } of posts) {
    const first = positions.length / 3;
    for (const [row, t] of stations.entries()) {
      const spread = shoulder(1 - t) + (tier > 0 ? shoulder(t) : 0);
      for (let side = 0; side < sides; side++) {
        const turn = side / sides * 2 * Math.PI;
        const star = .61 + .39 * ((1 + Math.cos(4 * turn)) / 2) ** 2;
        const radius = cap * (.31 * (1 - spread) + star * spread);
        positions.push(x + Math.cos(angle + turn) * radius, y + (top - y) * t, z + Math.sin(angle + turn) * radius);
        if (row) {
          const a = first + (row - 1) * sides + side, b = first + (row - 1) * sides + (side + 1) % sides;
          indices.push(a, a + sides, b, b, a + sides, b + sides);
        }
      }
    }
    if (closed) {
      const last = first + (stations.length - 1) * sides;
      for (let side = 1; side < sides - 1; side++) {
        indices.push(first, first + side, first + side + 1, last, last + side + 1, last + side);
      }
    }
  }
  return { positions, indices, flatShading: false };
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

const exposedSlabFaces = faces.slice(0, -6); // The massing wall closes the inner side of the slab edge.

export function storeySlabMesh(form) {
  const mesh = { positions: [], indices: [] };
  const spec = storeySlabSpec(form.storeySlabs);
  if (!spec) return mesh;
  const strips = storeySlabStrips(form, spec);
  if (form.balconyBounds) {
    for (const [top, edges] of Map.groupBy(strips, strip => strip.top)) {
      const surfaces = balconySlabRings(form, edges.map(edge => edge.polygon));
      for (const rings of surfaces) addBalconyStrip(mesh, rings, edges[0].bottom, top);
    }
  } else for (const { polygon, bottom, top } of strips) {
    const offset = mesh.positions.length / 3;
    for (const y of [bottom, top]) for (const { x, z } of polygon) mesh.positions.push(x, y, z);
    mesh.indices.push(...exposedSlabFaces.map(index => index + offset));
  }
  if (spec.shell) mesh.joins = storeySlabJoins(form, spec.storey, Math.min(spec.projection, .26), spec.depth, facadeOrientation(form.polygon));
  return mesh;
}

function addBalconyStrip(mesh, rings, bottom, top) {
  const [outer, ...holes] = rings.map(ring => ring.map(({ x, z }) => new Vector2(x, z)));
  const faces = ShapeUtils.triangulateShape(outer, holes);
  if (!faces.length) return;
  const offset = mesh.positions.length / 3;
  const points = [outer, ...holes].flat();
  for (const y of [bottom, top]) for (const { x, y: z } of points) mesh.positions.push(x, y, z);
  const count = points.length;
  for (const [a, b, c] of faces) {
    mesh.indices.push(offset + a, offset + b, offset + c, offset + c + count, offset + b + count, offset + a + count);
  }
  let start = offset;
  for (const ring of [outer, ...holes]) {
    for (let i = 0; i < ring.length; i++) {
      const a = start + i, b = start + (i + 1) % ring.length;
      mesh.indices.push(a, b + count, b, a, a + count, b + count);
    }
    start += ring.length;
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
