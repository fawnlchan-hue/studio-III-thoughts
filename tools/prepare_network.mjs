import { readFile, writeFile } from 'node:fs/promises';
import { ShapeUtils, Vector2 } from '../vendor/three.module.js';

const materials = { lambert3SG: 'high', lambert4SG: 'moderate', lambert5SG: 'low' };
const names = { high: 'high', darkblue: 'high', moderate: 'moderate', lightblue: 'moderate', low: 'low', white: 'low' };
const tierName = value => names[value?.toLowerCase().replace(/[^a-z]/g, '')];
const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Usage: node tools/prepare_network.mjs source.obj data/networks-layered.json');
const vertices = [];
const faces = Object.fromEntries(Object.values(materials).map(tier => [tier, []]));
let objectTier, groupTier, materialTier;

for (const line of (await readFile(input, 'utf8')).split(/\r?\n/)) {
  const [type, ...args] = line.trim().split(/\s+/);
  if (type === 'v') vertices.push(args.slice(0, 3).map(Number));
  if (type === 'o') {
    objectTier = tierName(args.join(' '));
    groupTier = undefined;
  }
  if (type === 'g') groupTier = tierName(args.join(' '));
  if (type === 'usemtl') materialTier = materials[args[0]] ?? tierName(args.join(' '));
  const tier = groupTier ?? objectTier ?? materialTier;
  if (type === 'f' && tier) faces[tier].push(args.map(arg => {
    const index = Number(arg.split('/')[0]);
    return vertices[index < 0 ? vertices.length + index : index - 1];
  }));
}

function surface(polygons, tier) {
  const positions = [], triangles = [], indexes = new Map(), seen = new Set(), edges = new Map();
  function vertex(point) {
    const key = point.map(value => Math.round(value * 1000)).join('/');
    if (!indexes.has(key)) {
      indexes.set(key, positions.length / 3);
      positions.push(...point.map(value => Number(value.toFixed(3))));
    }
    return indexes.get(key);
  }

  for (const polygon of polygons) {
    const points = polygon.map(([x, , z]) => new Vector2(x, z));
    for (let [a, b, c] of ShapeUtils.triangulateShape(points, [])) {
      const [p, q, r] = [polygon[a], polygon[b], polygon[c]];
      const up = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
      if (Math.abs(up) < .0001) continue;
      if (up < 0) [b, c] = [c, b];
      const triangle = [a, b, c].map(i => vertex(polygon[i]));
      if (new Set(triangle).size !== 3) continue;
      const key = triangle.slice().sort((a, b) => a - b).join('/');
      if (seen.has(key)) continue;
      seen.add(key);
      triangles.push(...triangle);
      for (const [a, b] of [[triangle[0], triangle[1]], [triangle[1], triangle[2]], [triangle[2], triangle[0]]]) {
        const key = [Math.min(a, b), Math.max(a, b)].join('/');
        if (!edges.has(key)) edges.set(key, { edge: [a, b], count: 0 });
        edges.get(key).count++;
      }
    }
  }

  const boundary = [...edges.values()].filter(item => item.count === 1).flatMap(item => item.edge);
  if (!triangles.length) throw new Error(`Missing ${tier} paths in the OBJ.`);
  console.log(tier, positions.length / 3, 'vertices,', triangles.length / 3, 'top triangles,', boundary.length / 2, 'edge segments');
  return { tier, positions, triangles, boundary };
}

const layers = Object.entries(faces).map(([tier, polygons]) => surface(polygons, tier));
await writeFile(output, JSON.stringify(layers) + '\n');
