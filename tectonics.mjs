import { ShapeUtils, Vector2 } from 'three';
import Clipper from './vendor/clipper.mjs';
import { commercialFrontage, commercialFrontages, facadeOrientation, storeySlabSpec } from './plan-core.mjs';
import { storeySlabPlates } from './cell-massing.mjs';

export const podiumKinds = { solid: 'Plain base', lifted: 'Lifted podium', layered: 'Layered podium' };

export function podiumPostSurface(posts, closed = false) {
  return podiumPostMesh(posts, closed);
}

export function printPodiumPostSurface(posts, scale) {
  return podiumPostMesh(posts, true, scale);
}

export const printColumnSides = 32;
export const printColumnRadius = scale => 1.001 * scale / (1000 * Math.cos(Math.PI / printColumnSides));

export function selectPrintPosts(posts, scale) {
  if (!(scale >= 1000)) return posts;
  const stacks = Map.groupBy(posts, ({ x, z }) => Math.round(x * 10) + ':' + Math.round(z * 10));
  const stations = [...stacks.values()].map(stack => ({
    stack, x: stack[0].x, z: stack[0].z,
    bearing: stack.some(post => post.spanSupport), height: stack.reduce((sum, post) => sum + post.top - post.y, 0),
  }));
  stations.sort((a, b) => Number(b.bearing) - Number(a.bearing) || b.height - a.height);
  const kept = [];
  for (const station of stations) {
    if (kept.every(other => Math.hypot(station.x - other.x, station.z - other.z) >= 4.8
      || !other.stack.some(a => station.stack.some(b => a.y < b.top - .02 && b.y < a.top - .02)))) kept.push(station);
  }
  return kept.flatMap(({ stack }) => stack);
}

function podiumPostMesh(posts, closed, printScale) {
  const positions = [], indices = [];
  const stations = printScale ? [0, 1] : [0, .06, .13, .23, .35, .5, .65, .77, .87, .94, 1];
  const sides = printScale ? printColumnSides : 16;
  // Measure the minimum across the STL facets, with allowance for vertex rounding.
  const printRadius = printScale ? printColumnRadius(printScale) : 0;
  for (const { x, y, z, top, cap, depth = cap, angle, straight, footing, waist = .36 } of posts) {
    const first = positions.length / 3;
    const dx = printScale ? 1 : Math.cos(angle), dz = printScale ? 0 : Math.sin(angle);
    const onFooting = !printScale && !straight && footing - y > .25 && top - footing > .45;
    const floor = onFooting ? footing : y;
    const profile = stations.map(t => ({ t, height: floor + (top - floor) * t }));
    if (onFooting) profile.unshift({ height:y, plinth:true }, { height:floor, plinth:true });
    for (const [row, { t = 0, height, plinth }] of profile.entries()) {
      const spread = columnFlare(1 - t) + columnFlare(t);
      for (let side = 0; side < sides; side++) {
        const turn = side / sides * 2 * Math.PI;
        const star = .61 + .39 * ((1 + Math.cos(4 * turn)) / 2) ** 2;
        const radius = plinth ? Math.max(.62, waist) : straight ? 1 : waist * (1 - spread) + star * spread;
        const u = Math.cos(turn) * (printScale ? printRadius : cap * radius);
        const v = Math.sin(turn) * (printScale ? printRadius : depth * radius);
        positions.push(x + dx * u - dz * v, height, z + dz * u + dx * v);
        if (row) {
          const a = first + (row - 1) * sides + side, b = first + (row - 1) * sides + (side + 1) % sides;
          indices.push(a, a + sides, b, b, a + sides, b + sides);
        }
      }
    }
    if (closed) {
      const last = first + (profile.length - 1) * sides;
      for (let side = 1; side < sides - 1; side++) {
        indices.push(first, first + side, first + side + 1, last, last + side + 1, last + side);
      }
    }
  }
  return { positions, indices, flatShading: false };
}

export function podiumGlazingSurface(panes, ground) {
  const positions = [], indices = [];
  for (const { a, b, floor, top, followsGround, grade, shopfront } of panes) {
    const segments = followsGround ? Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.4) : 1;
    const cap = top - .045;
    for (let j = 0; j < segments; j++) {
      const ends = [j / segments, (j + 1) / segments].map(at => ({ x: a.x + at * (b.x - a.x), z: a.z + at * (b.z - a.z) }));
      const floors = ends.map(({ x, z }) => followsGround
        ? (shopfront ? ground(x, z, grade) + .16 : Math.max(floor, ground(x, z, grade)) + .06)
        : floor + .045);
      if (cap - Math.min(...floors) < .65) continue;
      const start = positions.length / 3;
      for (const [end, { x, z }] of ends.entries()) positions.push(x, Math.min(floors[end], cap), z, x, cap, z);
      indices.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
    }
  }
  return { positions, indices, glazing: true };
}

