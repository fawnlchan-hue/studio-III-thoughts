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

function podiumPostMesh(posts, closed, printScale) {
  const positions = [], indices = [];
  const stations = printScale ? [0, 1] : [0, .06, .13, .23, .35, .5, .65, .77, .87, .94, 1];
  const sides = printScale ? 20 : 16;
  // Measure the minimum across the STL facets, with allowance for vertex rounding.
  const printRadius = printScale ? 1.51 * printScale / (1000 * Math.cos(Math.PI / sides)) : 0;
  const shoulder = t => Math.max(0, 1 - t / .48) ** 2.6;
  for (const { x, y, z, top, cap, depth = cap, angle, tier, straight } of posts) {
    const first = positions.length / 3;
    const cylinder = Math.max(printRadius, (straight ? 1 : .31) * Math.max(cap, depth));
    const dx = printScale ? 1 : Math.cos(angle), dz = printScale ? 0 : Math.sin(angle);
    for (const [row, t] of stations.entries()) {
      const spread = shoulder(1 - t) + (tier > 0 ? shoulder(t) : 0);
      for (let side = 0; side < sides; side++) {
        const turn = side / sides * 2 * Math.PI;
        const star = .61 + .39 * ((1 + Math.cos(4 * turn)) / 2) ** 2;
        const radius = straight ? 1 : .31 * (1 - spread) + star * spread;
        const u = Math.cos(turn) * (printScale ? cylinder : cap * radius);
        const v = Math.sin(turn) * (printScale ? cylinder : depth * radius);
        positions.push(x + dx * u - dz * v, y + (top - y) * t, z + dz * u + dx * v);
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

export function* commercialPodiumSurfaces(panes, ground) {
  for (const [program, bays] of Map.groupBy(panes, pane => pane.program)) {
    const style = commercialFrontages[program];
    yield [style.glass, podiumGlazingSurface(bays, ground)];
    const trim = { positions: [], indices: [] }, fascia = { positions: [], indices: [] };
    for (const { a, b, nx, nz, floor, top, followsGround, grade, tier } of bays) {
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const low = followsGround ? Math.max(ground(a.x, a.z, grade), ground(b.x, b.z, grade)) + .08 : floor + .05;
      const high = top - .05;
      if (high - low < .7) continue;
      const edge = Math.min(.19, .07 / length);
      const header = high - Math.min(.52, (high - low) * .24);
      const rail = (start, end, bottom, cap, mesh = trim, projection = .04) => {
        const i = mesh.positions.length / 3;
        for (const t of [start, end]) {
          const x = a.x + (b.x - a.x) * t + nx * projection, z = a.z + (b.z - a.z) * t + nz * projection;
          mesh.positions.push(x, bottom, z, x, cap, z);
        }
        mesh.indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
      };
      rail(0, edge, low, high);
      rail(1 - edge, 1, low, high);
      rail(0, 1, low, low + .045);
      rail(0, 1, header - .025, header + .025);
      for (let j = 1; j < style.divisions; j++) {
        const t = j / style.divisions;
        rail(t - edge * .34, t + edge * .34, low, header);
      }
      rail(0, 1, high - (tier ? .09 : .23), high, fascia, .065);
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
    yield [style.trim, trim];
    yield [style.fascia, fascia];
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

export function storeySlabMesh(form, includePlates = true) {
  const plates = storeySlabPlates(form);
  const mesh = slabPlateMesh(includePlates ? plates : []);
  const spec = storeySlabSpec(form.storeySlabs);
  if (!spec) return mesh;
  if (form.storeySlabs.profile === 'row') Object.assign(mesh, rowHousingShell(form, spec, plates));
  else if (spec.shell) Object.assign(mesh, storeySlabJoins(form, spec, plates));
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

function rowHousingShell(form, { storey }, plates) {
  const joins = { positions: [], indices: [], flatShading: false };
  const panes = { positions: [], indices: [], glazing: true, renderRole: 'glazing' };
  const hasPodium = form.podium !== 'lifted' && Boolean(form.slabBase?.length);
  for (const face of shellFacades(form.polygon)) {
    const { x, z, dx, dz, orientation, length } = face;
    const pointAt = s => ({ x: x + s * dx, z: z + s * dz });
    const width = length - .22;
    const count = Math.max(1, Math.round(width / 4.9));
    const bay = width / count;
    const stations = form.wallRings[0].flatMap(point => {
      const u = point.x - x, v = point.z - z;
      const s = u * dx + v * dz;
      return Math.abs(u * dz - v * dx) < .003 && s >= -.002 && s <= length + .002
        ? [{ s, base: point.base ?? 0, roof: point.roof }] : [];
    }).sort((a, b) => a.s - b.s);
    const grade = s => {
      const i = stations.findIndex(station => station.s >= s);
      if (i <= 0) return form.y + (stations[i === 0 ? 0 : stations.length - 1]?.base ?? 0);
      const a = stations[i - 1], b = stations[i];
      return form.y + a.base + (b.base - a.base) * (s - a.s) / (b.s - a.s || 1);
    };
    const rims = new Map(plates.map(({ top, paths }) => [top, slabEdgeDistance(paths, face)]));
    if (hasPodium) rims.set(form.y, slabEdgeDistance(form.slabBase, face));
    for (const [index, { top, depth }] of plates.entries()) {
      const underside = top - depth;
      const lower = plates[index - 1]?.top ?? form.y;
      const fromGrade = index === 0 && !hasPodium;
      const bottomRim = rims.get(lower), topRim = rims.get(top);
      const baseAt = fromGrade ? grade : () => lower;
      if (Math.abs(top - lower - storey) > .01) continue;
      for (let unit = 0; unit < count; unit++) {
        const start = .11 + bay * unit + .018, end = start + bay - .036;
        const crownBias = form.storeySlabs.pattern === 'staggered' ? (unit + index) % 2 ? .16 : -.16 : 0;
        const checks = [start, (start + end) / 2, end];
        if (checks.some(s => form.roofAt(pointAt(s)) < top - form.y + .10)
          || stations.some(point => point.s > start && point.s < end && form.y + point.roof < top + .10)) continue;
        addRowArch(joins, panes, face, { start, end, underside, baseAt, crownBias, bottomRim, topRim, limitFoot: index === 0 });
      }
    }
  }
  return { joins, panes };
}

function addRowArch(shell, glass, face, { start, end, underside, baseAt, crownBias, bottomRim, topRim, limitFoot }) {
  const width = end - start;
  const jamb = Math.min(.32, width * .13);
  const opening = (inset, sill) => {
    const a = start + jamb + inset, b = end - jamb - inset;
    const middle = (a + b) / 2, span = (b - a) / 2;
    return [new Vector2(a, sill), ...Array.from({ length: 11 }, (_, i) => {
      const angle = Math.PI * (1 - i / 10);
      const rise = Math.sin(angle);
      return new Vector2(middle + span * (Math.cos(angle) + crownBias * rise ** 2), .53 + (.39 - inset * .30) * rise);
    }), new Vector2(b, sill)];
  };
  const cap = Array.from({ length: 6 }, (_, i) => new Vector2(start + width * i / 5, 1));
  const section = [new Vector2(start, 0), ...cap, new Vector2(end, 0), ...opening(0, 0).reverse()];
  const edges = section.map(({ x: s }) => {
    const top = topRim(s);
    const bottom = bottomRim?.(s) ?? top;
    return { top, bottom: limitFoot ? Math.min(top, bottom) : bottom, bearing: bottom };
  });
  if (edges.some(edge => !Number.isFinite(edge.top) || !Number.isFinite(edge.bearing) || Math.min(edge.top, edge.bottom) < .025)) return;
  const { x, z, dx, dz, orientation } = face;
  const pointAt = ({ x: s, y: t }, out) => {
    const floor = baseAt(s);
    return [x + dx * s + orientation * dz * out, floor + (underside - floor) * t, z + dz * s - orientation * dx * out];
  };
  const shellStart = shell.positions.length / 3;
  for (const [i, point] of section.entries()) {
    const { top, bottom } = edges[i];
    const t = point.y;
    const rim = bottom + (top - bottom) * t;
    const spread = flare(1 - t) + (bottomRim ? flare(t) : 0);
    const profile = rim - Math.min(.018, rim * .15) - Math.min(.34, rim * .46) * (1 - spread);
    const foot = bottomRim ? 1 : Math.min(1, t / .22);
    const front = rim * .06 + (profile - rim * .06) * foot;
    const back = (profile - Math.min(.22, profile * .52)) * foot;
    shell.positions.push(...pointAt(point, front), ...pointAt(point, back));
  }
  for (const face of ShapeUtils.triangulateShape(section, [])) {
    const [a, b, c] = face.map(index => shellStart + 2 * index);
    if (orientation > 0) shell.indices.push(a, c, b, a + 1, b + 1, c + 1);
    else shell.indices.push(a, b, c, a + 1, c + 1, b + 1);
  }
  for (let i = 0; i < section.length; i++) {
    const a = shellStart + i * 2, b = shellStart + ((i + 1) % section.length) * 2;
    if (orientation > 0) shell.indices.push(a, a + 1, b, b, a + 1, b + 1);
    else shell.indices.push(a, b, a + 1, b, b + 1, a + 1);
  }

  const pane = opening(.055, .045);
  const glassStart = glass.positions.length / 3;
  for (const point of pane) glass.positions.push(...pointAt(point, .018));
  for (const [a, b, c] of ShapeUtils.triangulateShape(pane, [])) {
    if (orientation > 0) glass.indices.push(glassStart + a, glassStart + c, glassStart + b);
    else glass.indices.push(glassStart + a, glassStart + b, glassStart + c);
  }
}

function storeySlabJoins(form, { storey, depth }, slabPlates) {
  const { pattern } = form.storeySlabs;
  const staggered = pattern === 'staggered', diagonal = pattern === 'diagonal';
  const plates = new Map(slabPlates.flatMap(({ top, paths }) => {
    const floor = Math.round((top - form.y) / storey);
    return Math.abs(top - form.y - floor * storey) < .001 ? [[floor, paths]] : [];
  }));
  if (form.slabBase?.length) plates.set(0, form.slabBase);
  const firstFloor = plates.has(0) ? 1 : 2;
  const lastFloor = Math.floor((form.height - .14) / storey);
  const joins = { positions: [], indices: [], flatShading: false };
  const shades = { positions: [], indices: [] };
  const placements = new Map();
  const bands = form.terraceBands ?? [{ shape: form, lower: 0, upper: form.height }];
  for (const [band, { shape, lower, upper, cap }] of bands.entries()) {
    const fromFloor = Math.max(firstFloor, Math.round(lower / storey) + 1);
    const toFloor = cap ? Math.round(upper / storey) : lastFloor;
    if (fromFloor > toFloor) continue;
    const edges = shellFacades(shape.polygon, form.terraceAxis);
    const before = bands[band - 1]?.shape;
    const after = bands[band + 1]?.shape;
    const mainFacades = broadStarFacades(edges);
    const terraceFacades = diagonal && before ? edges.filter(edge => edge.length >= 4.5 && !mainFacades.includes(edge)
      && facadeCoverage(before, edge, .055).some(([from, to]) => to - from >= 4.5)) : [];
    for (const [side, facade] of [...mainFacades, ...terraceFacades].entries()) {
      const terraceOnly = side >= mainFacades.length;
      const { length, dx, dz } = facade;
      const margin = Math.min(length / 2, 3.85);
      const span = length - 2 * margin;
      const count = span < 4.8 ? 1 : Math.max(2, 1 + Math.round(span / (staggered ? 10 : 7.8)));
      const pitch = count > 1 ? span / (count - 1) : length;
      const half = staggered ? Math.min(3.5, pitch * .42, margin - .27)
        : Math.min(diagonal ? 2.55 : 1.8, pitch * (diagonal ? .32 : .27), margin - .19);
      const shift = Math.min(margin - half - .12, diagonal ? pitch * .22 : half * .11);
      const arm = floor => staggered ? (floor % 2 ? [.24, 1] : [1, .24]) : [1, 1];
      const pointAt = station => ({ x: facade.x + station * dx, z: facade.z + station * dz });
      const stationAt = (center, floor) => center + shift * (diagonal ? 2 * floor / Math.max(1, lastFloor) - 1
        : staggered ? floor % 2 ? 1 : -1 : 0);
      const belowWall = before && facadeCoverage(before, facade, .055);
      const aboveWall = after && facadeCoverage(after, facade, -.055);
      const breaks = shape.wallRings[0].flatMap(point =>
        Math.abs((point.x - facade.x) * dz - (point.z - facade.z) * dx) < .003
          ? [{ station: (point.x - facade.x) * dx + (point.z - facade.z) * dz, roof: point.roof }] : []);
      const rims = new Map();
      for (let floor = fromFloor - 1; floor <= toFloor; floor++) {
        if (plates.has(floor)) rims.set(floor, slabEdgeDistance(plates.get(floor), facade));
      }
      for (let floor = fromFloor; floor <= toFloor; floor++) {
        if (terraceOnly && floor !== fromFloor) break;
        const lowerRim = rims.get(floor - 1), upperRim = rims.get(floor);
        if (!lowerRim || !upperRim) continue;
        const lowerArms = arm(floor - 1), upperArms = arm(floor);
        const bottom = form.y + (floor - 1) * storey;
        const top = form.y + floor * storey - depth;
        const roofLevel = floor * storey - lower + .14;
        const acrossLowerTerrace = floor === fromFloor ? belowWall : undefined;
        const belowUpperTerrace = floor === toFloor && aboveWall;
        const terraceEdge = (from, to) => Boolean(acrossLowerTerrace?.some(([start, end]) => start <= from + .002 && end >= to - .002));
        const clear = (from, to) =>
          !acrossLowerTerrace?.some(([start, end]) => Math.min(end, to) - Math.max(start, from) > .002)
          && (!belowUpperTerrace || belowUpperTerrace.some(([start, end]) => start <= from + .002 && end >= to - .002));
        const neighbors = placements.get(floor) ?? [];
        let run = [], longest = [];
        for (let bay = 0; bay < count; bay++) {
          const center = count === 1 ? length / 2 : margin + bay * pitch;
          const candidate = connectionAt(center);
          if (!candidate) { run = []; continue; }
          run.push({ ...candidate, bay });
          if (run.length > longest.length) longest = run;
        }
        if (!longest.length && count > 1) {
          const centered = connectionAt(length / 2);
          if (centered) longest = [centered];
        }
        for (const [i, star] of longest.entries()) {
          const offset = joins.positions.length / 3;
          joins.positions.push(...star.mesh.positions);
          for (const index of star.mesh.indices) joins.indices.push(offset + index);
          neighbors.push(star.stations);
          const previous = longest[i - 1];
          if (previous?.onTerrace === star.onTerrace && (floor + side + star.bay * 2) % 3 === 0) {
            appendStarShade(shades, facade, previous.mesh, star.mesh, { bottom, top, lowerRim, upperRim, diagonal,
              onTerrace: star.onTerrace, clear: star.onTerrace ? terraceEdge : clear });
          }
        }
        if (longest.length) placements.set(floor, neighbors);

        function connectionAt(center) {
          const a = stationAt(center, floor - 1), b = stationAt(center, floor);
          const from = Math.min(a - half * lowerArms[0], b - half * upperArms[0]);
          const to = Math.max(a + half * lowerArms[1], b + half * upperArms[1]);
          const onTerrace = diagonal && terraceEdge(from, to);
          if (terraceOnly && !onTerrace) return null;
          if ((!onTerrace && !clear(from, to)) || (!cap || floor < toFloor) && (shape.roofAt(pointAt(from)) < roofLevel || shape.roofAt(pointAt(to)) < roofLevel
            || breaks.some(point => point.station > from && point.station < to && point.roof < roofLevel))) return null;
          const stations = [pointAt(a), pointAt((a + b) / 2), pointAt(b)];
          if (neighbors.some(join => stations.some((at, i) => Math.hypot(at.x - join[i].x, at.z - join[i].z) < 4.5))) return null;
          const mesh = { positions: [], indices: [] };
          appendSlabJoin(mesh, { ...facade, ...stations[0], half, sweep: b - a, lowerArms, upperArms,
            lowerEdge: offset => lowerRim(a + offset), upperEdge: offset => upperRim(b + offset), bottom, top,
            minRetreat: onTerrace ? .45 : -Infinity, maxSetback: onTerrace ? (top - bottom) * 1.1 : .7 });
          return mesh.positions.length ? { mesh, stations, onTerrace } : null;
        }
      }
    }
  }
  return { joins, shades };
}

function facadeCoverage(shape, { x, z, dx, dz, orientation }, out) {
  // Intersect a line just inside or outside the facade with the neighboring storey walls.
  const hits = [];
  for (const ring of [shape.polygon, ...shape.holes]) {
    const local = ring.map(point => {
      const u = point.x - x, v = point.z - z;
      return [u * dx + v * dz, orientation * (u * dz - v * dx)];
    });
    for (const [i, [s, n]] of local.entries()) {
      const [end, normal] = local[(i + 1) % local.length];
      if ((n > out) === (normal > out)) continue;
      hits.push(s + (end - s) * (out - n) / (normal - n));
    }
  }
  hits.sort((a, b) => a - b);
  const intervals = [];
  for (let i = 1; i < hits.length; i += 2) intervals.push([hits[i - 1], hits[i]]);
  return intervals;
}

function appendStarShade(mesh, face, leftStar, rightStar, { bottom, top, lowerRim, upperRim, clear, diagonal, onTerrace }) {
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
  if (height < 1.9 || width < 1.15 || rowsAt.some(row => row.right - row.left < .35 || !clear(row.left, row.right))) return;
  const stations = Math.ceil(width / .24);
  const base = rowsAt[0], head = rowsAt.at(-1);
  let lowerEdge = Infinity, upperEdge = Infinity;
  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    const lower = lowerRim(onTerrace ? base.left + (base.right - base.left) * t : left + width * t);
    const upper = upperRim(onTerrace ? head.left + (head.right - head.left) * t : left + width * t);
    const retreat = lower - upper;
    if (!Number.isFinite(retreat) || (onTerrace ? retreat < .45 || retreat > (top - bottom) * 1.1 : Math.abs(retreat) > .4)) return;
    lowerEdge = Math.min(lowerEdge, lower);
    upperEdge = Math.min(upperEdge, upper);
  }
  // Stay within the flared edge of the diagonal stars even where the lower rim projects far out.
  const front = edge => onTerrace ? edge - Math.min(.34, edge * .55) : Math.min(edge - .022, Math.max(.18, edge * .83));
  const baseFront = front(onTerrace ? lowerEdge : Math.min(lowerEdge, upperEdge));
  const headFront = onTerrace ? front(upperEdge) : baseFront;
  if (Math.min(baseFront, headFront) < .13) return;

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
    const out = baseFront + (headFront - baseFront) * point.y / height - inset;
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
  const span = Math.max(4.5, (faces[0]?.length ?? 0) * .55);
  const selected = [];
  for (const face of faces) {
    if (face.length < span) break;
    if (selected.every(edge => (face.dx * edge.dx + face.dz * edge.dz) * face.orientation * edge.orientation < .9)) selected.push(face);
  }
  return selected;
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
  return station => {
    let rim = Infinity;
    let crossings = 0;
    for (const ring of rings) for (const [i, [s, n]] of ring.entries()) {
      const [end, out] = ring[(i + 1) % ring.length];
      if ((s > station) === (end > station)) continue;
      const crossing = n + (out - n) * (station - s) / (end - s);
      if (crossing > .001) {
        rim = Math.min(rim, crossing);
        crossings++;
      }
    }
    return crossings % 2 ? rim : Infinity;
  };
}

const joinStations = [0, .04, .09, .15, .23, .33, .5, .67, .77, .85, .91, .96, 1];
const shoulder = Array.from({ length: 4 }, (_, i) => [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6)]);
const oppositeShoulder = shoulder.slice().reverse();
const flare = distance => Math.max(0, 1 - 2 * distance) ** 3;

function appendSlabJoin(mesh, { x, z, dx, dz, orientation, half, bottom, top, sweep, lowerArms, upperArms, lowerEdge, upperEdge, minRetreat, maxSetback }) {
  const spine = .22 + .10 * Math.min(...lowerArms, ...upperArms);
  const columns = 2 * shoulder.length + 2;
  const start = mesh.positions.length / 3;
  const firstIndex = mesh.indices.length;
  for (const [i, t] of joinStations.entries()) {
    const fromBottom = flare(t), fromTop = flare(1 - t);
    const y = bottom + (top - bottom) * t;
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
      if (Math.min(lower, upper) < .014 || !Number.isFinite(lower + upper) || lower - upper < minRetreat || Math.abs(upper - lower) > maxSetback) {
        mesh.positions.length = start * 3;
        mesh.indices.length = firstIndex;
        return;
      }
      const rim = lower + (upper - lower) * t;
      const flare = fromBottom + fromTop;
      const recess = Math.min(.09, rim * .16) * (1 - flare);
      const tipInset = Math.min(.012, rim * .22);
      const wallGap = Math.min(.018, rim * .25);
      const thickness = Math.min(.22 + flare * .15, rim - tipInset - wallGap - recess);
      const out = rim - tipInset - recess - thickness * (1 - face);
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
