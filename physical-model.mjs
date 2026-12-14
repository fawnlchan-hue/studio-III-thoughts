import { ShapeUtils, Vector2 } from 'three';
import Clipper from './vendor/clipper.mjs';
import { terrainSampler } from './plan-core.mjs';
import { printColumnRadius, printColumnSides, selectPrintPosts } from './tectonics.mjs';

export const printDetailLevels = {
  auto: 'Automatic by scale', detailed: 'Detailed envelope', simplified: 'Simplified envelope', block: 'Flat-roof blocks',
};
export const defaultPrintArea = 248;

export function physicalSettings(value = {}) {
  const { crop } = value ?? {};
  const limit = (value, low, high, fallback) => Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : fallback;
  return {
    crop: crop?.length === 4 && Array.from(crop).every(Number.isFinite) ? [
      limit(crop[0], -20000, 20000, 0), limit(crop[1], -20000, 20000, 0),
      limit(crop[2], 1, 5000, 1), limit(crop[3], 1, 5000, 1),
    ] : null,
    scale: Math.round(limit(value?.scale, 10, 20000, 500)),
    base: limit(value?.base, 1, 30, 3),
    printArea: Math.round(limit(value?.printArea, 80, 500, defaultPrintArea)),
    terrain: value?.terrain !== false, context: value?.context !== false,
    network: value?.network === true,
    layer: ['terrain', 'massing', 'parcels'].includes(value?.layer) ? value.layer : 'combined',
    stock: limit(value?.stock, .5, 25, 2),
    detail: Object.hasOwn(printDetailLevels, value?.detail) ? value.detail : 'auto',
    parcel: typeof value?.parcel === 'string' ? value.parcel : '',
    selectedParcels: Array.isArray(value?.selectedParcels) ? [...new Set(value.selectedParcels.filter(id => typeof id === 'string' && id))] : [],
    overrides: Object.fromEntries(Object.entries(value?.overrides ?? {}).filter(([, detail]) =>
      ['detailed', 'simplified', 'block', 'omit'].includes(detail))),
  };
}

const epsilon = .00001;
const pointKey = point => point.map(value => Math.round(value * 10000)).join(',');
const cross = (a, b, c) => {
  const u = b.map((value, i) => value - a[i]), v = c.map((value, i) => value - a[i]);
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
};

function capFaces(segments, axis, limit, side) {
  const edges = new Map(), neighbors = new Map(), points = new Map();
  for (const [a, b] of segments) {
    const ia = pointKey(a), ib = pointKey(b);
    if (ia === ib) continue;
    const edge = [ia, ib].sort().join('/');
    if (edges.has(edge)) edges.delete(edge);
    else edges.set(edge, [ia, ib]);
    points.set(ia, a);
    points.set(ib, b);
  }
  const connect = (a, b) => {
    if (!neighbors.has(a)) neighbors.set(a, new Set());
    neighbors.get(a).add(b);
  };
  for (const [a, b] of edges.values()) { connect(a, b); connect(b, a); }
  const flatAxis = axis === 0 ? 2 : 0;
  const loops = [];
  while (neighbors.size) {
    const start = neighbors.keys().next().value;
    const ring = [start];
    let end = start;
    while (neighbors.get(end)?.size) {
      const next = neighbors.get(end).values().next().value;
      neighbors.get(end).delete(next);
      neighbors.get(next).delete(end);
      if (!neighbors.get(end).size) neighbors.delete(end);
      if (!neighbors.get(next).size) neighbors.delete(next);
      end = next;
      if (end === start) break;
      ring.push(end);
    }
    if (end === start && ring.length > 2) loops.push(ring.map(key => {
      const point = points.get(key);
      return { X: Math.round(point[flatAxis] * 10000), Y: Math.round(point[1] * 10000) };
    }));
  }
  if (!loops.length) return [];
  const clip = new Clipper.Clipper();
  const tree = new Clipper.PolyTree();
  clip.PreserveCollinear = true;
  clip.AddPaths(loops, Clipper.PolyType.ptSubject, true);
  clip.Execute(Clipper.ClipType.ctUnion, tree, Clipper.PolyFillType.pftEvenOdd, Clipper.PolyFillType.pftEvenOdd);
  return Clipper.JS.PolyTreeToExPolygons(tree).flatMap(({ outer, holes }) => {
    const rings = [outer, ...holes].map(ring => ring.map(({ X, Y }) => new Vector2(X / 10000, Y / 10000)));
    const faces = ShapeUtils.triangulateShape(rings[0], rings.slice(1));
    const vertices = rings.flat().map(({ x, y }) => axis === 0 ? [limit, y, x] : [x, y, limit]);
    return faces.map(indices => {
      const triangle = indices.map(i => vertices[i]);
      return cross(...triangle)[axis] * side > 0 ? triangle.reverse() : triangle;
    });
  });
}

function clipAt(faces, axis, limit, side) {
  const kept = [];
  let cut = false;
  const distance = point => (point[axis] - limit) * side;
  for (const face of faces) {
    const distances = face.map(distance);
    if (distances.every(value => value >= -epsilon)) { kept.push(face); continue; }
    cut = true;
    if (distances.every(value => value < -epsilon)) continue;
    const polygon = [];
    for (const [i, a] of face.entries()) {
      const j = (i + 1) % face.length;
      const inside = distances[i] >= -epsilon, nextInside = distances[j] >= -epsilon;
      if (inside) polygon.push(a);
      if (inside === nextInside) continue;
      const t = distances[i] / (distances[i] - distances[j]), b = face[j];
      const point = a.map((value, k) => k === axis ? limit : value + t * (b[k] - value));
      if (Math.abs(distances[i]) > epsilon && Math.abs(distances[j]) > epsilon) polygon.push(point);
    }
    if (polygon.length < 3) continue;
    kept.push(polygon);
  }
  if (!cut) return kept;
  const segments = [];
  for (const face of kept) for (const [i, a] of face.entries()) {
    const b = face[(i + 1) % face.length];
    if (Math.abs(distance(a)) <= epsilon && Math.abs(distance(b)) <= epsilon) segments.push([a, b]);
  }
  return kept.concat(capFaces(segments, axis, limit, side));
}