export function* commercialPodiumSurfaces(panes, ground) {
  for (const [program, bays] of Map.groupBy(panes, pane => pane.program)) {
    const style = commercialFrontages[program];
    const keepStudyColor = bays.some(bay => bay.shopfront);
    yield [style.glass, { ...podiumGlazingSurface(bays, ground), keepStudyColor }];
    const trim = { positions: [], indices: [] }, fascia = { positions: [], indices: [] };
    for (const { a, b, nx, nz, floor, top, followsGround, grade, tier, shopfront } of bays) {
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const atGrade = shopfront && followsGround;
      const low = followsGround
        ? (atGrade ? Math.max(ground(a.x, a.z, grade), ground(b.x, b.z, grade)) + .225
          : Math.max(floor, ground(a.x, a.z, grade), ground(b.x, b.z, grade)) + .08)
        : floor + .05;
      const high = top - .05;
      if (high - low < .7) continue;
      const edge = Math.min(.19, .07 / length);
      const header = high - Math.min(shopfront ? .72 : .52, (high - low) * .24);
      const rail = (start, end, bottom, cap, mesh = trim, projection = .04) => {
        const i = mesh.positions.length / 3;
        for (const t of [start, end]) {
          const x = a.x + (b.x - a.x) * t + nx * projection, z = a.z + (b.z - a.z) * t + nz * projection;
          const fall = atGrade ? Math.min(0, ground(x, z, grade) + .225 - low) : 0;
          mesh.positions.push(x, bottom <= low + .025 ? bottom + fall : bottom, z, x, cap <= low + .25 ? cap + fall : cap, z);
        }
        mesh.indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
      };
      rail(0, edge, low, high);
      rail(1 - edge, 1, low, high);
      rail(0, 1, low, low + .045);
      rail(0, 1, header - .025, header + .025);
      if (shopfront && length >= 2.35 && header - low >= 2.1) {
        const left = .5 - .48 / length, right = .5 + .48 / length;
        const lintel = Math.min(header - .05, low + 2.4);
        rail(left - edge * .46, left + edge * .46, low, header);
        rail(right - edge * .46, right + edge * .46, low, header);
        rail(left, right, lintel - .033, lintel + .033);
        rail(right - .17 / length, right - .09 / length, low + .87, low + 1.15, trim, .10);
        rail(0, left, low, low + .22, fascia, .065);
        rail(right, 1, low, low + .22, fascia, .065);
      } else {
        for (let j = 1; j < style.divisions; j++) {
          const t = j / style.divisions;
          rail(t - edge * .34, t + edge * .34, low, header);
        }
      }
      rail(0, 1, high - (shopfront ? .42 : tier ? .09 : .23), high, fascia, .065);
      if (!tier && style.awning && high - low >= 2.55) {
        const i = fascia.positions.length / 3;
        for (const { x, z } of [a, b]) {
          fascia.positions.push(x + nx * .045, high - .09, z + nz * .045,
            x + nx * style.awning, high - .24, z + nz * style.awning);
        }
        fascia.indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
        rail(0, 1, high - .33, high - .24, fascia, style.awning);
      }
    }
    yield [style.trim, { ...trim, keepStudyColor }];
    yield [style.fascia, { ...fascia, keepStudyColor }];
  }
}

export function* commercialFacadeSurfaces(form, ground) {
  const type = form.commercialType;
  const lifted = form.liftedFrontage;
  const program = commercialFrontage(type, lifted ? 0 : 1, 0);
  const spec = storeySlabSpec(form.storeySlabs);
  if (!program || !lifted && (!spec || !['office', 'hotel'].includes(program))) return;
  if (form.terraceBands) {
    for (const { shape } of form.terraceBands) yield* commercialFacadeSurfaces({ ...shape, commercialType: type, storeySlabs: form.storeySlabs }, ground);
    return;
  }
  const ring = form.polygon, orientation = facadeOrientation(ring);
  const storey = lifted ? form.height : spec.storey;
  const panes = [];
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 1.9) continue;
    const nx = orientation * (b.z - a.z) / length, nz = -orientation * (b.x - a.x) / length;
    const count = Math.max(1, Math.round(length / (lifted ? commercialFrontages[program].bay : program === 'hotel' ? 3.4 : 4.7)));
    const along = t => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    for (let j = 0; j < count; j++) {
      const pier = lifted ? .11 : program === 'hotel' ? .20 : .064;
      const left = (j + pier) / count, right = (j + 1 - pier) / count;
      const start = along(left), end = along(right);
      const roof = lifted ? form.height + Math.min(a.base ?? 0, b.base ?? 0)
        : Math.min(...[start, along((left + right) / 2), end].map(form.roofAt));
      const limit = lifted ? 1 : Math.ceil(roof / storey);
      for (let level = 0; level < limit; level++) {
        const floor = form.y + level * storey + (lifted ? 0 : program === 'hotel' ? .61 : .30);
        const top = form.y + Math.min((level + 1) * storey - (lifted ? .30 : .22), roof - .13);
        if (top - floor < 1.05) continue;
        const project = ({ x, z }) => ({ x: x + nx * .025, z: z + nz * .025 });
        const frontage = lifted ? commercialFrontage(type, 0, j) : program;
        panes.push({ a: project(start), b: project(end), nx, nz, program: frontage, floor, top, tier: lifted ? 0 : level + 1,
          followsGround: lifted, grade: form.y });
      }
    }
  }
  yield* commercialPodiumSurfaces(panes, ground);
}

