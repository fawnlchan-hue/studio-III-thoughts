import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { ShapeUtils, Vector2 } from '../vendor/three.module.js';
import Clipper from '../vendor/clipper.mjs';
import { terrainSampler } from '../plan-core.mjs';

const [source, previousFile, modelFile, output] = process.argv.slice(2);
if (!source || !previousFile || !modelFile || !output) {
  throw new Error('Usage: node tools/import_parcels.mjs source.obj previous-path-cells.json west-village.json path-cells.json');
}

const materials = { lambert8SG: 'commercial', lambert9SG: 'amenities', lambert10SG: 'residential', lambert11SG: 'public' };
const [obj, previous, model] = await Promise.all([
  readFile(source, 'utf8'), readFile(previousFile, 'utf8').then(JSON.parse), readFile(modelFile, 'utf8').then(JSON.parse),
]);
const sample = terrainSampler(model);
const scale = 1000;
const point = ([x, z]) => ({ X: Math.round(x * scale), Y: Math.round(z * scale) });
const unpack = ({ X, Y }) => [X / scale, Y / scale];
const ringsOf = ({ outer, holes }) => [outer, ...holes];
const areaOf = rings => Math.abs(rings.reduce((total, ring) => total + Clipper.Clipper.Area(ring), 0)) / scale ** 2;

function clip(subject, masks = [], type = Clipper.ClipType.ctUnion) {
  const engine = new Clipper.Clipper();
  engine.StrictlySimple = true;
  engine.AddPaths(subject, Clipper.PolyType.ptSubject, true);
  if (masks.length) engine.AddPaths(masks, Clipper.PolyType.ptClip, true);
  const tree = new Clipper.PolyTree();
  engine.Execute(type, tree, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return Clipper.JS.PolyTreeToExPolygons(tree);
}

function bounds(ring) {
  return ring.reduce(([x0, z0, x1, z1], { X, Y }) => [Math.min(x0, X), Math.min(z0, Y), Math.max(x1, X), Math.max(z1, Y)],
    [Infinity, Infinity, -Infinity, -Infinity]);
}

function centerOf(rings) {
  let area = 0, x = 0, z = 0;
  for (const ring of rings) for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length];
    const cross = a.X * b.Y - b.X * a.Y;
    area += cross;
    x += (a.X + b.X) * cross;
    z += (a.Y + b.Y) * cross;
  }
  const center = { X: x / (3 * area), Y: z / (3 * area) };
  if (Clipper.Clipper.PointInPolygon(center, rings[0]) === 1 && rings.slice(1).every(hole => !Clipper.Clipper.PointInPolygon(center, hole))) {
    return unpack(center).map(value => Number(value.toFixed(3)));
  }
  const vectors = rings.map(ring => ring.map(({ X, Y }) => new Vector2(X, Y)));
  const points = vectors.flat();
  const triangles = ShapeUtils.triangulateShape(vectors[0], vectors.slice(1)).map(face => face.map(index => points[index]));
  const areaOfTriangle = ([a, b, c]) => Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  const triangle = triangles.reduce((largest, next) => !largest || areaOfTriangle(next) > areaOfTriangle(largest) ? next : largest, null);
  if (!triangle) throw new Error('A parcel has no usable interior.');
  return ['x', 'y'].map(axis => Number((triangle.reduce((total, vertex) => total + vertex[axis], 0) / (3 * scale)).toFixed(3)));
}

const vertices = [], groups = new Map();
let name, material;
for (const line of obj.split(/\r?\n/)) {
  const [type, ...args] = line.trim().split(/\s+/);
  if (type === 'v') vertices.push(args.slice(0, 3).map(Number));
  if (type === 'g' || type === 'o') name = args.find(arg => /^Parcel_\d+$/.test(arg));
  if (type === 'usemtl') material = args[0];
  if (type !== 'f' || !name) continue;
  if (!Object.hasOwn(materials, material)) throw new Error(`Unknown parcel material ${material} on ${name}.`);
  if (!groups.has(name)) groups.set(name, { use: materials[material], faces: [] });
  const group = groups.get(name);
  if (group.use !== materials[material]) throw new Error(`${name} has conflicting program materials.`);
  const ring = args.map(spec => {
    const index = Number(spec.split('/')[0]);
    const coordinates = vertices[index < 0 ? vertices.length + index : index - 1];
    if (!coordinates?.every(Number.isFinite)) throw new Error(`${name} contains an invalid face.`);
    return point([coordinates[0], coordinates[2]]);
  });
  if (!Clipper.Clipper.Orientation(ring)) ring.reverse();
  if (areaOf([ring]) > .001) group.faces.push(ring);
}
if (!groups.size) throw new Error('No named parcels were found.');