function clippedTriangles(mesh, [x, z, width, depth]) {
  let faces = [];
  const { positions, indices } = mesh;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    minX = Math.min(minX, positions[i]); maxX = Math.max(maxX, positions[i]);
    minZ = Math.min(minZ, positions[i + 2]); maxZ = Math.max(maxZ, positions[i + 2]);
  }
  if (maxX < x || minX > x + width || maxZ < z || minZ > z + depth) return [];
  for (let i = 0; i < indices.length; i += 3) {
    const face = [indices[i], indices[i + 1], indices[i + 2]].map(index => [
      positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2],
    ]);
    faces.push(face);
  }
  for (const [axis, limit, side] of [[0, x, 1], [0, x + width, -1], [2, z, 1], [2, z + depth, -1]]) {
    if (faces.length) faces = clipAt(faces, axis, limit, side);
  }
  return faces.flatMap(face => Array.from({ length: face.length - 2 }, (_, i) => [face[0], face[i + 1], face[i + 2]]))
    .filter(triangle => Math.hypot(...cross(...triangle)) > 1e-8);
}

export function printTerrainSampler(model, sample = terrainSampler(model)) {
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity, low = Infinity;
  for (const { group, positions } of model.objects) {
    if (group !== 'terrain') continue;
    for (let i = 0; i < positions.length; i += 3) {
      west = Math.min(west, positions[i]); east = Math.max(east, positions[i]);
      north = Math.min(north, positions[i + 2]); south = Math.max(south, positions[i + 2]);
      low = Math.min(low, positions[i + 1]);
    }
  }
  if (!Number.isFinite(low)) return () => 0;
  return (x, z) => {
    // Extend the boundary grade into crop padding. Fill missing mesh samples from nearby grades.
    x = Math.max(west, Math.min(east, x));
    z = Math.max(north, Math.min(south, z));
    const height = sample(x, z);
    if (Number.isFinite(height)) return height;
    for (const step of [2.5, 5, 10, 20, 40, 80]) {
      let total = 0, count = 0;
      for (const dx of [-step, 0, step]) for (const dz of [-step, 0, step]) {
        if (!dx && !dz) continue;
        const neighbor = sample(x + dx, z + dz);
        if (!Number.isFinite(neighbor)) continue;
        total += neighbor;
        count++;
      }
      if (count) return total / count;
    }
    return low;
  };
}

function terrainGrid([x, z, width, depth], ground, nx = terrainIntervals(width, ground), nz = terrainIntervals(depth, ground)) {
  const rows = [];
  for (let j = 0; j <= nz; j++) {
    const row = [];
    for (let i = 0; i <= nx; i++) {
      const start = x + width * i / nx, end = z + depth * j / nz;
      row.push([start, ground?.(start, end) ?? 0, end]);
    }
    rows.push(row);
  }
  return rows;
}

const terrainIntervals = (length, ground) => ground ? Math.max(1, Math.min(384, Math.ceil(length / 2.5))) : 1;

export function prepareTerrainTiles(crop, ground, columns, rows) {
  const across = Math.ceil(terrainIntervals(crop[2], ground) / columns);
  const down = Math.ceil(terrainIntervals(crop[3], ground) / rows);
  const grid = terrainGrid(crop, ground, across * columns, down * rows);
  let low = Infinity;
  for (const row of grid) for (const [, y] of row) low = Math.min(low, y);
  return Array.from({ length: columns * rows }, (_, i) => {
    const column = i % columns, row = Math.floor(i / columns);
    const x = column * across, z = row * down;
    const [left, , north] = grid[z][x];
    const [right, , south] = grid[z + down][x + across];
    return { grid: grid.slice(z, z + down + 1).map(line => line.slice(x, x + across + 1)),
      crop: [left, north, right - left, south - north], low, terrain: Boolean(ground), triangles: [] };
  });
}

export function preparePhysicalModel(meshes, crop, ground) {
  const triangles = meshes.flatMap(mesh => clippedTriangles(mesh, crop));
  const grid = terrainGrid(crop, ground);
  let low = Infinity, high = -Infinity;
  const measure = point => { low = Math.min(low, point[1]); high = Math.max(high, point[1]); };
  for (const triangle of triangles) triangle.forEach(measure);
  if (ground || !triangles.length) for (const row of grid) row.forEach(measure);
  return { triangles, grid, crop, low, high, terrain: Boolean(ground) };
}

export function physicalDimensions(model, settings) {
  const { crop, high, low } = model;
  const size = [...(model.footprintSize ?? [crop[2], crop[3]]), high - low];
  const factor = 1000 / settings.scale;
  return { site: size, print: size.map((meters, axis) => meters * factor + (axis === 2 && model.base !== false ? settings.base : 0)) };
}

function baseTriangles({ grid, low, terrain }, base) {
  const height = ([x, y, z]) => [x, terrain ? y : low, z];
  const below = ([x, , z]) => [x, base, z];
  const raw = [];
  for (let j = 0; j < grid.length - 1; j++) for (let i = 0; i < grid[j].length - 1; i++) {
    const [a, b, c, d] = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]].map(height);
    raw.push([a, d, b], [b, d, c], [below(a), below(b), below(d)], [below(b), below(c), below(d)]);
  }
  const boundary = [grid[0], grid.map(row => row.at(-1)), grid.at(-1).slice().reverse(), grid.map(row => row[0]).reverse()];
  for (const side of boundary) for (let i = 1; i < side.length; i++) {
    const a = height(side[i - 1]), b = height(side[i]);
    raw.push([a, b, below(a)], [b, below(b), below(a)]);
  }
  return raw;
}

