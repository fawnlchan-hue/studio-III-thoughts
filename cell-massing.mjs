import Clipper from './vendor/clipper.mjs';
import { fillDefaults, massingSplitKind, maxMassingGap, minMassingGap, minMassingHeight, minMassingWidth } from './plan-core.mjs';

const scale = 1000;
const path = ring => ring.map(([x, z]) => ({ X: Math.round(x * scale), Y: Math.round(z * scale) }));
const ringsOf = polygon => [polygon.outer, ...polygon.holes];
const areaOf = paths => Math.abs(paths.reduce((area, ring) => area + Clipper.Clipper.Area(ring), 0)) / scale ** 2;
const xy = p => ({ x: p.X / scale, z: p.Y / scale });
const toPath = ring => path(ring.map(point => [point.x, point.z]));

function boolean(subject, clip, type) {
  const op = new Clipper.Clipper();
  op.StrictlySimple = true;
  op.AddPaths(subject, Clipper.PolyType.ptSubject, true);
  if (clip.length) op.AddPaths(clip, Clipper.PolyType.ptClip, true);
  const result = new Clipper.PolyTree();
  op.Execute(type, result, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return Clipper.JS.PolyTreeToExPolygons(result);
}

const intersection = (subject, clip) => boolean(subject, clip, Clipper.ClipType.ctIntersection);
const difference = (subject, clip) => boolean(subject, clip, Clipper.ClipType.ctDifference);

function offset(paths, amount, tolerance = .02) {
  if (Math.abs(amount) < .001) return paths;
  const op = new Clipper.ClipperOffset(2, tolerance * scale);
  op.AddPaths(paths, Clipper.JoinType.jtRound, Clipper.EndType.etClosedPolygon);
  const result = new Clipper.Paths();
  op.Execute(result, amount * scale);
  return result;
}

function openSeam(piece, parent, gap) {
  if (gap <= .01) return piece;
  const neighbors = difference(parent, piece).flatMap(ringsOf);
  return neighbors.length ? difference(piece, offset(neighbors, gap / 2, .002)).flatMap(ringsOf) : piece;
}

export function projectedFootprint(triangles) {
  const paths = [];
  for (const triangle of triangles) {
    const ring = path(triangle);
    const area = Clipper.Clipper.Area(ring);
    if (!area) continue;
    if (area < 0) ring.reverse();
    paths.push(ring);
  }
  const outline = boolean(paths, [], Clipper.ClipType.ctUnion).flatMap(ringsOf);
  return Clipper.Clipper.CleanPolygons(outline, .025 * scale).filter(ring => ring.length >= 3)
    .map(ring => ring.map(xy));
}

function podiumSlabs(outline, limits, courtyards, top, config, sample, frontage = null) {
  const { x, z, grade, color, podiumHeight, podiumTiers, podiumSpread } = config;
  const slabs = [];
  const height = podiumHeight / podiumTiers;
  for (let tier = 0; tier < podiumTiers; tier++) {
    const spread = podiumSpread * (1 - tier / podiumTiers);
    const expanded = tier === 0 && frontage ? frontage : offset(outline, spread);
    const bounded = limits ? intersection(expanded, limits).flatMap(ringsOf) : expanded;
    const contours = difference(bounded, courtyards);
    const level = top - (podiumTiers - tier) * height;
    for (const part of contours) {
      if (areaOf(ringsOf(part)) < .04) continue;
      const [polygon, ...holes] = ringsOf(part).map(ring => ring.map(xy));
      let y = level;
      if (tier === 0) {
        for (const ring of [polygon, ...holes]) for (const [index, a] of ring.entries()) {
          const b = ring[(index + 1) % ring.length];
          const steps = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 3);
          for (let i = 0; i < steps; i++) {
            y = Math.min(y, sample(a.x + (b.x - a.x) * i / steps, a.z + (b.z - a.z) * i / steps, grade) - .08);
          }
        }
      }
      const slabHeight = level + height - y;
      for (const ring of [polygon, ...holes]) for (const point of ring) point.roof = slabHeight;
      slabs.push({ x, y, z, polygon, holes, height: slabHeight, color, faceted: true, tier });
    }
  }
  return slabs;
}

export function layeredPodium(rings, top, config, sample) {
  const outline = rings.map(toPath);
  const courtyards = boolean(outline, [], Clipper.ClipType.ctUnion).flatMap(part => part.holes);
  return podiumSlabs(outline, null, courtyards, top, config, sample);
}

export function buildCells(partition) {
  return new Map(partition.cells.map(source => {
    const { rings } = source;
    const paths = rings.map(path);
    const xs = rings[0].map(coord => coord[0]), zs = rings[0].map(coord => coord[1]);
    const box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    return [source.id, { ...source, paths, box, center: { x: source.center[0], z: source.center[1] },
      inCell(x, z) {
        if (x < box[0] || x > box[2] || z < box[1] || z > box[3]) return false;
        const point = { X: Math.round(x * scale), Y: Math.round(z * scale) };
        return Clipper.Clipper.PointInPolygon(point, paths[0]) !== 0
          && !paths.slice(1).some(ring => Clipper.Clipper.PointInPolygon(point, ring) === 1);
      },
    }];
  }));
}