const imported = [];
for (const [name, { use, faces }] of groups) {
  const parts = clip(faces).sort((a, b) => areaOf(ringsOf(b)) - areaOf(ringsOf(a)));
  if (!parts.length) throw new Error(`${name} is empty in plan.`);
  for (const [i, part] of parts.entries()) {
    const rings = ringsOf(part);
    imported.push({ name, use, suffix: parts.length > 1 ? ` · ${i + 1}` : '', rings, bounds: bounds(part.outer), area: areaOf(rings), matches: [] });
  }
}

const legacy = previous.cells.map(cell => ({ cell, rings: cell.rings.map(ring => ring.map(point)), matches: [] }));
const pairs = [];
for (const previous of legacy) {
  const [a, b, c, d] = bounds(previous.rings[0]);
  for (const parcel of imported) {
    const [x0, z0, x1, z1] = parcel.bounds;
    if (x0 >= c || x1 <= a || z0 >= d || z1 <= b) continue;
    const overlap = areaOf(clip(parcel.rings, previous.rings, Clipper.ClipType.ctIntersection).flatMap(ringsOf));
    if (overlap < .12) continue;
    const match = { previous, parcel, overlap, score: overlap / (parcel.area + previous.cell.area - overlap) };
    if (overlap >= previous.cell.area * .15 && overlap >= parcel.area * .015) {
      previous.matches.push(match);
      parcel.matches.push(match);
    }
    if (match.score >= .27) pairs.push(match);
  }
}

const assigned = new Set();
for (const { previous, parcel } of pairs.sort((a, b) => b.score - a.score || b.overlap - a.overlap)) {
  if (parcel.id || assigned.has(previous.cell.id)) continue;
  parcel.id = previous.cell.id;
  parcel.source = previous.cell.source;
  assigned.add(previous.cell.id);
}

const cells = imported.sort((a, b) => a.name.localeCompare(b.name) || a.suffix.localeCompare(b.suffix, undefined, { numeric: true })).map(parcel => {
  const id = parcel.id ?? `separated:${parcel.name}${parcel.suffix}`;
  const center = centerOf(parcel.rings);
  const nearest = parcel.matches.slice().sort((a, b) => b.overlap - a.overlap)[0];
  parcel.id = id;
  return { id, source: parcel.source ?? id, label: parcel.name.replace('_', ' ') + parcel.suffix, use: parcel.use,
    rings: parcel.rings.map(ring => ring.map(unpack)), center, area: Number(parcel.area.toFixed(2)),
    y: Number(sample(center[0], center[1], nearest?.previous.cell.y ?? 0).toFixed(3)) };
});

const previousCells = Object.fromEntries(legacy.map(({ cell, matches }) => {
  const ranked = matches.sort((a, b) => b.overlap - a.overlap);
  const targets = ranked.reduce((coverage, match) => coverage + match.overlap, 0) >= cell.area * .45
    ? ranked.map(({ parcel, overlap }) => [parcel.id, Number(overlap.toFixed(2))]) : [];
  return [cell.id, { center: cell.center, targets }];
}));
const parcelRevision = 'obj-' + createHash('sha256').update(obj).digest('hex').slice(0, 16);
await writeFile(output, JSON.stringify({ ...previous, cells, parcelSource: basename(source), parcelRevision, previousCells }) + '\n');
console.log(cells.length, 'parcels,', assigned.size, 'retained identifiers,', Object.values(previousCells).filter(cell => !cell.targets.length).length, 'previous parcels absent');