export function physicalStl(model, settings) {
  const factor = 1000 / settings.scale;
  const [x, z, , depth] = model.crop;
  const base = model.base === false ? 0 : settings.base;
  const originY = model.low - base / factor;
  const triangles = model.base === false ? model.triangles : baseTriangles(model, originY).concat(model.triangles);
  const buffer = new ArrayBuffer(84 + triangles.length * 50);
  const header = new TextEncoder().encode('West Village massing study | STL millimetres | 1:' + settings.scale);
  new Uint8Array(buffer, 0, 80).set(header);
  const data = new DataView(buffer);
  data.setUint32(80, triangles.length, true);
  let at = 84;
  for (const triangle of triangles) {
    const vertices = triangle.map(([vx, vy, vz]) => [(vx - x) * factor, (z + depth - vz) * factor, (vy - originY) * factor]);
    const normal = cross(...vertices);
    const length = Math.hypot(...normal) || 1;
    for (const value of [...normal.map(value => value / length), ...vertices.flat()]) {
      data.setFloat32(at, value, true);
      at += 4;
    }
    at += 2;
  }
  return buffer;
}

const contourScale = 10000;
const contourPoint = (x, z) => ({ X: Math.round(x * contourScale), Y: Math.round(z * contourScale) });
const rectangle = (x, z, w, d) => [contourPoint(x, z), contourPoint(x + w, z), contourPoint(x + w, z + d), contourPoint(x, z + d)];
const contourRings = ({ outer, holes }) => [outer, ...holes];
const contourArea = part => Math.abs(contourRings(part).reduce((sum, ring) => sum + Clipper.Clipper.Area(ring), 0)) / contourScale ** 2;