export function slabPlateMesh(plates) {
  const mesh = { positions: [], indices: [] };
  for (const { paths, top, depth } of plates) {
    addSlabPlate(mesh, paths, top - depth, top);
  }
  return mesh;
}

export function* atriumSurfaces({ program, floor, ceiling, room, posts, enclosure }) {
  const finishes = new Map();
  const { at, width, depth } = room;
  const halfWidth = width / 2, halfDepth = depth / 2;
  const stone = '#ddd9cf', metal = '#647c80', timber = '#b08967';

  function solid(color, outline, bottom, top, renderRole = 'detail', holes = []) {
    if (!finishes.has(color)) finishes.set(color, { positions: [], indices: [], renderRole, keepStudyColor: true });
    const rings = [outline, ...holes].map(ring => ring.map(([x, z]) => ({ X: x * 1000, Y: z * 1000 })));
    if (!Clipper.Clipper.Orientation(rings[0])) rings[0].reverse();
    for (const ring of rings.slice(1)) if (Clipper.Clipper.Orientation(ring)) ring.reverse();
    addSlabPlate(finishes.get(color), rings, floor + bottom, floor + top);
  }
  function box(color, x, z, w, d, bottom, top) {
    solid(color, rectangle(x, z, w, d), bottom, top);
  }
  function rectangle(x, z, w, d) {
    return [at(x - w / 2, z - d / 2), at(x + w / 2, z - d / 2),
      at(x + w / 2, z + d / 2), at(x - w / 2, z + d / 2)];
  }
  const ellipse = (point, x, z, w, d, turn = 0, lobed = false) => Array.from({ length: 12 }, (_, i) => {
    const a = 2 * Math.PI * i / 12;
    const taper = lobed ? 1 + .12 * Math.sin(3 * a + .8) : 1;
    const u = w / 2 * Math.cos(a) * taper, v = d / 2 * Math.sin(a) * taper;
    return point(x + u * Math.cos(turn) - v * Math.sin(turn), z + u * Math.sin(turn) + v * Math.cos(turn));
  });
  function rail(a, b, w, bottom, top) {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < .025) return;
    const dx = (b.z - a.z) * w / (2 * length), dz = (a.x - b.x) * w / (2 * length);
    solid(metal, [[a.x - dx, a.z - dz], [b.x - dx, b.z - dz], [b.x + dx, b.z + dz], [a.x + dx, a.z + dz]], bottom, top);
  }
  const clear = ceiling - floor;
  const outdoor = program === 'garden';
  const panes = [];
  for (const ring of enclosure) for (const [i, first] of ring.entries()) {
    const last = ring[(i + 1) % ring.length];
    const a = { x: first.X / 1000, z: first.Y / 1000 }, b = { x: last.X / 1000, z: last.Y / 1000 };
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < .001) continue;
    panes.push({ a, b, floor, top: outdoor ? floor + 1.1 : ceiling });
    if (outdoor) rail(a, b, .062, 1.04, 1.1);
    const bays = Math.max(1, Math.ceil(length / (outdoor ? 2.5 : 3.5)));
    if (length < .45) continue;
    for (let j = 0; j < bays; j++) {
      const t = (j + .5) / bays;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      const w = .038;
      solid(metal, [[x-w,z-w],[x+w,z-w],[x+w,z+w],[x-w,z+w]], 0, outdoor ? 1.06 : clear);
    }
  }
  for (const post of posts) solid('#f1eee6', ellipse((x,z) => [x,z], post.x, post.z, 2 * post.cap, 2 * post.cap),
    post.y - floor, post.top - floor);

  function bench(x, z, w) {
    box(metal, x - w * .38, z, .12, .44, .045, .43);
    box(metal, x + w * .38, z, .12, .44, .045, .43);
    box(timber, x, z, w, .52, .42, .5);
  }
  function basin(x, z, w, d, color, turn = 0) {
    const rim = ellipse(at, x, z, w, d, turn);
    const water = ellipse(at, x, z, w - .34, d - .34, turn);
    solid(stone, rim, .025, .42, 'detail', [water]);
    solid(color, water, .045, .26, 'poolWater');
  }
  if (outdoor) {
    for (const [x, z, size, turn] of [[-width * .27, depth * .08, 1, .38], [width * .25, -depth * .25, .83, -.31]]) {
      const w = Math.min(4.6, width * .36) * size, d = Math.min(3.4, depth * .33) * size;
      solid(stone, ellipse(at, x, z, w, d, turn, true), .015, .33);
      solid('#7a925d', ellipse(at, x, z, w * .87, d * .84, turn, true), .33, .38, 'planting');
      for (const [u, v, h] of [[-.18, .09, .91], [.11, -.17, .67], [.23, .13, .76]]) {
        const crown = Math.min(w, d) * .47;
        solid('#536c49', ellipse(at, x + w * u, z + d * v, crown, crown * .83), .36, h, 'planting');
      }
    }
    bench(-width * .22, -depth * .3, 1.75);
    const x = width * .22, z = depth * .17;
    solid(metal, ellipse(at, x, z, .12, .12), .04, .76);
    solid(timber, ellipse(at, x, z, .91, .91), .73, .81);
    bench(x, z - .83, 1.38);
    bench(x, z + .83, 1.38);
  } else if (program === 'pool') {
    const length = Math.min(18, width - 1.8), waterWidth = Math.min(6.4, depth * .42);
    const z = -depth * .18;
    box('#c4d5d7', 0, -.55, width - .35, depth - 1.45, .015, .06);
    const water = rectangle(0, z, length, waterWidth);
    solid(stone, rectangle(0, z, length + .36, waterWidth + .36), .06, .39, 'detail', [water]);
    solid('#4a9cae', water, .08, .235, 'poolWater');
    for (const side of [-1, 1]) {
      solid('#bde6e8', rectangle(0, z + side * waterWidth * .21, length * .87, .055), .235, .243, 'poolLane');
      bench(side * width * .25, depth * .22, 1.55);
    }
  } else if (program === 'spa') {
    box('#b69477', 0, -.55, width - .65, depth - 1.5, .015, .06);
    basin(-width * .24, -depth * .18, Math.min(3.6, width * .37), Math.min(3, depth * .42), '#649da2', .12);
    basin(width * .24, -depth * .13, Math.min(3.2, width * .32), Math.min(2.6, depth * .37), '#8cb7b9', -.26);
    bench(-width * .27, depth * .24, 1.74);
    bench(width * .27, depth * .24, 1.74);
  } else {
    box('#b9a68f', 0, -.55, width - .5, depth - 1.45, .015, .055);
    const stations = Math.min(5, Math.floor(width / 1.65));
    for (let i = 0; i < stations; i++) {
      const x = (i + .5) * (width - 1.2) / stations - halfWidth + .6;
      const z = -halfDepth + 1.35;
      box(metal, x, z, .85, 1.77, .055, .22);
      box('#394e55', x, z, .65, 1.38, .22, .245);
      for (const side of [-1, 1]) box(metal, x + side * .34, z - .54, .06, .08, .18, 1.13);
      box(metal, x, z - .54, .76, .24, 1.09, 1.2);
    }
    for (const side of [-1, 1]) box('#769397', side * width * .23, depth * .11, .82, 1.75, .06, .1);
  }
  yield* finishes;
  yield ['#afcbd2', { ...podiumGlazingSurface(panes), opacity: outdoor ? .16 : .26, renderRole: 'glazing', keepStudyColor: true }];
}