function axes(outline, center, turn) {
  let xx = 0, zz = 0, xz = 0;
  // Weight by boundary length so triangulation and dense turns in the source do not steer the split axis.
  for (let i = 0; i < outline.length; i++) {
    const a = xy(outline[i]), b = xy(outline[(i + 1) % outline.length]);
    const w = Math.hypot(b.x - a.x, b.z - a.z);
    const u = (a.x + b.x) / 2 - center.x, v = (a.z + b.z) / 2 - center.z;
    xx += w * u * u;
    zz += w * v * v;
    xz += w * u * v;
  }
  const angle = Math.atan2(2 * xz, xx - zz) / 2 + turn * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  return {
    local: ({ x, z }) => [c * (x - center.x) + s * (z - center.z), -s * (x - center.x) + c * (z - center.z)],
    world: (u, v) => [center.x + c * u - s * v, center.z + s * u + c * v],
  };
}

function localBounds(paths, basis) {
  return paths.flat().reduce(([u0, u1, v0, v1], point) => {
    const [u, v] = basis.local(xy(point));
    return [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
  }, [Infinity, -Infinity, Infinity, -Infinity]);
}

function hasModuleSpace(paths, width) {
  return areaOf(paths) >= width ** 2 && areaOf(offset(paths, -width / 2)) > .05;
}

function locateCut(lo, hi, area, cut, precision = .025) {
  for (let i = 0; i < 11 && hi - lo > precision; i++) {
    const mid = (lo + hi) / 2;
    if (cut(mid) < area) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function balancedPieces(parents, basis, config, seam) {
  const swap = { local: point => basis.local(point).reverse(), world: (u, v) => basis.world(v, u) };
  const minimum = (config.minModuleWidth + seam) ** 2;
  return boolean(parents, [], Clipper.ClipType.ctUnion).flatMap(piece => {
    const count = Math.min(config.density, Math.floor(areaOf(ringsOf(piece)) / minimum));
    return divide(piece, count);
  });

  function divide(piece, count) {
    if (count < 2) return [piece];
    const rings = ringsOf(piece);
    const area = areaOf(rings);
    const first = Math.floor(count / 2);
    const share = first / count;
    const [u0, u1, v0, v1] = localBounds(rings, basis);
    const directions = u1 - u0 >= v1 - v0 ? [basis, swap] : [swap, basis];
    for (const direction of directions) {
      const [lo, hi, start, end] = localBounds(rings, direction);
      const margin = Math.max(hi - lo, end - start) + 2;
      const clip = u => path([[lo - margin, start - 1], [u, start - 1], [u, end + 1], [lo - margin, end + 1]]
        .map(([x, z]) => direction.world(x, z)));
      const u = locateCut(lo, hi, area * share,
        value => areaOf(intersection(rings, [clip(value)]).flatMap(ringsOf)));
      const cutter = clip(u);
      const a = intersection(rings, [cutter]), b = difference(rings, [cutter]);
      // A cut across a concave tip can create islands. Try the other direction before accepting a smaller split count.
      if (a.length !== 1 || b.length !== 1) continue;
      if ([a[0], b[0]].some(part => !hasModuleSpace(ringsOf(part), config.minModuleWidth))) continue;
      return [...divide(a[0], first), ...divide(b[0], count - first)];
    }
    return [piece];
  }
}

function masks(parents, config, basis, [uMin, uMax, vMin, vMax], gap, hub) {
  if (config.split === 'continuous') return [];
  const span = uMax - uMin, depth = vMax - vMin;
  const area = areaOf(parents);
  const minimum = (config.minModuleWidth + gap) ** 2;
  const limit = Math.min(config.density, Math.max(1, Math.floor(area / minimum)));
  const countFor = (available, request = limit) => Math.min(request, Math.max(1, Math.floor(available / minimum)));
  if (limit < 2) return [];
  const fractions = n => Array.from({ length: n - 1 }, (_, i) => (i + 1) / n);
  if (config.split === 'fan') {
    if (!hub) return [];
    const [u, v] = basis.local(hub);
    const radius = Math.hypot(Math.max(u - uMin, uMax - u), Math.max(v - vMin, vMax - v)) * 1.3 + 5;
    const n = countFor(area);
    if (n === 1) return [];
    const sector = (start, end) => {
      const ring = [basis.world(u, v)];
      const steps = Math.max(2, Math.ceil((end - start) * 24));
      for (let step = 0; step <= steps; step++) {
        const angle = (start + (end - start) * step / steps) * Math.PI * 2;
        ring.push(basis.world(u + Math.cos(angle) * radius, v + Math.sin(angle) * radius));
      }
      return path(ring);
    };
    const angles = [0, ...fractions(n).map(fraction => locateCut(0, 1, area * fraction,
      angle => areaOf(intersection(parents, [sector(0, angle)]).flatMap(ringsOf)), .0008)), 1];
    return angles.slice(1).map((end, i) => sector(angles[i], end));
  }
  const output = [];
  const rows = area < minimum * 3 || depth < (config.minModuleWidth + gap) * 2 ? 1 : 2;
  const left = uMin - 1, right = uMax + 1, bottom = vMin - 1, top = vMax + 1;
  const rectangle = (u0, u1, v0, v1) => path([[u0, v0], [u1, v0], [u1, v1], [u0, v1]]
    .map(([u, v]) => basis.world(u, v)));
  const cross = rows === 2 ? locateCut(vMin, vMax, area / 2,
    value => areaOf(intersection(parents, [rectangle(left, right, bottom, value)]).flatMap(ringsOf))) : 0;
  for (let row = 0; row < rows; row++) {
    const start = rows === 2 && row === 1 ? cross : bottom;
    const end = rows === 2 && row === 0 ? cross : top;
    const rowRings = rows === 2 ? intersection(parents, [rectangle(left, right, start, end)]).flatMap(ringsOf) : parents;
    const rowArea = areaOf(rowRings);
    if (rowArea < 2) continue;
    const n = countFor(rowArea, rows === 1 ? limit : Math.floor((limit + row) / 2));
    const cuts = [left, ...fractions(n).map(fraction => locateCut(uMin, uMax, fraction * rowArea, value =>
      areaOf(intersection(rowRings, [rectangle(left, value, start, end)]).flatMap(ringsOf)))), right];
    for (let i = 0; i < n; i++) {
      output.push(rectangle(cuts[i], cuts[i + 1], start, end));
    }
  }
  return output;
}

function usableFootprint(piece, width) {
  const { outer, holes } = piece;
  const rings = ringsOf(piece);
  if (areaOf(rings) < 2) return false;
  const direction = Math.sign(Clipper.Clipper.Area(outer));
  const convex = !holes.length && outer.every((a, i) => {
    const b = outer[(i + 1) % outer.length], c = outer[(i + 2) % outer.length];
    return direction * ((b.X - a.X) * (c.Y - b.Y) - (b.Y - a.Y) * (c.X - b.X)) >= 0;
  });
  if (!convex) return hasModuleSpace(rings, width);
  return outer.every((a, i) => {
    const b = outer[(i + 1) % outer.length];
    const dx = b.X - a.X, dy = b.Y - a.Y;
    const span = width * scale * Math.hypot(dx, dy);
    return outer.some(p => Math.abs(dx * (p.Y - a.Y) - dy * (p.X - a.X)) >= span);
  });
}

export function blockFaces(corners) {
  const base = Array.from({ length: corners }, (_, i) => i);
  const roof = base.map(i => i + corners).reverse();
  const walls = base.map((i) => {
    const j = (i + 1) % corners;
    return [i, i + corners, j + corners, j];
  });
  return [base, roof, ...walls];
}

function parcelRoof(config, basis, bounds, nominal, datum) {
  if (config.roofStyle === 'level' || !config.roofFlow) {
    return { at: () => datum + nominal, clip: polygon => [polygon] };
  }
  const columns = Math.min(8, Math.max(4, Math.ceil((bounds[1] - bounds[0]) / 10)));
  const breadth = bounds[3] - bounds[2];
  const rows = breadth < 12 ? 2 : breadth > 52 ? 6 : 4;
  // Extend past the perimeter by two clip units so snapping cannot shorten the roof along the edge.
  const [u0, u1, v0, v1] = bounds.map((value, i) => value + (i % 2 === 0 ? -2 : 2) / scale);
  const twist = (config.roofTwist ?? 25) / 100;
  const flow = config.roofFlow / 100;
  const spread = config.heightVariation / 100;
  // Multiplicative hashing gives successive variation seeds distinct roof profiles.
  const phase = (Math.imul(config.seed, 0x9e3779b9) >>> 0) / 2 ** 32 * Math.PI * 2;
  const grid = Array.from({ length: rows + 1 }, (_, row) => Array.from({ length: columns + 1 }, (_, column) => {
    const u = column / columns, v = row / rows;
    const along = 2 * u - 1, across = 2 * v - 1;
    const roll = twist * along * across;
    const ridge = across - .27 * twist * Math.sin(Math.PI * along);
    const crest = Math.sin(Math.PI * u);
    const sweep = .42 * crest + .17 * Math.sin(2 * Math.PI * (u - .16));
    const hips = .32 * ridge ** 2 + .084 * Math.abs(ridge);
    const shape = config.roofStyle === 'saddle' ? .40 * (along ** 2 - across ** 2) + .46 * roll
      : config.roofStyle === 'canopy' ? .43 * crest - .38 * ridge ** 2 + .17 * roll
        : sweep - hips + .22 * roll;
    const variation = .58 * spread * Math.sin(Math.PI * u + phase);
    const profile = config.depthProfile === 'crest' ? .71 + .46 * crest
      : config.depthProfile === 'terrace' ? .66 + .68 * u : 1;
    return {
      point: path([basis.world(u0 + (u1 - u0) * u, v0 + (v1 - v0) * v)])[0],
      height: datum + nominal * (profile + flow * shape + variation),
    };
  }));

  const facets = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const a = grid[j][i], b = grid[j][i + 1];
    const c = grid[j + 1][i + 1], d = grid[j + 1][i];
    // Keep broad planar faces and mirror the folds on the two sides of the crest.
    const planar = Math.abs(a.height + c.height - b.height - d.height) < .000001;
    const faces = planar ? [[a, b, c, d]] : j < rows / 2 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]];
    for (const face of faces) {
      const ring = face.map(vertex => vertex.point);
      facets.push({ ring, box: pathBounds(ring) });
    }
  }

  function at(point) {
    const [u, v] = basis.local(point);
    const s = Math.max(0, Math.min(columns, (u - u0) / (u1 - u0) * columns));
    const t = Math.max(0, Math.min(rows, (v - v0) / (v1 - v0) * rows));
    const i = Math.min(columns - 1, Math.floor(s)), j = Math.min(rows - 1, Math.floor(t));
    const x = s - i, z = t - j;
    const a = grid[j][i].height, b = grid[j][i + 1].height;
    const c = grid[j + 1][i + 1].height, d = grid[j + 1][i].height;
    if (j < rows / 2) return z <= x ? a * (1 - x) + b * (x - z) + c * z : a * (1 - z) + d * (z - x) + c * x;
    return x + z <= 1 ? a * (1 - x - z) + b * x + d * z : b * (1 - z) + d * (1 - x) + c * (x + z - 1);
  }

  function clip(polygon) {
    const [x0, z0, x1, z1] = pathBounds(polygon.outer);
    const rings = ringsOf(polygon);
    return facets.flatMap(({ ring, box: [a, b, c, d] }) =>
      x0 < c && z0 < d && a < x1 && b < z1 ? intersection(rings, [ring]) : []);
  }
  return { at, clip };
}

