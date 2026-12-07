import { ShapeUtils, Vector2 } from 'three';
import { facadeOrientation, storeySlabSpec } from './plan-core.mjs';
import { storeySlabPlates } from './cell-massing.mjs';

export const podiumKinds = { solid: 'Plain base', layered: 'Layered podium' };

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

export function storeySlabMesh(form) {
  const mesh = { positions: [], indices: [] };
  const spec = storeySlabSpec(form.storeySlabs);
  if (!spec) return mesh;
  for (const { paths, top, depth } of storeySlabPlates(form)) {
    addSlabPlate(mesh, paths, top - depth, top);
  }
  if (spec.shell) mesh.joins = storeySlabJoins(form, spec);
  return mesh;
}

function addSlabPlate(mesh, paths, bottom, top) {
  const [outer, ...holes] = paths.map(ring => ring.map(({ X, Y }) => new Vector2(X / 1000, Y / 1000)));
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
function storeySlabJoins(form, { storey, projection, depth }) {
  const { pattern, direction } = form.storeySlabs;
  const staggered = pattern === 'staggered', diagonal = pattern === 'diagonal';
  const orientation = facadeOrientation(form.polygon);
  const startsAtPodium = form.podium === 'layered';
  const firstFloor = startsAtPodium ? 1 : 2;
  const minWidth = staggered || diagonal ? 3.5 : 2;
  const facades = form.terraceGuide ? [form.terraceGuide] : form.polygon.map((a, i) => {
    const b = form.polygon[(i + 1) % form.polygon.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const preference = staggered && direction ? orientation * ((b.z - a.z) * direction.x - (b.x - a.x) * direction.z) : 0;
    return { x: a.x, z: a.z, length, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length, orientation, score: length + .35 * preference };
  }).filter(edge => edge.length >= minWidth).sort((a, b) => b.score - a.score);
  for (const facade of facades) {
    const { length, dx, dz } = facade;
    const half = staggered ? Math.min(5.5, length * .4) : diagonal ? Math.min(2.8, length * .2) : Math.min(1.8, length * .26);
    const arm = floor => staggered ? (floor % 2 ? [.24, 1] : [1, .24]) : [1, 1];
    const last = Math.floor((form.height - .14) / storey);
    const reach = Math.min(projection, diagonal || staggered ? .55 : .26) - .015;
    const cutAt = floor => form.terraceBands?.findLast(band => band.lower <= floor * storey + .00001)?.cut ?? 0;
    const pointAt = station => ({ x: facade.x + station * dx, z: facade.z + station * dz });
    const station = floor => {
      const arms = arm(floor);
      const target = diagonal ? length * (.16 + .65 * floor / Math.max(1, last))
        : length * (form.terraceGuide ? .61 : .5) + (staggered ? half * (floor % 2 ? .11 : -.11) : 0);
      return Math.min(length - half * arms[1] - .02, Math.max(target, Math.max(0, cutAt(floor)) + half * arms[0] + .02));
    };
    const breaks = form.wallRings[0].filter(({ x, z }) =>
      Math.abs((x - facade.x) * dz - (z - facade.z) * dx) < .002);
    const joins = [];
    for (let floor = firstFloor; floor <= last; floor++) {
      const lower = station(floor - 1), upper = station(floor);
      const lowerArms = arm(floor - 1), upperArms = arm(floor);
      const from = Math.min(lower - half * lowerArms[0], upper - half * upperArms[0]);
      const to = Math.max(lower + half * lowerArms[1], upper + half * upperArms[1]);
      const roofPoints = [pointAt(from), pointAt(to), ...breaks.filter(({ x, z }) => {
        const along = (x - facade.x) * dx + (z - facade.z) * dz;
        return along > from && along < to;
      })];
      if (from < cutAt(floor - 1) - .01 || upper - half * upperArms[0] < cutAt(floor) - .01
        || roofPoints.some(point => form.roofAt(point) < floor * storey + .14)) break;
      joins.push({ ...facade, ...pointAt(lower), half, projection: reach, sweep: upper - lower, lowerArms, upperArms,
        bottom: form.y + (floor - 1) * storey, top: form.y + floor * storey - depth,
        lowerProjection: floor === 1 ? 0 : reach });
    }
    if (joins.length) return slabJoinMesh(joins);
  }
  return slabJoinMesh([]);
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

function appendSlabJoin(mesh, { x, z, dx, dz, orientation, half, bottom, top, projection, lowerProjection = projection,
  sweep = 0, lowerArms = [1, 1], upperArms = [1, 1] }) {
  const back = -.025, waist = projection * .48;
  const spine = .22 + .10 * Math.min(...lowerArms, ...upperArms);
  const columns = 2 * shoulder.length + 2;
  const start = mesh.positions.length / 3;
  for (const [i, t] of joinStations.entries()) {
    const fromBottom = flare(t), fromTop = flare(1 - t);
    const y = bottom + (top - bottom) * t;
    const width = side => half * (spine + (lowerArms[side] - spine) * fromBottom + (upperArms[side] - spine) * fromTop);
    const left = width(0), right = width(1);
    const center = sweep * t;
    const front = waist + (lowerProjection - waist) * fromBottom + (projection - waist) * fromTop;
    const radius = Math.min(left * .5, right * .5, (front - back) * .78);
    const profile = [[-left, back],
      ...shoulder.map(([across, forward]) => [-left + radius * (1 - across), front - radius * (1 - forward)]),
      ...oppositeShoulder.map(([across, forward]) => [right - radius * (1 - across), front - radius * (1 - forward)]),
      [right, back]];
    for (const [s, out] of profile) {
      mesh.positions.push(x + (center + s) * dx + orientation * dz * out, y, z + (center + s) * dz - orientation * dx * out);
    }
    if (i === 0) continue;
    for (let column = 0; column < columns - 1; column++) {
      const a = start + (i - 1) * columns + column, b = a + columns;
      if (orientation > 0) mesh.indices.push(a, b, a + 1, a + 1, b, b + 1);
      else mesh.indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
}
