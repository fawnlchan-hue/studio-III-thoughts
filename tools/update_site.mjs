import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { ShapeUtils, Vector2 } from '../vendor/three.module.js';

const [terrainFile, riverFile, contextFile, snapshot, riverOffset = '0'] = process.argv.slice(2);
const riverZ = Number(riverOffset);
if (!terrainFile || !riverFile || !contextFile || !snapshot || !Number.isFinite(riverZ)) {
  throw new Error('Usage: node tools/update_site.mjs terrain.obj river.obj context.obj west-village.json [river-z-offset]');
}

function triangulate(face, vertices) {
  if (face.length === 3) return face;
  const polygon = face.map(index => vertices[index]);
  const normal = [0, 0, 0];
  for (const [i, a] of polygon.entries()) {
    const b = polygon[(i + 1) % polygon.length];
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      normal[axis] += (a[u] - b[u]) * (a[v] + b[v]);
    }
  }
  const axis = normal.reduce((largest, value, i) => Math.abs(value) > Math.abs(normal[largest]) ? i : largest, 0);
  if (Math.abs(normal[axis]) < 1e-10) return [];
  const plane = polygon.map(point => new Vector2(point[(axis + 1) % 3], point[(axis + 2) % 3]));
  return ShapeUtils.triangulateShape(plane, []).flatMap(([a, b, c]) =>
    normal[axis] < 0 ? [face[a], face[c], face[b]] : [face[a], face[b], face[c]]);
}

async function importSurface(file, z) {
  const vertices = [], triangles = [];
  for (const line of (await readFile(file, 'utf8')).split(/\r?\n/)) {
    const [type, ...args] = line.split('#', 1)[0].trim().split(/\s+/);
    if (type === 'v') {
      const point = args.slice(0, 3).map(Number);
      if (point.length !== 3 || !point.every(Number.isFinite)) throw new Error(`Invalid vertex in ${file}`);
      vertices.push(point);
    }
    if (type !== 'f') continue;
    const face = args.map(arg => {
      const index = Number(arg.split('/')[0]);
      const resolved = index < 0 ? vertices.length + index : index - 1;
      if (!Number.isInteger(index) || !vertices[resolved]) throw new Error(`Invalid face index in ${file}`);
      return resolved;
    });
    const ring = face.filter((index, i) => index !== face[(i + face.length - 1) % face.length]);
    if (ring.length >= 3) triangles.push(...triangulate(ring, vertices));
  }
  if (!triangles.length) throw new Error(`No usable faces in ${file}`);

  const positions = [];
  const remap = new Map();
  const keys = new Map();
  function compact(index) {
    if (!remap.has(index)) {
      remap.set(index, positions.length / 3);
      const [x, y, sourceZ] = vertices[index];
      const point = [x, y, sourceZ + z].map(value => Number(value.toFixed(4)));
      positions.push(...point);
      keys.set(index, point.join(','));
    }
    return remap.get(index);
  }
  const faces = [], seen = new Set();
  for (let i = 0; i < triangles.length; i += 3) {
    const face = triangles.slice(i, i + 3);
    const indices = face.map(compact);
    const key = face.map(index => keys.get(index)).sort().join(';');
    if (seen.has(key)) continue;
    seen.add(key);
    faces.push(...indices);
  }
  return { positions, triangles: faces };
}

const layers = [
  ['terrain', terrainFile, 0],
  ['river', riverFile, riverZ],
  ['context', contextFile, 0],
];
const model = JSON.parse(await readFile(snapshot, 'utf8'));
const surfaces = await Promise.all(layers.map(([, file, z]) => importSurface(file, z)));
for (const [i, [group, file]] of layers.entries()) {
  const targets = model.objects.filter(object => object.group === group);
  if (targets.length !== 1) {
    throw new Error(`Expected one ${group} layer in the snapshot`);
  }
  const [target] = targets;
  const { positions, triangles } = surfaces[i];
  target.positions = positions;
  target.parts = [{ color: target.parts[0]?.color ?? null, triangles }];
  model[group + 'Source'] = basename(file);
  console.log(group, positions.length / 3, 'vertices,', triangles.length / 3, 'triangles');
}
model.riverZOffset = riverZ;
await writeFile(snapshot, JSON.stringify(model) + '\n');