function contourBoolean(subject, clip = [], operation = Clipper.ClipType.ctUnion) {
  if (!subject.length) return [];
  const engine = new Clipper.Clipper();
  const tree = new Clipper.PolyTree();
  engine.StrictlySimple = true;
  engine.PreserveCollinear = true;
  engine.AddPaths(subject, Clipper.PolyType.ptSubject, true);
  if (clip.length) engine.AddPaths(clip, Clipper.PolyType.ptClip, true);
  engine.Execute(operation, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return Clipper.JS.PolyTreeToExPolygons(tree);
}

export function parcelPlacementSvg(parcels, crop, settings) {
  const [x, z, width, depth] = crop;
  const factor = 1000 / settings.scale, w = width * factor, h = depth * factor;
  const sheetWidth = Math.max(w + 12, 122);
  const boundary = [rectangle(...crop)];
  const coordinate = (X, Y) => [(X / contourScale - x) * factor, (Y / contourScale - z) * factor];
  const escape = text => text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
  const labels = [], paths = [];
  for (const { label, parcel } of parcels) {
    if (resolvedPrintDetail(settings, parcel.id) === 'omit') continue;
    const footprints = (parcel.placementRings ?? parcel.baseRings)?.map(ring => ring.map(([x, z]) => contourPoint(x, z)))
      ?? [...parcel.forms, ...parcel.podiums].flatMap(shape =>
        [shape.polygon, ...shape.holes].map(ring => ring.map(point => contourPoint(point.x, point.z))));
    const pieces = contourBoolean(footprints, boundary, Clipper.ClipType.ctIntersection)
      .sort((a, b) => contourArea(b) - contourArea(a));
    if (!pieces.length) continue;
    const rings = contourRings(pieces[0]).map(ring => ring.map(({ X, Y }) => new Vector2(...coordinate(X, Y))));
    const flat = rings.flat();
    const candidates = ShapeUtils.triangulateShape(rings[0], rings.slice(1)).map(face => face.map(i => flat[i]));
    const area = triangle => Math.abs(ShapeUtils.area(triangle));
    const anchor = candidates.reduce((best, triangle) => !best || area(triangle) > area(best) ? triangle : best, null);
    if (!anchor) continue;
    const cx = anchor.reduce((sum, point) => sum + point.x / 3, 0), cy = anchor.reduce((sum, point) => sum + point.y / 3, 0);
    const name = escape(label);
    const d = pieces.flatMap(contourRings).map(ring => 'M' + ring.map(({ X, Y }) =>
      coordinate(X, Y).map(value => value.toFixed(3)).join(',')).join('L') + 'Z').join('');
    const size = Math.min(3.6, Math.max(1.5, Math.sqrt(contourArea(pieces[0])) * factor * .31));
    paths.push(`<path d="${d}"><title>${name}</title></path>`);
    labels.push(`<text x="${cx.toFixed(3)}" y="${cy.toFixed(3)}" font-size="${size.toFixed(2)}"><title>${name}</title>${name.replace(/^Parcel /, '')}</text>`);
  }
  const guide = labels.length ? 'Numbers identify the parcels. Align the rectangle with the terrain edges.' : 'No proposed massings within this crop.';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetWidth}mm" height="${h + 24}mm" viewBox="-6 -14 ${sheetWidth} ${h + 24}">
  <title>West Village parcel placement plan at 1:${settings.scale}</title>
  <desc>Print at 100 percent. The rectangle matches the printed terrain in millimetres.</desc>
  <rect x="-6" y="-14" width="${sheetWidth}" height="${h + 24}" fill="white"/>
  <g font-family="sans-serif" fill="#152c42">
    <text y="-8" font-size="4" font-weight="bold">West Village · Parcel placement · 1:${settings.scale}</text>
    <text y="-3" font-size="2.7">${guide}</text>
    <rect width="${w}" height="${h}" fill="none" stroke="#152c42" stroke-width=".25"/>
    <g fill="#deecf6" fill-rule="evenodd" stroke="#376783" stroke-width=".19">${paths.join('\n')}</g>
    <g text-anchor="middle" dominant-baseline="central" font-weight="bold" paint-order="stroke" stroke="white" stroke-width=".45">${labels.join('\n')}</g>
    <text y="${h + 5}" font-size="2.7">Print at 100% · Crop ${w.toFixed(1)} × ${h.toFixed(1)} mm</text>
  </g>
</svg>`;
}

function contourAbove(ring, level) {
  return ring.flatMap(([x, y, z], i) => {
    const [nx, ny, nz] = ring[(i + 1) % ring.length];
    const a = y - level, b = ny - level;
    const points = a >= 0 ? [contourPoint(x, z)] : [];
    if (a * b < 0) {
      const t = a / (a - b);
      points.push(contourPoint(x + (nx - x) * t, z + (nz - z) * t));
    }
    return points;
  });
}

function terrainContours(grid, level) {
  const contours = [];
  for (let j = 0; j < grid.length - 1; j++) {
    let start = null;
    for (let i = 0; i < grid[j].length; i++) {
      const a = grid[j][i], b = grid[j][i + 1], c = grid[j + 1][i + 1], d = grid[j + 1][i];
      if (b && [a, b, c, d].every(point => point[1] >= level)) {
        start ??= a[0];
        continue;
      }
      if (start !== null) {
        contours.push(rectangle(start, a[2], a[0] - start, d[2] - a[2]));
        start = null;
      }
      if (!b) continue;
      for (const triangle of [[a, b, d], [b, c, d]]) {
        const ring = contourAbove(triangle, level);
        if (ring.length >= 3) contours.push(ring);
      }
    }
  }
  return contourBoolean(contours);
}

export function terrainCutProfiles(model, settings) {
  const [x, z, w, d] = model.crop;
  const factor = 1000 / settings.scale;
  const count = Math.max(1, Math.round(((model.high - model.low) * factor + settings.base) / settings.stock));
  if (count > 512) throw new RangeError('This crop needs ' + count + ' layers. Increase the stock thickness or use a smaller model scale.');
  // Limit the contour union workload independently of the denser STL surface.
  const keepSamples = (_, index, line) => index === line.length - 1 || index % Math.ceil((line.length - 1) / 96) === 0;
  const grid = model.grid.filter(keepSamples).map(row => row.filter(keepSamples));
  const layers = [];
  for (let i = 0; i < count; i++) {
    const level = model.low + ((i + .5) * settings.stock - settings.base) / factor;
    const part = level <= model.low || i === 0 ? [{ outer: rectangle(x, z, w, d), holes: [] }] : terrainContours(grid, level);
    if (part.length) layers.push({ number: i + 1, parts: part });
  }
  return layers;
}

export function clipTerrainCutParts(parts, crop) {
  return contourBoolean(parts.flatMap(contourRings), [rectangle(...crop)], Clipper.ClipType.ctIntersection);
}

const laserCoordinate = point => point.map(value => +value.toFixed(4)).join(',');

function roundedCutPath(ring, fixed) {
  const corners = ring.map((point, i) => {
    const previous = ring[(i + ring.length - 1) % ring.length], next = ring[(i + 1) % ring.length];
    const before = Math.hypot(previous[0] - point[0], previous[1] - point[1]);
    const after = Math.hypot(next[0] - point[0], next[1] - point[1]);
    const along = Math.min(5, before * .42, after * .42);
    if (fixed(point) || along < .025) return { start: point, end: point };
    const turn = (previous[0] - point[0]) * (next[1] - point[1]) - (previous[1] - point[1]) * (next[0] - point[0]);
    if (Math.abs(turn) < before * after * .015) return { start: point, end: point };
    const toward = (target, length) => point.map((value, axis) => value + (target[axis] - value) * along / length);
    return { start: toward(previous, before), end: toward(next, after), control: point };
  });
  return corners.map(({ start, end, control }, i) => (i ? 'L' : 'M') + laserCoordinate(start)
    + (control ? `Q${laserCoordinate(control)} ${laserCoordinate(end)}` : '')).join('') + 'Z';
}

const engravingDigits = {
  0: 'M0 1V0H.6V1Z', 1: 'M.1 .2L.3 0V1M.1 1H.5', 2: 'M0 .16L.12 0H.48L.6 .16V.36L0 1H.6',
  3: 'M0 0H.6V1H0M.14 .5H.6', 4: 'M0 0V.55H.6M.6 0V1', 5: 'M.6 0H0V.5H.6V1H0',
  6: 'M.6 0H0V1H.6V.5H0', 7: 'M0 0H.6L.21 1', 8: 'M0 1V0H.6V1ZM0 .5H.6',
  9: 'M.6 .5H0V0H.6V1H0', '-': 'M.09 .52H.51',
};

export function laserNumber(label, x, y, size, attribute = 'data-engrave-label') {
  return `<g ${attribute}="${label}" transform="translate(${laserCoordinate([x, y])}) scale(${size.toFixed(5)})" stroke-width=".065" stroke-linecap="round" stroke-linejoin="round">`
    + [...label].map((digit, i) => `<path d="${engravingDigits[digit]}" transform="translate(${+(i * .8).toFixed(2)},0)"/>`).join('') + '</g>';
}

function terrainLabelPosition(rings, label) {
  const loops = rings.map(ring => ring.map(([x, y]) => new Vector2(x, y)));
  const points = loops.flat();
  let anchor, radius = 0;
  for (const face of ShapeUtils.triangulateShape(loops[0], loops.slice(1))) {
    const triangle = face.map(index => points[index]);
    const sides = triangle.map((_, i) => triangle[(i + 1) % 3].distanceTo(triangle[(i + 2) % 3]));
    const perimeter = sides.reduce((sum, length) => sum + length, 0);
    const clearance = 2 * Math.abs(ShapeUtils.area(triangle)) / perimeter;
    if (clearance <= radius) continue;
    anchor = triangle.reduce((center, point, i) => center.addScaledVector(point, sides[i] / perimeter), new Vector2());
    radius = clearance;
  }
  if (!anchor) return null;
  const width = label.length * .8 - .2;
  const size = Math.min(4, 1.5 * radius / Math.hypot(width, 1));
  return { x: anchor.x, y: anchor.y, size, width };
}

export function terrainCutArtwork(parts, crop, scale, number, firstPiece = 1, pieces = parts.length) {
  const [x, z, w, d] = crop;
  const factor = 1000 / scale;
  const fixedX = [x, x + w].map(value => Math.round(value * contourScale));
  const fixedZ = [z, z + d].map(value => Math.round(value * contourScale));
  const coordinate = (value, [near, far], origin, span) => (value === near ? 0 : value === far ? span : value / contourScale - origin) * factor;
  const toMillimetres = ({ X, Y }) => [coordinate(X, fixedX, x, w), coordinate(Y, fixedZ, z, d)];
  const fixedPoint = ({ X, Y }) => fixedX.includes(X) || fixedZ.includes(Y);
  const fixed = ([u, v]) => u < .001 || v < .001 || u > w * factor - .001 || v > d * factor - .001;
  const layerNumber = String(number).padStart(3, '0');
  const cuts = [], marks = [];
  for (const [index, part] of parts.entries()) {
    const identifier = pieces > 1 ? `${layerNumber}-${String(firstPiece + index).padStart(2, '0')}` : layerNumber;
    const loops = contourRings(part).map(ring => {
      const clean = Clipper.Clipper.CleanPolygon(ring, .6 * contourScale / factor);
      const corners = new Set(clean.map(({ X, Y }) => `${X},${Y}`));
      const preservesBoundary = ring.every(point => !fixedPoint(point) || corners.has(`${point.X},${point.Y}`));
      return (clean.length >= 3 && preservesBoundary ? clean : ring).map(toMillimetres);
    });
    cuts.push(`<path data-cut-piece="${identifier}" d="${loops.map(ring => roundedCutPath(ring, fixed)).join('')}"/>`);
    const anchor = terrainLabelPosition(loops, identifier);
    if (anchor) marks.push({ ...anchor, identifier });
  }
  const engrave = marks.filter(({ size }) => size >= 1.5).map(({ identifier, size, width, x, y }) =>
    laserNumber(identifier, x - width * size / 2, y - size / 2, size)).join('');
  return { cut: cuts.join(''), engrave, marks };
}

export function terrainCutSvg(model, settings) {
  const layers = terrainCutProfiles(model, settings);
  const factor = 1000 / settings.scale, gap = 4, headingHeight = 7;
  const width = model.crop[2] * factor, depth = model.crop[3] * factor;
  const columns = Math.max(1, Math.min(layers.length, Math.ceil(Math.sqrt(layers.length * (depth + gap) / (width + gap)))));
  const rows = Math.ceil(layers.length / columns);
  const rowHeight = depth + headingHeight + gap;
  const svgWidth = columns * (width + gap) + gap, svgHeight = rows * rowHeight + gap;
  const artwork = layers.map(({ number, parts }, i) => {
    const position = [gap + i % columns * (width + gap), gap + headingHeight + Math.floor(i / columns) * rowHeight];
    const id = String(number).padStart(3, '0');
    return { ...terrainCutArtwork(parts, model.crop, settings.scale, number), position, id, number };
  });
  const drawings = (operation, stroke) => `<g id="${operation}" fill="none" stroke="${stroke}" stroke-width="0.01">`
    + artwork.map(({ position, id, number, [operation]: shapes }) => `<g id="${operation === 'cut' ? 'terrain-layer-' : 'engrave-layer-'}${id}" transform="translate(${position.join(' ')})">`
      + `<title>Layer ${number} from bottom</title>${operation === 'engrave' ? laserNumber(id, 0, -headingHeight, 4, 'data-layer-number') : ''}${shapes}</g>`).join('') + '</g>';
  return { layers: layers.length, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${svgWidth}mm" height="${svgHeight}mm" viewBox="0 0 ${svgWidth} ${svgHeight}">`
    + `<title>West Village terrain at 1:${settings.scale}</title><desc>Blue paths engrave layer numbers. Red paths cut the profiles. Use ${settings.stock} mm stock and stack from 001 upward.</desc>`
    + drawings('engrave', '#0000ff') + drawings('cut', '#ff0000') + '</svg>' };
}