export function storeySlabMesh(form, includePlates = true, separateDetails = false) {
  const plates = storeySlabPlates(form);
  const mesh = slabPlateMesh(includePlates ? plates : []);
  const spec = storeySlabSpec(form.storeySlabs);
  if (!spec) return mesh;
  if (spec.shell) Object.assign(mesh, storeySlabJoins(form, spec, plates, separateDetails));
  if (form.storeySlabs.profile === 'row') mesh.panes = rowHousingGlazing(form, spec, plates);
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

function rowHousingGlazing(form, { storey }, plates) {
  const panes = { positions: [], indices: [], glazing: true, renderRole: 'glazing' };
  for (const { x, z, dx, dz, orientation, length } of shellFacades(form.polygon)) {
    const count = Math.max(1, Math.round(length / 4.9));
    const width = length / count;
    const pointAt = s => ({ x: x + s * dx, z: z + s * dz });
    for (const [index, { top, depth }] of plates.entries()) {
      const lower = plates[index - 1]?.top ?? form.y;
      if (Math.abs(top - lower - storey) > .01) continue;
      for (let unit = 0; unit < count; unit++) {
        const from = width * unit + .23, to = width * (unit + 1) - .23;
        const sill = lower + .45, head = top - depth - .28;
        if (head - sill < .65 || [from, (from + to) / 2, to].some(s => form.y + form.roofAt(pointAt(s)) < top + .1)) continue;
        const first = panes.positions.length / 3;
        for (const [s, y] of [[from, sill], [to, sill], [to, head], [from, head]]) {
          const point = pointAt(s);
          panes.positions.push(point.x + orientation * dz * .022, y, point.z - orientation * dx * .022);
        }
        if (orientation > 0) panes.indices.push(first, first + 2, first + 1, first, first + 3, first + 2);
        else panes.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
    }
  }
  return panes;
}

function storeySlabJoins(form, { storey, depth }, slabPlates, separateDetails) {
  const { pattern } = form.storeySlabs;
  const staggered = pattern === 'staggered', diagonal = pattern === 'diagonal';
  const plates = new Map(slabPlates.map(({ top, paths }) => [Math.round((top - form.y) * 1000), paths]));
  if (form.slabBase?.length) plates.set(0, form.slabBase);
  const lastFloor = Math.max(1, form.height / storey);
  const joins = { positions: [], indices: [], flatShading: false };
  const columns = [], screens = [];
  const shades = { positions: [], indices: [] };
  const placements = new Map();
  const baseFacades = broadStarFacades(shellFacades(form.polygon, form.terraceAxis));
  const bands = form.terraceBands ?? [{ shape: form, lower: 0, upper: form.height }];
  for (const { shape, lower, upper, cap } of bands) {
    const floors = [...plates.keys()].map(level => level / 1000)
      .filter(level => level > lower + .001 && level < upper - .001).sort((a, b) => a - b);
    const levels = [lower, ...floors, upper];
    const edges = shellFacades(shape.polygon, form.terraceAxis);
    for (const [side, facade] of broadStarFacades(edges).entries()) {
      const { length, dx, dz } = facade;
      // Keep each bay on the same grid through terrace bands that retain this wall.
      const reference = baseFacades.find(edge => edge.dx * dx + edge.dz * dz > .9999 &&
        Math.abs((edge.x - facade.x) * dz - (edge.z - facade.z) * dx) < .02) ?? facade;
      const offset = (reference.x - facade.x) * dx + (reference.z - facade.z) * dz;
      const span = reference.length;
      const count = Math.max(span >= 10.8 ? 3 : span >= 6.6 ? 2 : 1, Math.ceil(span / 6));
      const reserve = diagonal ? Math.min(span * .25, .26 * lastFloor + .65, (span - 2.35 * count) / 2) : 0;
      const pitch = (span - 2 * reserve) / count;
      const half = Math.min(staggered ? 2.3 : 1.92, pitch * (staggered ? .37 : diagonal ? .29 : .34));
      const sweep = diagonal ? Math.min(.65, 2 * (reserve + pitch / 2 - half - .23) / Math.max(1, lastFloor)) : 0;
      const arm = floor => staggered ? (floor % 2 ? [.24, 1] : [1, .24]) : [1, 1];
      const pointAt = station => ({ x: facade.x + station * dx, z: facade.z + station * dz });
      const stationAt = (center, floor) => center + sweep * (floor - lastFloor / 2);
      const breaks = shape.wallRings[0].flatMap(point =>
        Math.abs((point.x - facade.x) * dz - (point.z - facade.z) * dx) < .003
          ? [{ station: (point.x - facade.x) * dx + (point.z - facade.z) * dz, roof: point.roof }] : []);
      const rims = levels.map(level => {
        const plate = plates.get(Math.round(level * 1000));
        return plate ? slabEdgeDistance(plate, facade) : wallRim;
      });
      for (let i = 1; i < levels.length; i++) {
        const sill = levels[i - 1], head = levels[i];
        const roof = i === levels.length - 1 && !cap;
        const bottom = form.y + sill, top = form.y + head - (roof ? 0 : depth);
        if (top - bottom < (roof ? .34 : .9) || form.atrium && top > form.atrium.floor + .02 &&
          bottom < form.atrium.upperFloor - .02) continue;
        const floor = Math.round(head / storey);
        const lowerRim = rims[i - 1], upperRim = rims[i];
        const lowerArms = arm(floor - 1), upperArms = arm(floor);
        const atLanding = i === 1;
        const aligned = (from, to) => alignedSlabEdges(lowerRim, upperRim, from, to, atLanding || roof);
        const neighbors = placements.get(head) ?? [];
        let previous;
        for (let bay = 0; bay < count; bay++) {
          const star = connectionAt(offset + reserve + (bay + .5) * pitch);
          if (!star) { previous = undefined; continue; }
          if (separateDetails) columns.push(star.mesh);
          else {
            const offset = joins.positions.length / 3;
            joins.positions.push(...star.mesh.positions);
            for (const index of star.mesh.indices) joins.indices.push(offset + index);
          }
          if (previous && !roof && lowerRim !== wallRim && upperRim !== wallRim && (floor + side + bay * 2) % 3 === 0) {
            const screen = separateDetails ? { positions: [], indices: [] } : shades;
            appendStarShade(screen, facade, previous.mesh, star.mesh, {
              bottom, top, lowerRim, upperRim, diagonal,
              aligned: (from, to) => alignedSlabEdges(lowerRim, upperRim, from, to),
            });
            if (separateDetails && screen.indices.length) screens.push(screen);
          }
          neighbors.push(star.stations);
          previous = star;
        }
        if (neighbors.length) placements.set(head, neighbors);

        function connectionAt(center) {
          const a = stationAt(center, sill / storey), b = stationAt(center, head / storey);
          const from = Math.min(a - half * lowerArms[0], b - half * upperArms[0]);
          const to = Math.max(a + half * lowerArms[1], b + half * upperArms[1]);
          const roofLevel = roof ? sill - lower + .34 : head - lower + .04;
          if (from < .15 || to > length - .15 || !aligned(from, to) ||
            (roof || i < levels.length - 1) && (shape.roofAt(pointAt(from)) < roofLevel ||
              shape.roofAt(pointAt(to)) < roofLevel ||
              breaks.some(point => point.station > from && point.station < to && point.roof < roofLevel))) return null;
          const stations = [pointAt(a), pointAt((a + b) / 2), pointAt(b)];
          if (neighbors.some(join => stations.some((at, i) => Math.hypot(at.x - join[i].x, at.z - join[i].z) < 2.05))) return null;
          const mesh = { positions: [], indices: [] };
          appendSlabJoin(mesh, { ...facade, ...stations[0], half, sweep: b - a, lowerArms, upperArms,
            lowerEdge: offset => atLanding && lowerRim !== wallRim
              ? Math.min(lowerRim(a + offset), upperRim(a + offset) + .08) : lowerRim(a + offset),
            upperEdge: offset => upperRim(b + offset), bottom, top,
            roofAt: roof ? offset => shape.y + shape.roofAt(pointAt(a + offset)) : null,
            endPost: atLanding || roof });
          return mesh.positions.length ? { mesh, stations } : null;
        }
      }
    }
  }
  return { joins, shades, columns, screens };
}

const wallRim = Object.assign(() => .065, { corners: [] });

function alignedSlabEdges(lower, upper, from, to, endPost = false) {
  const stations = [from, ...[...lower.corners,...upper.corners].filter(s => s > from && s < to).sort((a,b)=>a-b), to];
  // Compare the two plan edges on both sides of every corner. A column or screen cannot span a setback.
  return stations.slice(1).every((end,i) => {
    const start = stations[i], length = end-start;
    return length < .00001 || [.001,.5,.999].every(t => {
      const s = start+length*t, a = lower(s), b = upper(s);
      return Number.isFinite(a+b) && (endPost || Math.abs(a-b) <= .15);
    });
  });
}

function appendStarShade(mesh, face, leftStar, rightStar, { bottom, top, lowerRim, upperRim, aligned, diagonal }) {
  const { x, z, dx, dz, orientation } = face;
  const columnsPerStar = 2 * shoulder.length + 2;
  const height = top - bottom + .025;
  const edgeAt = (star, row, column) => {
    const i = (row * columnsPerStar + column) * 3;
    return (star.positions[i] - x) * dx + (star.positions[i + 2] - z) * dz;
  };
  const rowsAt = joinStations.map((t, row) => {
    const elevation = row === 0 ? 0 : row === joinStations.length - 1 ? height : .0125 + (top - bottom) * t;
    const left = edgeAt(leftStar, row, columnsPerStar - 1) - .02;
    const right = edgeAt(rightStar, row, 0) + .02;
    return { elevation, left, right };
  });
  const left = Math.min(...rowsAt.map(row => row.left));
  const width = Math.max(...rowsAt.map(row => row.right)) - left;
  if (height < 1.9 || width < 1.15 || rowsAt.some(row => row.right - row.left < .35) || !aligned(left,left+width)) return;
  const stations = Math.ceil(width / .24);
  const base = rowsAt[0], head = rowsAt.at(-1);
  let rimDistance = Infinity;
  for (let i = 0; i <= stations; i++) {
    const station = left+width*i/stations;
    rimDistance = Math.min(rimDistance,lowerRim(station),upperRim(station));
  }
  const front = Math.min(rimDistance-.022,Math.max(.18,rimDistance*.83));
  if (front < .13 || !Number.isFinite(front)) return;

  // Keep the perforations on a uniform grid and trim the perimeter openings to the curved bay.
  const rim = .065, rib = .105;
  const shift = diagonal ? (head.left + head.right - base.left - base.right) / 2 : 0;
  const gridLeft = Math.min(...rowsAt.map(row => row.left - shift * row.elevation / height)) - left;
  const gridWidth = Math.max(...rowsAt.map(row => row.right - shift * row.elevation / height)) - left - gridLeft;
  const columns = Math.max(2, Math.round(gridWidth / .72));
  const rows = Math.max(3, Math.round(height / .72));
  const pitchX = (gridWidth - 2 * rim) / columns, pitchY = (height - 2 * rim) / rows;
  const outer = [...rowsAt.map(row => new Vector2(row.right - left, row.elevation)),
    ...rowsAt.slice().reverse().map(row => new Vector2(row.left - left, row.elevation))];
  const openings = [];
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const x = gridLeft + rim + column * pitchX + rib / 2, y = rim + row * pitchY + rib / 2;
    openings.push(roundedOpening(x, y, pitchX - rib, pitchY - rib).map(point => new Vector2(point.x + shift * point.y / height, point.y)));
  }
  const holes = shadeOpenings(outer, openings, rim);
  const triangles = ShapeUtils.triangulateShape(outer, holes);
  if (!triangles.length) return;
  const rings = [outer, ...holes], points = rings.flat();
  const start = mesh.positions.length / 3;
  for (const inset of [0, .073]) for (const point of points) {
    const station = left + point.x;
    const out = front-inset;
    mesh.positions.push(x + dx * station + orientation * dz * out, bottom - .0125 + point.y, z + dz * station - orientation * dx * out);
  }
  const stride = points.length;
  const triangle = (a, b, c) => mesh.indices.push(start + a, start + (orientation > 0 ? c : b), start + (orientation > 0 ? b : c));
  for (const [a, b, c] of triangles) {
    triangle(a, b, c);
    triangle(a + stride, c + stride, b + stride);
  }
  let index = 0;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = index + i, b = index + (i + 1) % ring.length;
      triangle(b, a, a + stride);
      triangle(b, a + stride, b + stride);
    }
    index += ring.length;
  }
}

