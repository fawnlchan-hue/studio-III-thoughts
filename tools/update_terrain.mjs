import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';

const [source, snapshot] = process.argv.slice(2);
if (!source || !snapshot) throw new Error('Usage: node tools/update_terrain.mjs Terrain_Model.obj data/west-village.json');

const model = JSON.parse(await readFile(snapshot, 'utf8'));
const groups = { Site_Terrain: 'terrain', River1: 'river' };
const vertices = [];
const faces = { terrain: [], river: [] };
let group;

for (const line of (await readFile(source, 'utf8')).split(/\r?\n/)) {
  const [type, ...args] = line.trim().split(/\s+/);
  if (type === 'v') vertices.push(args.slice(0, 3).map(Number));
  if (type === 'g' || type === 'o') group = groups[args.find(name => Object.hasOwn(groups, name))];
  if (type === 'f' && group) faces[group].push(args.map(spec => {
    const index = Number(spec.split('/')[0]);
    return index < 0 ? vertices.length + index : index - 1;
  }));
}

for (const [group, polygons] of Object.entries(faces)) {
  const target = model.objects.find(object => object.group === group);
  const order = [...new Set(polygons.flat())].sort((a, b) => a - b);
  if (!target || order.length * 3 !== target.positions.length || !polygons.length || target.parts.length !== 1) {
    throw new Error(`The ${group} OBJ vertex layout differs from the evaluated site.`);
  }

  const lookup = new Map(order.map((id, local) => [id, local]));
  const indices = target.parts[0].triangles;
  let cursor = 0;
  for (const polygon of polygons) {
    const expected = new Set(polygon.map(id => lookup.get(id)));
    const end = cursor + (polygon.length - 2) * 3;
    const actual = new Set(indices.slice(cursor, end));
    if (actual.size !== expected.size || [...actual].some(id => !expected.has(id))) {
      throw new Error(`The ${group} OBJ faces differ from the evaluated triangulation.`);
    }
    cursor = end;
  }
  if (cursor !== indices.length) throw new Error(`The ${group} OBJ has a different face count.`);

  const positions = order.flatMap(index => vertices[index] ?? []);
  if (positions.length !== target.positions.length || !positions.every(Number.isFinite)) {
    throw new Error(`The ${group} OBJ contains invalid vertex coordinates.`);
  }
  target.positions = positions;
  console.log(group, order.length, 'vertices,', indices.length / 3, 'triangles');
}

model.terrainSource = basename(source);
await writeFile(snapshot, JSON.stringify(model) + '\n');