export function resolvedPrintDetail(settings, id) {
  const detail = settings.overrides[id] ?? settings.detail;
  return detail === 'auto' ? (settings.scale <= 500 ? 'detailed' : settings.scale <= 1000 ? 'simplified' : 'block') : detail;
}

export function printMassingCrop(parcels, scale) {
  let left = Infinity, north = Infinity, right = -Infinity, south = -Infinity;
  function include(x, z, padding = 0) {
    left = Math.min(left, x - padding);
    north = Math.min(north, z - padding);
    right = Math.max(right, x + padding);
    south = Math.max(south, z + padding);
  }
  const radius = printColumnRadius(scale);
  for (const parcel of parcels) {
    const forms = parcel.forms.flatMap(form => [form, ...(form.terraceBands?.map(band => band.shape) ?? [])]);
    for (const form of [...forms, ...parcel.podiums]) for (const { x, z } of form.polygon) include(x, z);
    for (const slab of parcel.slabs ?? []) for (const ring of slab.paths) for (const { X, Y } of ring) include(X / 1000, Y / 1000);
    for (const { x, z } of parcel.posts ?? []) include(x, z, radius);
  }
  if (!Number.isFinite(left)) return null;
  // Leave room for the mesh's rounding tolerance. The STL is rebased to the finished geometry.
  const margin = Math.max(.01, scale / 100000);
  return [left - margin, north - margin, right - left + margin * 2, south - north + margin * 2];
}

