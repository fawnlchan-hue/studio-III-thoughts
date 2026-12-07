import { ShapeUtils, Vector2 } from 'three';
import Clipper from './vendor/clipper.mjs';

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
    terrain: value?.terrain !== false, context: value?.context !== false,
    network: value?.network === true,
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

function terrainGrid([x, z, width, depth], ground) {
  const nx = ground ? Math.max(1, Math.min(96, Math.ceil(width / 2.5))) : 1;
  const nz = ground ? Math.max(1, Math.min(96, Math.ceil(depth / 2.5))) : 1;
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
  const size = [crop[2], crop[3], high - low];
  const factor = 1000 / settings.scale;
  return { site: size, print: size.map((meters, axis) => meters * factor + (axis === 2 ? settings.base : 0)) };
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
  const triangles = baseTriangles(model, model.low - settings.base / factor).concat(model.triangles);
  const buffer = new ArrayBuffer(84 + triangles.length * 50);
  const header = new TextEncoder().encode('West Village massing study | STL millimetres | 1:' + settings.scale);
  new Uint8Array(buffer, 0, 80).set(header);
  const data = new DataView(buffer);
  data.setUint32(80, triangles.length, true);
  let at = 84;
  for (const triangle of triangles) {
    const vertices = triangle.map(([vx, vy, vz]) => [(vx - x) * factor, (z + depth - vz) * factor, (vy - model.low) * factor + settings.base]);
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