function pathBounds(ring) {
  return ring.reduce(([x0, z0, x1, z1], { X, Y }) =>
    [Math.min(x0, X), Math.min(z0, Y), Math.max(x1, X), Math.max(z1, Y)], [Infinity, Infinity, -Infinity, -Infinity]);
}

function roofWallRings(loops, roofPatches) {
  const vertices = [...new Map(roofPatches.flat(2).map(point => [point.x + ':' + point.z, point])).values()];
  return loops.map(ring => ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    if (length <= .002) return [a];
    const breaks = [];
    for (const point of vertices) {
      const x = point.x - a.x, z = point.z - a.z;
      const along = (x * dx + z * dz) / length;
      if (along <= .001 || along >= length - .001 || Math.abs(x * dz - z * dx) > .0015 * length) continue;
      breaks.push({ point, along });
    }
    breaks.sort((left, right) => left.along - right.along);
    const base = a.base ?? 0, rise = (b.base ?? 0) - base;
    return [a, ...breaks.map(({ point, along }) => ({ ...point, base: base + rise * along / length }))];
  }));
}

function localEdges(paths, basis) {
  return paths.flatMap(ring => ring.map((p, i) => [basis.local(xy(p)), basis.local(xy(ring[(i + 1) % ring.length]))]));
}