function printableProfiles(parcel, boundary, settings) {
  const detail = resolvedPrintDetail(settings, parcel.id);
  if (detail === 'omit') return [];
  const factor = 1000 / settings.scale;
  const tolerance = ({ detailed: .04, simplified: .24, block: .52 })[detail] / factor;
  const feature = ({ detailed: .5, simplified: .8, block: 1 })[detail] / factor;
  const forms = parcel.forms.flatMap(form => detail === 'block'
    ? [form, ...(form.podiumExtension ? [form.terraceBands[0].shape] : [])]
    : form.terraceBands?.map(band => band.shape) ?? [form]);
  if (!forms.length && !parcel.podiums.length) return [];
  const base = Math.min(...forms.map(form => form.y), ...parcel.podiums.map(slab => slab.y));
  const rooted = [...forms, ...parcel.podiums];
  function footprint(shape) {
    return [shape.polygon, ...shape.holes].map(ring => ring.map(({ x, z }) => contourPoint(x, z)));
  }
  function fit(paths, simplify) {
    const cleaned = simplify ? Clipper.Clipper.CleanPolygons(paths, tolerance * contourScale).filter(ring => ring.length >= 3) : paths;
    return contourBoolean(cleaned, boundary, Clipper.ClipType.ctIntersection).filter(part => contourArea(part) >= feature ** 2)
      .flatMap(contourRings);
  }
  const bands = rooted.flatMap(shape => {
    const original = footprint(shape);
    const full = fit(original, true);
    if (!full.length || shape.y + shape.height <= base) return [];
    const roof = shape.roofPatches?.map(patch => patch.map(ring => ring.map(p => [p.x, p.roof + shape.y, p.z])));
    const top = shape.y + shape.height;
    const baseOfShape = shape.atriumSupported ? shape.y : base;
    const lowRoof = roof ? Math.min(...roof.flat(2).map(point => point[1])) : top;
    if (detail !== 'detailed' || !roof || top - lowRoof < feature) return [{ bottom: baseOfShape, top, paths: full }];
    const count = Math.max(1, Math.min(20, Math.ceil((top - lowRoof) / feature)));
    const slices = [{ bottom: baseOfShape, top: lowRoof, paths: full }];
    for (let i = 0; i < count; i++) {
      const bottom = lowRoof + (top - lowRoof) * i / count;
      const ceiling = lowRoof + (top - lowRoof) * (i + 1) / count;
      const contours = roof.flatMap(patch => patch.map(ring => contourAbove(ring, (ceiling + bottom) / 2)).filter(ring => ring.length >= 3));
      const paths = fit(contourBoolean(contours, full, Clipper.ClipType.ctIntersection).flatMap(contourRings), false);
      if (paths.length) slices.push({ bottom, top: ceiling, paths });
    }
    return slices;
  });
  if (detail !== 'block') for (const slab of parcel.slabs ?? []) {
    if (slab.depth < .18 / factor) continue;
    const paths = fit(slab.paths.map(ring => ring.map(({ X, Y }) => contourPoint(X / 1000, Y / 1000))), true);
    if (paths.length) bands.push({ bottom: slab.top - slab.depth, top: slab.top, paths });
  }
  const radius = printColumnRadius(settings.scale);
  for (const { x, z, y, top } of parcel.posts ?? []) {
    const ring = Array.from({ length: printColumnSides }, (_, i) => {
      const angle = 2 * Math.PI * i / printColumnSides;
      return contourPoint(x + radius * Math.cos(angle), z + radius * Math.sin(angle));
    });
    const paths = fit([ring], false);
    if (paths.length) bands.push({ bottom: y, top, paths });
  }
  const snap = elevation => Math.round((elevation - base) * contourScale) / contourScale;
  const pieces = bands.map(band => ({ bottom: snap(band.bottom), top: snap(band.top), paths: band.paths }))
    .map(band => ({ ...band, bottom: Math.max(0, band.bottom) })).filter(band => band.top > band.bottom);
  const levels = [...new Set(pieces.flatMap(piece => [piece.bottom, piece.top]))].sort((a, b) => a - b);
  const result = [];
  let below = [];
  for (let i = 1; i < levels.length; i++) {
    const bottom = levels[i - 1], top = levels[i], middle = (bottom + top) / 2;
    const merged = contourBoolean(pieces.filter(piece => piece.bottom <= middle && piece.top >= middle).flatMap(piece => piece.paths));
    const parts = bottom === 0 ? merged : merged.filter(part =>
      contourBoolean(contourRings(part), below, Clipper.ClipType.ctIntersection).some(overlap => contourArea(overlap) > epsilon));
    below = parts.flatMap(contourRings);
    result.push({ bottom, top, paths: below });
  }
  return result;
}