function shadeOpenings(outer, openings, rim) {
  const toPath = points => points.map(point => ({ X: Math.round(point.x * 1000), Y: Math.round(point.y * 1000) }));
  const offset = new Clipper.ClipperOffset(2, 12);
  const inner = [], clipped = [];
  offset.AddPath(toPath(outer), Clipper.JoinType.jtRound, Clipper.EndType.etClosedPolygon);
  offset.Execute(inner, -rim * 1000);
  if (!inner.length) return [];
  const clip = new Clipper.Clipper();
  clip.AddPaths(openings.map(toPath), Clipper.PolyType.ptSubject, true);
  clip.AddPaths(inner, Clipper.PolyType.ptClip, true);
  clip.Execute(Clipper.ClipType.ctIntersection, clipped, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return clipped.filter(ring => Clipper.Clipper.Area(ring) > 45000).map(ring =>
    ring.reverse().map(({ X, Y }) => new Vector2(X / 1000, Y / 1000)));
}

function roundedOpening(x, y, width, height) {
  const radius = Math.min(width, height) * .29;
  const corners = [[x + width - radius, y + radius], [x + width - radius, y + height - radius],
    [x + radius, y + height - radius], [x + radius, y + radius]];
  return corners.flatMap(([cx, cy], corner) => Array.from({ length: 4 }, (_, i) => {
    const angle = (corner - 1 + i / 3) * Math.PI / 2;
    return new Vector2(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
  }));
}

function broadStarFacades(faces) {
  return faces.filter(face => face.length >= 4.1);
}

function shellFacades(polygon, axis) {
  const orientation = facadeOrientation(polygon);
  const facades = [];
  const edges = polygon.map((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const reverse = axis && (b.x - a.x) * axis.x + (b.z - a.z) * axis.z < -.001;
    const [start, end] = reverse ? [b, a] : [a, b];
    return { x: start.x, z: start.z, dx: (end.x - start.x) / length, dz: (end.z - start.z) / length,
      length, orientation: reverse ? -orientation : orientation };
  }).filter(edge => edge.length >= 1.8).sort((a, b) => b.length - a.length);
  for (const edge of edges) {
    if (edge.length >= 3.5 || facades.every(face => (face.dx * edge.dx + face.dz * edge.dz) * face.orientation * edge.orientation < .82)) {
      facades.push(edge);
    }
  }
  return facades;
}

function slabEdgeDistance(paths, { x, z, dx, dz, orientation }) {
  const rings = paths.map(ring => ring.map(({ X, Y }) => {
    const u = X / 1000 - x, v = Y / 1000 - z;
    return [u * dx + v * dz, orientation * (u * dz - v * dx)];
  }));
  const at = station => {
    let rim = Infinity;
    let crossings = 0;
    let flush = false;
    for (const ring of rings) for (const [i, [s, n]] of ring.entries()) {
      const [end, out] = ring[(i + 1) % ring.length];
      if ((s > station) === (end > station)) continue;
      const crossing = n + (out - n) * (station - s) / (end - s);
      if (crossing > .001) {
        rim = Math.min(rim, crossing);
        crossings++;
      } else if (crossing >= -.025) flush = true;
    }
    return crossings % 2 ? Math.max(.065, rim) : flush ? .065 : Infinity;
  };
  at.corners = rings.flatMap(ring => ring.map(([s])=>s));
  return at;
}

const joinStations = [0, .04, .09, .15, .23, .33, .5, .67, .77, .85, .91, .96, 1];
const shoulder = Array.from({ length: 4 }, (_, i) => [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6)]);
const oppositeShoulder = shoulder.slice().reverse();
const columnFlare = distance => Math.max(0, 1 - distance / .49) ** 2.15;

function appendSlabJoin(mesh, { x, z, dx, dz, orientation, half, bottom, top, sweep, lowerArms, upperArms, lowerEdge, upperEdge, roofAt, endPost }) {
  const spine = Math.max(.27, .44 / half) + .08 * Math.min(...lowerArms, ...upperArms);
  const columns = 2 * shoulder.length + 2;
  const start = mesh.positions.length / 3;
  const firstIndex = mesh.indices.length;
  for (const [i, t] of joinStations.entries()) {
    const fromBottom = columnFlare(t), fromTop = columnFlare(1 - t);
    const width = side => half * (spine + (lowerArms[side] - spine) * fromBottom + (upperArms[side] - spine) * fromTop);
    const left = width(0), right = width(1);
    const center = sweep * t;
    const radius = Math.min(left * .5, right * .5, .24);
    const profile = [[-left, 0],
      ...shoulder.map(([across, forward]) => [-left + radius * (1 - across), .22 + .78 * forward]),
      ...oppositeShoulder.map(([across, forward]) => [right - radius * (1 - across), .22 + .78 * forward]),
      [right, 0]];
    for (const [s, face] of profile) {
      const side = s < 0 ? 0 : 1;
      const u = s / (side === 0 ? left : right) * half;
      const lower = lowerEdge(u * lowerArms[side]), upper = upperEdge(u * upperArms[side]);
      if (Math.min(lower, upper) < .014 || !Number.isFinite(lower + upper) || !endPost && Math.abs(upper - lower) > .45) {
        mesh.positions.length = start * 3;
        mesh.indices.length = firstIndex;
        return;
      }
      const rim = lower + (upper - lower) * t;
      const flare = fromBottom + fromTop;
      const recess = Math.min(.09, rim * .16) * (1 - flare);
      const tipInset = Math.min(.012, rim * .22);
      const wallGap = Math.min(.018, rim * .25);
      const room = rim - tipInset - wallGap - recess;
      const thickness = Math.min(.26 + flare * .19, Math.max(.14, room));
      const out = rim - tipInset - recess - thickness * (1 - face);
      const head = roofAt ? roofAt(sweep + u * upperArms[side]) : top;
      const y = bottom + (head - bottom) * t;
      mesh.positions.push(x + (center + s) * dx + orientation * dz * out, y, z + (center + s) * dz - orientation * dx * out);
    }
    if (i === 0) continue;
    const row = start + (i - 1) * columns;
    for (let column = 0; column < columns; column++) {
      const a = row + column, b = row + (column + 1) % columns;
      if (orientation > 0) mesh.indices.push(a, a + columns, b, b, a + columns, b + columns);
      else mesh.indices.push(a, b, a + columns, b, b + columns, a + columns);
    }
  }
}