function parcelInterior(cell, basis, bounds) {
  const [u0, u1, v0, v1] = bounds;
  const edges = localEdges(cell.paths, basis);
  let best;
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
    const u = u0 + (i + .5) / 9 * (u1 - u0), v = v0 + (j + .5) / 9 * (v1 - v0);
    if (!cell.inCell(...basis.world(u, v))) continue;
    let radius = Infinity;
    for (const [[ax, ay], [bx, by]] of edges) {
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy || 1)));
      radius = Math.min(radius, Math.hypot(u - ax - t * dx, v - ay - t * dy));
    }
    const score = radius - .16 * Math.hypot(u, v);
    if (!best || score > best.score) best = { u, v, radius, score };
  }
  return best && { ...best, edges };
}

function fitCourtyardExtent(min, requested, fits) {
  if (fits(requested)) return requested;
  let low = min, high = requested;
  for (let i = 0; i < 10 && high - low > .015; i++) {
    const mid = (low + high) / 2;
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return low;
}

function parcelCourtyard(cell, parcelBasis, interior, config) {
  if (!interior) return null;
  const depth = config.courtDepth ?? fillDefaults.courtDepth;
  const clearance = interior.radius;
  const minimumRadius = 2.25;
  const radius = clearance - Math.max(minMassingWidth, Math.min(depth, clearance * .58));
  if (radius < minimumRadius) return null;

  const turn = config.courtTurn ?? fillDefaults.courtTurn;
  const basis = turn ? axes(cell.paths[0], cell.center, turn) : parcelBasis;
  const [x, z] = parcelBasis.world(interior.u, interior.v);
  const [u, v] = basis.local({ x, z });
  const edges = turn ? localEdges(cell.paths, basis) : interior.edges;
  const reserve = offset(cell.paths, -minMassingWidth);
  const profile = Array.from({ length: 16 }, (_, i) => {
    const angle = 2 * Math.PI * i / 16;
    const sweep = .91 + .065 * Math.cos(3 * angle + .7);
    return [sweep * Math.cos(angle), sweep * Math.sin(angle) * .94];
  });
  const roomAt = (width, length) => path(profile.map(([a, b]) => basis.world(u + width * a, v + length * b)));
  const fits = (width, length) => areaOf(difference([roomAt(width, length)], reserve).flatMap(ringsOf)) < .002;
  const requestedRadius = Math.max(minimumRadius, radius * (config.courtSize ?? fillDefaults.courtSize) / 100);
  const across = fitCourtyardExtent(minimumRadius, requestedRadius, value => fits(value, value));
  const requestedLength = across * (config.courtStretch ?? fillDefaults.courtStretch) / 100;
  // Keep the selected width while extending the courtyard toward its entrances.
  const alongRadius = requestedLength === across ? across : fitCourtyardExtent(across, requestedLength, length => fits(across, length));
  const room = roomAt(across, alongRadius);
  const [left, right, front, back] = localBounds([room], basis);
  const limited = across < requestedRadius || alongRadius < requestedLength;

  const crossings = edges.filter(([[a], [b]]) => (a > u) !== (b > u)).map(([[a, y], [b, z]]) =>
    y + (z - y) * (u - a) / (b - a));
  const start = Math.max(...crossings.filter(value => value < v));
  const end = Math.min(...crossings.filter(value => value > v));
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;

  const half = Math.min(3.5, Math.max(2, across * .36));
  let bend = Math.min(1.5, across * .20);
  const along = distance => {
    const fraction = (distance - v) / (distance < v ? v - start : end - v);
    return u + bend * Math.sin(Math.PI * Math.max(-1, Math.min(1, fraction)));
  };
  const routeStations = Array.from({ length: 17 }, (_, i) => start + .15 + (end - start - .30) * i / 16);
  if (routeStations.some(station => !cell.inCell(...basis.world(along(station), station)))) bend = 0;
  const stations = Array.from({ length: 13 }, (_, i) => start - 4 + (end - start + 8) * i / 12);
  const sides = sign => stations.map(value => basis.world(along(value) + half * sign, value));
  const walk = path([...sides(1), ...sides(-1).reverse()]);
  const joined = boolean([room, walk], [], Clipper.ClipType.ctUnion).flatMap(ringsOf);
  const center = path([basis.world(u, v)])[0];
  const opening = intersection(joined, cell.paths).find(part => Clipper.Clipper.PointInPolygon(center, part.outer) !== 0);
  if (!opening) return null;
  const route = routeStations.map(station => {
    const [x, z] = basis.world(along(station), station);
    return { x, z };
  });
  return { paths: ringsOf(opening), route, width: half * 2, roomSize: [right - left, back - front], limited };
}

export function generateMassing(cell, config, sample, palette) {
  const result = { masses: [], frontages: [], podiums: [], envelope: [], courtyard: null, availableArea: 0, builtArea: 0 };
  if (!config) return result;
  config = { ...config, split: massingSplitKind(config.split), minModuleWidth: Math.max(minMassingWidth, config.minModuleWidth ?? 6) };
  result.availableArea = areaOf(cell.paths);
  if (result.availableArea < 3) return result;

  const podium = config.podium ?? 'solid';
  const hasFrontage = podium === 'frontage';
  const hasPodium = podium === 'layered';
  const hasRaisedBase = hasFrontage || hasPodium;
  const parents = cell.paths;
  let upperLimit;
  if (hasRaisedBase) {
    const span = Math.min(cell.box[2] - cell.box[0], cell.box[3] - cell.box[1]);
    const fillInset = (1 - config.occupancy / 100) * Math.min(span / 2, Math.sqrt(result.availableArea) / 2);
    upperLimit = offset(parents, -fillInset);
  }
  const basis = axes(cell.paths[0], cell.center, 0);
  const bounds = localBounds(parents, basis);
  const [uMin, uMax, vMin, vMax] = bounds;
  if (Math.min(uMax - uMin, vMax - vMin) < .1) return result;
  const nominal = Math.max(minMassingHeight, config.height) * (1 - (config.riverReduction ?? 0));
  const parcelGrade = sample(cell.center.x, cell.center.z, cell.y);
  const interior = config.split === 'fan' || config.courtyards === 'cell' ? parcelInterior(cell, basis, bounds) : null;
  const court = config.courtyards === 'cell' ? parcelCourtyard(cell, basis, interior, config) : null;
  const splitBasis = config.turn ? axes(cell.paths[0], cell.center, config.turn) : basis;
  const splitBounds = config.turn ? localBounds(parents, splitBasis) : bounds;
  const [hubX, hubZ] = interior ? basis.world(interior.u, interior.v) : [];
  // Allow for contour cleanup on both sides of the seam and for polygon snapping.
  const gapAllowance = .055;
  const requestedSeam = Math.max(minMassingGap, config.seam ?? minMassingGap);
  const seam = Math.min(maxMassingGap, requestedSeam + gapAllowance);
  const splitMasks = config.split === 'balanced' ? [] : masks(parents, config, splitBasis, splitBounds, seam,
    interior && { x: hubX, z: hubZ });
  let hub = [];
  if (config.split === 'fan' && splitMasks.length) {
    const radius = Math.min(interior.radius * .6, Math.max(1.25, seam * .72));
    hub = [path(Array.from({ length: 12 }, (_, i) => {
      const angle = 2 * Math.PI * i / 12;
      return basis.world(interior.u + radius * Math.cos(angle), interior.v + radius * Math.sin(angle));
    }))];
  }
  const openings = [...hub, ...(court?.paths ?? [])];
  const buildable = openings.length ? difference(parents, openings).flatMap(ringsOf) : parents;
  result.envelope = buildable.map(ring => ring.map(xy));
  const masked = splitMasks.map(mask => intersection(parents, [mask]));
  // A cut can sweep across a recess and leave two unrelated islands in a single mask.
  // Reduce the split count before accepting a layout that creates those extra pieces.
  const clipped = config.split === 'balanced' ? balancedPieces(parents, splitBasis, config, seam)
    : masked.length ? masked.flat() : boolean(parents, [], Clipper.ClipType.ctUnion);
  const split = config.split === 'balanced' ? clipped.length > 1 : splitMasks.length > 0;
  const simpler = () => config.density > 2 ? generateMassing(cell, { ...config, density: Math.floor(config.density * .7) }, sample, palette)
    : generateMassing(cell, { ...config, split: 'continuous' }, sample, palette);
  if (masked.some(parts => parts.length > 1)) return simpler();
  const frontageHeight = Math.max(minMassingHeight, Math.min(config.frontageHeight ?? minMassingHeight, nominal * .72));
  const minimumRoof = hasFrontage ? frontageHeight + .15 : minMassingHeight;
  const podiumHeight = Math.max(minMassingHeight, config.podiumHeight);
  const upperStep = Math.min(2.4, Math.max(.8, (nominal - frontageHeight) * .22));
  const color = palette[config.use][1];
  const width = split || hasModuleSpace(parents, config.minModuleWidth) ? config.minModuleWidth : minMassingWidth;
  const fit = (shapes, minimum) => shapes.filter(shape => usableFootprint(shape, minimum));
  const final = [];
  const frontage = [];
  for (const piece of clipped) {
    const raw = ringsOf(piece);
    // Space neighboring modules at their shared cuts, while holding the parcel edge.
    const spaced = split ? openSeam(raw, parents, seam) : raw;
    const cleaned = Clipper.Clipper.CleanPolygons(spaced, .025 * scale);
    const connected = intersection(cleaned, parents);
    if (split && connected.length !== 1) return simpler();
    for (const polygon of connected) {
      const rings = ringsOf(polygon);
      const area = areaOf(rings);
      if (area < 2) continue;
      const volumes = hasRaisedBase ? intersection(offset(rings, -Math.min(upperStep, Math.sqrt(area) * .1)), upperLimit) : [polygon];
      let upper = fit(volumes, width);
      if (!upper.length && hasRaisedBase) upper = fit([polygon], width);
      if (!upper.length && split) return simpler();
      if (!upper.length && width > minMassingWidth) upper = fit([polygon], minMassingWidth);
      // Keep the fan's access junction and the courtyard open through all building layers.
      if (openings.length) upper = upper.flatMap(piece => {
        const footprint = ringsOf(piece);
        if (!intersection(footprint, openings).length) return [piece];
        const parts = difference(footprint, openings);
        if (parts.length < 2) return fit(parts, minMassingWidth);
        // Where a through-walk reaches the perimeter, its two sides can touch at a sharp tip.
        const remaining = parts.flatMap(ringsOf);
        const spaced = parts.flatMap(part => boolean(openSeam(ringsOf(part), remaining, minMassingGap + gapAllowance), [], Clipper.ClipType.ctUnion));
        return fit(spaced, minMassingWidth);
      });
      if (!upper.length) continue;
      if (hasRaisedBase) frontage.push(...(openings.length ? difference(rings, openings) : [polygon]));
      final.push(...upper);
    }
  }

  const pieces = final.filter(polygon => areaOf(ringsOf(polygon)) >= 2);
  const roof = parcelRoof(config, basis, bounds, nominal, parcelGrade);
  const gradeRings = hasPodium ? [...parents, ...pieces.map(piece => piece.outer)] : [];
  const podiumTop = hasPodium ? gradeRings.reduce((grade, ring) => ring.reduce((high, point) => {
    const { x, z } = xy(point);
    return Math.max(high, sample(x, z, cell.y));
  }, grade), parcelGrade) + podiumHeight : null;
  let opening, openingAxis;
  const openingShift = config.openingShift ?? 0;
  if (podium === 'passage') {
    openingAxis = axes(cell.paths[0], cell.center, config.openingTurn ?? 0);
    const [lo, hi] = localBounds(parents, openingAxis);
    const half = (config.openingWidth ?? 6) / 2;
    opening = path([[lo - 4, -half], [hi + 4, -half], [hi + 4, half], [lo - 4, half]]
      .map(([x, z]) => openingAxis.world(x, z + openingShift)));
  }
  if (hasFrontage) {
    for (const part of frontage) {
      const area = areaOf(ringsOf(part));
      if (area < .1) continue;
      const [polygon, ...holes] = ringsOf(part).map(ring => ring.map(xy));
      const { x, z } = cell.center;
      const y = parcelGrade;
      for (const ring of [polygon, ...holes]) for (const point of ring) {
        const ground = sample(point.x, point.z, cell.y) - y;
        point.base = ground - .08;
        point.roof = ground + frontageHeight;
      }
      result.frontages.push({ x, y, z, polygon, holes, color });
      result.builtArea += area;
    }
  }
  let lift = 0;
  for (const polygon of pieces) {
    const area = areaOf(ringsOf(polygon));
    const loops = ringsOf(polygon).map(ring => ring.map(xy));
    const outline = loops[0];
    const x = outline.reduce((sum, p) => sum + p.x, 0) / outline.length;
    const z = outline.reduce((sum, p) => sum + p.z, 0) / outline.length;
    const roofPatches = roof.clip(polygon).map(part => ringsOf(part).map(ring => ring.map(xy)));
    if (!roofPatches.length) continue;
    const grade = Math.max(...outline.map(point => sample(point.x, point.z, cell.y)));
    const openingSides = openingAxis ? outline.map(point => openingAxis.local(point)[1] - openingShift) : [];
    const cross = opening && Math.min(...openingSides) < -.15 && Math.max(...openingSides) > .15;
    const voids = cross ? intersection(ringsOf(polygon), [opening]) : [];
    const voidArea = areaOf(voids.flatMap(ringsOf));
    const raised = voidArea > 1.4 && area - voidArea >= Math.max(4, area * .12);
    const openingHeight = raised ? Math.max(2.5, config.podiumHeight) : 0;
    const y = podiumTop ?? grade + openingHeight;
    const lowestRoof = Math.min(...[...loops.flat(), ...roofPatches.flat(2)].map(roof.at));
    lift = Math.max(lift, y + minimumRoof - lowestRoof + .000001);
    const groundParts = [];
    if (raised) {
      const remnants = difference(ringsOf(polygon), [opening]);
      for (const remnant of remnants) {
        const supportArea = areaOf(ringsOf(remnant));
        if (supportArea < 2) continue;
        result.builtArea += supportArea;
        const [polygon, ...holes] = ringsOf(remnant).map(ring => ring.map(xy));
        const base = Math.min(...polygon.map(point => sample(point.x, point.z, grade)));
        const roof = grade + openingHeight - base;
        for (const loop of [polygon, ...holes]) for (const point of loop) point.roof = roof;
        groundParts.push({ polygon, holes, x, z, y: base, height: roof, color, faceted: true });
      }
    }
    if (!hasRaisedBase && !raised) result.builtArea += area;
    if (config.followGround && !hasPodium && !raised) {
      for (const loop of loops) for (const point of loop) point.base = sample(point.x, point.z, grade) - grade - .08;
    }
    result.masses.push({ x, z, y, polygon: outline, holes: loops.slice(1), roofPatches, color, faceted: true, block: true,
      podium: podium === 'passage' && !raised ? 'solid' : podium, screen: config.screen, openness: config.openness,
      groundParts, opening: raised ? voids.map(p => ringsOf(p).map(ring => ring.map(xy))) : [], openingHeight });
  }
  // Fit the single roof above every base and passage without changing the height at the seams.
  for (const form of result.masses) {
    const loops = [form.polygon, ...form.holes];
    form.roofAt = point => roof.at(point) + lift - form.y;
    const roofVertices = form.roofPatches.flat(2);
    for (const point of [...loops.flat(), ...roofVertices]) point.roof = form.roofAt(point);
    form.wallRings = roofWallRings(loops, form.roofPatches);
    form.height = Math.max(...roofVertices.map(point => point.roof));
  }
  if (hasPodium && pieces.length) {
    const outline = boolean(pieces.flatMap(ringsOf), [], Clipper.ClipType.ctUnion).flatMap(ringsOf);
    const foot = boolean(frontage.flatMap(ringsOf), [], Clipper.ClipType.ctUnion).flatMap(ringsOf);
    result.podiums = podiumSlabs(outline, buildable, frontage.flatMap(piece => piece.holes), podiumTop, {
      ...config, ...cell.center, podiumHeight, grade: cell.y, color,
    }, sample, foot);
    result.builtArea = areaOf(foot);
  }
  if (!result.masses.length && split) return simpler();
  if (court && result.masses.length) {
    const { paths, ...details } = court;
    result.courtyard = { ...details, rings: paths.map(ring => ring.map(xy)) };
  }
  return result;
}


function contains(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

export function pathOracle(partition) {
  const step = 10;
  const rows = new Map();
  const areas = Object.values(partition.paths).flat().map(rings => {
    const xs = rings[0].map(([x]) => x), zs = rings[0].map(([, z]) => z);
    const mapped = rings.map(ring => {
      const buckets = new Map();
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if (a[1] === b[1]) continue;
        for (let row = Math.floor(Math.min(a[1], b[1]) / step); row <= Math.floor(Math.max(a[1], b[1]) / step); row++) {
          if (!buckets.has(row)) buckets.set(row, []);
          buckets.get(row).push([a, b]);
        }
      }
      return buckets;
    });
    return { mapped, bounds: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
  });
  for (const area of areas) {
    for (let row = Math.floor(area.bounds[1] / step); row <= Math.floor(area.bounds[3] / step); row++) {
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row).push(area);
    }
  }
  return (x, z) => {
    const row = Math.floor(z / step);
    function within(buckets) {
      let inside = false;
      for (const [[ax, az], [bx, bz]] of buckets.get(row) ?? []) {
        if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
      }
      return inside;
    }
    return (rows.get(row) ?? []).some(({ mapped, bounds }) => x >= bounds[0] && x <= bounds[2]
      && within(mapped[0]) && !mapped.slice(1).some(within));
  };
}

export const mergeDefaults = { width: 9, clearance: 4.5, roofDepth: 3, landing: 3, surface: 'mapped' };

function frontage(forms) {
  return forms.flatMap(form => form.polygon.flatMap((point, index) => {
    const end = form.polygon[(index + 1) % form.polygon.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(end.x - point.x, end.z - point.z) / 4));
    return Array.from({ length: steps }, (_, i) => ({
      x: point.x + (end.x - point.x) * i / steps,
      z: point.z + (end.z - point.z) * i / steps,
      form,
    }));
  }));
}