function profileTriangles(profiles) {
  const faces = [], stations = new Map(), welded = new Map();
  const weld = 3 / contourScale, liesOnEdge = weld;
  function vertex({ X, Y }, height) {
    if (!welded.has(height)) welded.set(height, new Map());
    const plane = welded.get(height);
    const column = Math.floor(X / 3), row = Math.floor(Y / 3);
    for (let c = column - 1; c <= column + 1; c++) for (let r = row - 1; r <= row + 1; r++) {
      for (const point of plane.get(c + ':' + r) ?? []) {
        if (Math.hypot(X / contourScale - point[0], Y / contourScale - point[2]) <= weld + epsilon) return point;
      }
    }
    const point = [X / contourScale, height, Y / contourScale];
    const bucket = column + ':' + row;
    if (!plane.has(bucket)) plane.set(bucket, []);
    plane.get(bucket).push(point);
    return point;
  }
  const add = face => {
    face = [...new Set(face)];
    if (face.length < 3) return;
    faces.push(face);
    for (const point of face) {
      if (!stations.has(point[1])) stations.set(point[1], new Set());
      stations.get(point[1]).add(point);
    }
  };
  function cap(paths, height, upper) {
    for (const part of paths) {
      const rings = contourRings(part).map(ring => ring.map(({ X, Y }) => new Vector2(X, Y)));
      const flat = rings.flat();
      for (const face of ShapeUtils.triangulateShape(rings[0], rings.slice(1))) {
        const points = face.map(index => vertex({ X: flat[index].x, Y: flat[index].y }, height));
        const longEdge = Math.max(...points.map((point, i) => {
          const next = points[(i + 1) % 3];
          return Math.hypot(point[0] - next[0], point[2] - next[2]);
        }));
        if (Math.abs(cross(...points)[1]) <= liesOnEdge * longEdge) continue;
        add(upper ? points.reverse() : points);
      }
    }
  }
  let previous = [];
  for (const { bottom, top, paths } of profiles) {
    cap(contourBoolean(previous, paths, Clipper.ClipType.ctDifference), bottom, true);
    cap(contourBoolean(paths, previous, Clipper.ClipType.ctDifference), bottom, false);
    for (const ring of paths) for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length];
      add([vertex(a, bottom), vertex(a, top), vertex(b, top), vertex(b, bottom)]);
    }
    previous = paths;
  }
  if (profiles.length) cap(contourBoolean(previous), profiles.at(-1).top, true);
  const planes = new Map([...stations].map(([level, vertices]) => [level, [
    [...vertices].sort((a, b) => a[0] - b[0]), [...vertices].sort((a, b) => a[2] - b[2]),
  ]]));
  return faces.flatMap(face => {
    const own = new Set(face);
    const ring = face.flatMap((a, i) => {
      const b = face[(i + 1) % face.length];
      if (a[1] !== b[1]) return [a];
      const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz);
      if (length < epsilon) return [a];
      const points = [];
      const axis = Math.abs(dx) <= Math.abs(dz) ? 0 : 2;
      const ordered = planes.get(a[1])[axis / 2];
      const lower = Math.min(a[axis], b[axis]) - liesOnEdge, upper = Math.max(a[axis], b[axis]) + liesOnEdge;
      let first = 0, last = ordered.length;
      while (first < last) {
        const middle = (first + last) >>> 1;
        if (ordered[middle][axis] < lower) first = middle + 1;
        else last = middle;
      }
      for (let k = first; k < ordered.length && ordered[k][axis] <= upper; k++) {
        const p = ordered[k];
        if (own.has(p)) continue;
        const x = p[0] - a[0], z = p[2] - a[2];
        const along = (x * dx + z * dz) / length;
        if (along > liesOnEdge && along < length - liesOnEdge && Math.abs(x * dz - z * dx) <= liesOnEdge * length) points.push({ p, along });
      }
      return [a, ...points.sort((a, b) => a.along - b.along).map(({ p }) => p)];
    });
    if (ring.length === 3) return [ring];
    const center = [0, 1, 2].map(axis => face.reduce((sum, point) => sum + point[axis], 0) / face.length);
    return ring.map((point, i) => [center, point, ring[(i + 1) % ring.length]]);
  }).filter(triangle => Math.hypot(...cross(...triangle)) > 1e-10);
}

function closedPrintShell(triangles) {
  const edges = new Map();
  for (const triangle of triangles) {
    const vertices = triangle.map(pointKey);
    for (let i = 0; i < 3; i++) {
      const a = vertices[i], b = vertices[(i + 1) % 3];
      if (a === b) return false;
      const forward = a < b;
      const key = forward ? a + '/' + b : b + '/' + a;
      const mask = forward ? 1 : 2;
      const used = edges.get(key) ?? 0;
      if (used & mask) return false;
      edges.set(key, used | mask);
    }
  }
  return [...edges.values()].every(mask => mask === 3);
}