const outerRing = ring => ring.map(point => [point.x, point.z]);

export function mergeAcrossPath(formsA, formsB, config, onPath, grade) {
  if (!formsA?.length || !formsB?.length) return { error: 'Populate both cells to join their forms.' };
  const from = frontage(formsA), to = frontage(formsB);
  const pairs = [];
  for (const a of from) for (const b of to) {
    const distance = Math.hypot(a.x - b.x, a.z - b.z);
    if (distance > 1 && distance < 70) pairs.push({ a, b, distance });
  }
  pairs.sort((a, b) => a.distance - b.distance);
  let encounteredPath = false;
  const roofY = ({ form, x, z }) => form.y + (form.roofAt?.({ x, z }) ?? Math.min(...form.polygon.map(point => point.roof)));
  for (const { a, b, distance } of pairs.slice(0, 260)) {
    const dx = (b.x - a.x) / distance, dz = (b.z - a.z) / distance;
    const steps = Math.max(3, Math.ceil(distance / .9));
    const ground = [];
    let crossing = 0;
    for (let i = 1; i < steps; i++) {
      const x = a.x + (b.x - a.x) * i / steps, z = a.z + (b.z - a.z) * i / steps;
      for (const side of [0, -.35, .35]) {
        const px = x - dz * side * config.width, pz = z + dx * side * config.width;
        if (onPath(px, pz)) {
          if (side === 0) crossing++;
          ground.push(grade(px, pz));
        }
      }
    }
    if (crossing < Math.max(1, Math.floor(steps * .22))) continue;
    encounteredPath = true;
    const pathY = Math.max(...ground);
    const podium = [a.form.podium, b.form.podium].some(type => type === 'layered' || type === 'passage');
    const level = (config.surface ?? 'mapped') !== 'mapped' || podium ? Math.max(a.form.y, b.form.y) : -Infinity;
    const y = Math.max(pathY + config.clearance, level);
    if (y + config.roofDepth > Math.min(roofY(a), roofY(b)) + .1) continue;
    const doesLand = (form, x, z) => contains(outerRing(form.polygon), x, z)
      && !form.holes.some(hole => contains(outerRing(hole), x, z));
    const aInset = { x: a.x - dx * config.landing, z: a.z - dz * config.landing };
    const bInset = { x: b.x + dx * config.landing, z: b.z + dz * config.landing };
    if (!doesLand(a.form, aInset.x, aInset.z) || !doesLand(b.form, bInset.x, bInset.z)) continue;
    if (y + config.roofDepth > Math.min(roofY({ ...aInset, form: a.form }), roofY({ ...bInset, form: b.form })) + .1) continue;

    const theta = Math.atan2(dz, dx);
    const radius = config.width / 2;
    const faceted = a.form.faceted && b.form.faceted;
    const block = a.form.block && b.form.block;
    let polygon;
    if (block) {
      polygon = [[aInset, -1], [bInset, -1], [bInset, 1], [aInset, 1]].map(([point, side]) =>
        ({ x: point.x - side * dz * radius, z: point.z + side * dx * radius, roof: config.roofDepth }));
    } else {
      const segments = faceted ? 5 : 12;
      polygon = [];
      for (const [point, start] of [[bInset, theta - Math.PI / 2], [aInset, theta + Math.PI / 2]]) {
        for (let index = 0; index <= segments; index++) {
          const angle = start + Math.PI * index / segments;
          polygon.push({ x: point.x + Math.cos(angle) * radius, z: point.z + Math.sin(angle) * radius, roof: config.roofDepth });
        }
      }
    }
    return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y, polygon, holes: [], distance, clearance: y - pathY, color: a.form.color, faceted, block };
  }
  return { error: encounteredPath
    ? 'The span needs room to land and roofs above the passage. Try lower clearance, less overlap, or taller forms.'
    : 'Choose two nearby cells on opposite sides of a mapped path.' };
}