function solidPrintGrid(profiles, settings) {
  let left = Infinity, right = -Infinity, north = Infinity, south = -Infinity;
  for (const { paths } of profiles) for (const ring of paths) for (const { X, Y } of ring) {
    left = Math.min(left, X); right = Math.max(right, X);
    north = Math.min(north, Y); south = Math.max(south, Y);
  }
  const width = right - left, depth = south - north;
  if (!(width > 0 && depth > 0)) return [];
  const step = Math.max(.6 * settings.scale / 1000 * contourScale, width / 144, depth / 144);
  const nx = Math.ceil(width / step), nz = Math.ceil(depth / step);
  const dx = width / nx, dz = depth / nz;
  const verticalStep = .15 * settings.scale / 1000;
  const heights = new Float64Array(nx * nz);
  for (const { top, paths } of profiles) {
    const printTop = Math.round(Math.round(top / verticalStep) * verticalStep * contourScale) / contourScale;
    for (let j = 0; j < nz; j++) {
      const scan = north + (j + .5) * dz;
      const crossings = [];
      for (const ring of paths) for (const [i, a] of ring.entries()) {
        const b = ring[(i + 1) % ring.length];
        if ((a.Y > scan) === (b.Y > scan)) continue;
        crossings.push(a.X + (b.X - a.X) * (scan - a.Y) / (b.Y - a.Y));
      }
      crossings.sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        const first = Math.max(0, Math.ceil((crossings[i] - left) / dx - .5));
        const last = Math.min(nx, Math.ceil((crossings[i + 1] - left) / dx - .5));
        heights.fill(printTop, j * nx + first, j * nx + last);
      }
    }
  }
  const at = (i, j) => i < 0 || j < 0 || i >= nx || j >= nz ? 0 : heights[j * nx + i];
  const neighbors = (i, j) => [at(i - 1, j - 1), at(i, j - 1), at(i, j), at(i - 1, j)];
  // A diagonal contact would share only an edge. Fill the smallest adjacent gap at that height.
  let changed;
  do {
    changed = false;
    for (let j = 1; j < nz; j++) for (let i = 1; i < nx; i++) {
      const [a, b, c, d] = neighbors(i, j);
      const indices = [(j - 1) * nx + i - 1, (j - 1) * nx + i, j * nx + i, j * nx + i - 1];
      if (Math.min(a, c) > Math.max(b, d)) {
        heights[indices[b >= d ? 1 : 3]] = Math.min(a, c);
        changed = true;
      } else if (Math.min(b, d) > Math.max(a, c)) {
        heights[indices[a >= c ? 0 : 2]] = Math.min(b, d);
        changed = true;
      }
    }
  } while (changed);
  const levelsPresent = [0, ...[...new Set(heights)].filter(Boolean).sort((a, b) => a - b)];
  const xLines = Array.from({ length: nx + 1 }, (_, i) => Math.round(left + i * dx));
  const zLines = Array.from({ length: nz + 1 }, (_, j) => Math.round(north + j * dz));
  const compactProfiles = levelsPresent.slice(1).map((top, index) => {
    const strips = [];
    for (let j = 0; j < nz; j++) {
      let first = -1;
      for (let i = 0; i <= nx; i++) {
        if (at(i, j) >= top) {
          if (first < 0) first = i;
        } else if (first >= 0) {
          strips.push([{ X: xLines[first], Y: zLines[j] }, { X: xLines[i], Y: zLines[j] },
            { X: xLines[i], Y: zLines[j + 1] }, { X: xLines[first], Y: zLines[j + 1] }]);
          first = -1;
        }
      }
    }
    return { bottom: levelsPresent[index], top, paths: contourBoolean(strips).flatMap(contourRings) };
  });
  const compact = profileTriangles(compactProfiles);
  if (closedPrintShell(compact)) return compact;

  const triangles = [];
  const point = ([i, j], y) => [xLines[i] / contourScale, y, zLines[j] / contourScale];
  const levels = ([i, j], low, high) => [...new Set(neighbors(i, j))].filter(height => low < height && height < high).sort((a, b) => a - b);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const height = at(i, j);
    if (!height) continue;
    const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
    const [a, b, c, d] = corners.map(corner => point(corner, height));
    const [e, f, g, h] = corners.map(corner => point(corner, 0));
    triangles.push([a, d, b], [b, d, c], [e, f, h], [f, g, h]);
    const adjacent = [at(i, j - 1), at(i + 1, j), at(i, j + 1), at(i - 1, j)];
    for (const [side, low] of adjacent.entries()) {
      if (low >= height) continue;
      const first = corners[side], last = corners[(side + 1) % 4];
      const ring = [point(first, low), ...levels(first, low, height).map(level => point(first, level)), point(first, height),
        point(last, height), ...levels(last, low, height).reverse().map(level => point(last, level)), point(last, low)];
      const start = point(first, low), end = point(last, height);
      const center = start.map((value, axis) => (value + end[axis]) / 2);
      for (const [index, vertex] of ring.entries()) triangles.push([center, vertex, ring[(index + 1) % ring.length]]);
    }
  }
  return triangles;
}

export async function prepareMassingLayer(parcels, crop, settings, beforeParcel) {
  const boundary = [rectangle(...crop)];
  let repairedParcels = 0;
  const exact = (parcel, detail) => detail === 'detailed'
    || detail === 'simplified' && (parcel.slabs?.length || parcel.posts?.length || parcel.podiums.some(shape => shape.lifted));
  const builder = parcels.some(parcel => resolvedPrintDetail(settings, parcel.id) !== 'omit'
    && (parcel.forms.length || parcel.podiums.length)) ? await import('./print-solids.mjs') : null;
  const engine = await builder?.printSolidEngine();
  function buildParcel(original) {
    const detail = resolvedPrintDetail(settings, original.id);
    if (detail === 'omit') return [];
    const parcel = { ...original, posts: detail === 'block' ? [] : selectPrintPosts(original.posts ?? [], settings.scale) };
    if (exact(parcel, detail)) {
      for (const rooted of [false, true]) {
        const smooth = builder.detailedParcelTriangles(engine, parcel, crop, settings, rooted);
        if (smooth && closedPrintShell(smooth)) return smooth;
      }
      repairedParcels++;
    }
    const profiles = printableProfiles(parcel, boundary, settings);
    const mesh = profileTriangles(profiles);
    if (closedPrintShell(mesh)) return mesh;
    if (!exact(parcel, detail)) repairedParcels++;
    if (builder) {
      // The standard envelope may fail to weld at short edges. Extrude the same contours.
      const forms = profiles.flatMap(({ bottom, top, paths }) => contourBoolean(paths).map(part => {
        const [polygon,...holes] = contourRings(part).map(ring=>ring.map(({X,Y})=>({ x:X/contourScale,z:Y/contourScale })));
        return { polygon, holes, y:bottom, height:top-bottom };
      }));
      const solid = builder.detailedParcelTriangles(engine, { forms, podiums:[] }, crop, settings);
      if (solid?.length && closedPrintShell(solid)) return solid;
    }
    return solidPrintGrid(profiles, settings);
  }
  const batches = [];
  for (const parcel of parcels) {
    if (beforeParcel) await beforeParcel();
    batches.push(buildParcel(parcel));
  }
  const triangles = batches.flat();
  const low = [Infinity, 0, Infinity], high = [-Infinity, 0, -Infinity];
  for (const triangle of triangles) for (const point of triangle) {
    for (let axis = 0; axis < 3; axis++) {
      low[axis] = Math.min(low[axis], point[axis]);
      high[axis] = Math.max(high[axis], point[axis]);
    }
  }
  return { triangles, crop, base: false, low: 0, high: high[1], repairedParcels,
    footprintSize: triangles.length ? [high[0] - low[0], high[2] - low[2]] : [0, 0],
    origin: [low[0], low[2]] };
}
