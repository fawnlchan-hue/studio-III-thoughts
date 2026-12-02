export const tiers = {
  high: { label: 'High', color: '#ab465b', width: 4 },
  moderate: { label: 'Moderate', color: '#63559e', width: 2.8 },
  low: { label: 'Low', color: '#3c7f75', width: 1.8, dash: '5 3' },
};
export const profiles = {
  visitor: { high: 0.9, moderate: 1.15, low: 1.65 },
  resident: { high: 1.2, moderate: 1, low: 0.85 },
  event: { high: 0.8, moderate: 1.35, low: 2 },
};
export const uses = {
  residential: ['Residential', '#8f315c'],
  commercial: ['Commercial', '#6b4986'],
  amenities: ['Public amenities', '#702943'],
  public: ['Green / public space', '#795861'],
};
export const parcelUses = { ...uses, unassigned: ['Unclassified', '#aaa19d'] };
const mayaParcelMaterials = new Map([
  ['0.1693,0.1621,0.0944', 'public'],
  ['0.1794,0.0452,0.0876', 'amenities'],
  ['0.2063,0.1714,0.3219', 'commercial'],
  ['0.214,0.0917,0.1527', 'residential'],
]);
export const landmarks = {
  arena: ['Arena', '#b87451', 80, 111, 24],
  casino: ['Casino', '#ab5b82', 50, 45, 14],
  tower: ['Residential tower', '#645490', 25, 25, 65],
};

export const fillDefaults = { use: 'residential', density: 3, height: 12, heightVariation: 45, diversity: 55, shape: 'mixed', seed: 1 };
export const landmarkDefaults = { kind: 'arena', rotation: 0, scale: 100, x: 0, z: 0, entrance: 0, forecourt: 7, frontage: 14, connection: '' };
export const meters = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function trianglesOf(object) {
  const triangles = [];
  for (const part of object.parts) {
    for (let i = 0; i < part.triangles.length; i += 3) {
      const p = part.triangles.slice(i, i + 3).flatMap(index => object.positions.slice(index * 3, index * 3 + 3));
      const [ax, , az, bx, , bz, cx, , cz] = p;
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) > 1e-6) triangles.push({ p, det });
    }
  }
  return triangles;
}

function heightIn({ p, det }, x, z) {
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = p;
  const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
  const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
  return u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001 ? u * ay + v * by + (1 - u - v) * cy : undefined;
}

export function terrainSampler(model) {
  const buckets = new Map();
  const side = 32;
  for (const object of model.objects.filter(item => item.group === 'terrain')) {
    for (const triangle of trianglesOf(object)) {
      const [ax, , az, bx, , bz, cx, , cz] = triangle.p;
      for (let i = Math.floor(Math.min(ax, bx, cx) / side); i <= Math.floor(Math.max(ax, bx, cx) / side); i++) {
        for (let j = Math.floor(Math.min(az, bz, cz) / side); j <= Math.floor(Math.max(az, bz, cz) / side); j++) {
          const key = i + ',' + j;
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(triangle);
        }
      }
    }
  }
  return (x, z, fallback) => {
    const bucket = buckets.get(Math.floor(x / side) + ',' + Math.floor(z / side)) ?? [];
    let top = -Infinity;
    for (const triangle of bucket) {
      const height = heightIn(triangle, x, z);
      if (height !== undefined) top = Math.max(top, height);
    }
    return top === -Infinity ? fallback : top;
  };
}

export function buildCells(model) {
  const cells = new Map();
  for (const object of model.objects.filter(item => item.group === 'parcels')) {
    const triangles = trianglesOf(object);
    if (!triangles.length) continue;
    const x = triangles.flatMap(({ p }) => [p[0], p[3], p[6]]);
    const z = triangles.flatMap(({ p }) => [p[2], p[5], p[8]]);
    const box = [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)];
    const largest = triangles.reduce((best, triangle) => Math.abs(triangle.det) > Math.abs(best.det) ? triangle : best);
    const center = { x: (largest.p[0] + largest.p[3] + largest.p[6]) / 3, z: (largest.p[2] + largest.p[5] + largest.p[8]) / 3 };
    const inCell = (px, pz) => triangles.some(triangle => heightIn(triangle, px, pz) !== undefined);
    const label = object.path.split('|').at(-2).match(/Parcel_\d+(?!.*Parcel_\d+)/)?.[0].replace('_', ' ') ?? object.path.split('|').at(-2);
    const material = object.parts.reduce((best, part) => part.triangles.length > best.triangles.length ? part : best);
    const use = mayaParcelMaterials.get(material.color?.join(',')) ?? 'unassigned';
    cells.set(object.path, { id: object.path, label, box, center, inCell, triangles, y: largest.p[1], use });
  }
  return cells;
}

export function footprint(x, z, w, d, rotation = 0) {
  const c = Math.cos(rotation), s = Math.sin(rotation);
  return [[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0]].map(([u, v]) => ({
    x: x + c * u * w / 2 + s * v * d / 2,
    z: z - s * u * w / 2 + c * v * d / 2,
  }));
}

export function fits(cell, polygon) {
  return polygon.every((point, index) => {
    const end = polygon[(index + 1) % polygon.length];
    return [0, .25, .5, .75].every(t => cell.inCell(point.x * (1 - t) + end.x * t, point.z * (1 - t) + end.z * t));
  });
}

export function groundBase(sample, cell, x, z, polygon) {
  const points = [{ x, z }, ...polygon];
  for (const point of polygon) {
    points.push({ x: (point.x + x) / 2, z: (point.z + z) / 2 });
  }
  return Math.max(...points.map(point => sample(point.x, point.z, cell.y)));
}

export function generateMassing(cell, config, sample) {
  if (!config) return [];
  let seed = config.seed >>> 0;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const [left, top, right, bottom] = cell.box;
  const n = config.density;
  const cols = Math.min(16, Math.max(1, Math.round(n * Math.sqrt((right - left) / (bottom - top)))));
  const rows = Math.min(16, Math.max(1, Math.round(n * Math.sqrt((bottom - top) / (right - left)))));
  const dx = (right - left) / cols, dz = (bottom - top) / rows;
  const output = [];
  const diversity = config.diversity / 100;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const x = left + dx * (i + 0.5 + (rand() - 0.5) * 0.18 * diversity);
      const z = top + dz * (j + 0.5 + (rand() - 0.5) * 0.18 * diversity);
      const types = ['block', 'bar', 'court'];
      const shape = config.shape === 'mixed' ? types[rand() <= diversity ? Math.floor(rand() * types.length) : 0] : config.shape;
      const height = Math.max(2, config.height * (1 + (rand() * 2 - 1) * config.heightVariation / 100));
      let w = dx * (0.71 - diversity * rand() * 0.26);
      let d = dz * (0.71 - diversity * rand() * 0.26);
      if (shape === 'bar') {
        if (rand() > 0.5) w *= 0.5;
        else d *= 0.5;
      }
      const polygon = footprint(x, z, w, d);
      if (Math.min(w, d) >= 2.5 && fits(cell, polygon)) {
        const y = groundBase(sample, cell, x, z, polygon);
        output.push({ x, z, y, w, d, height, shape, polygon, color: parcelUses[config.use][1] });
      }
    }
  }
  if (output.length) return output;
  const { x, z } = cell.center;
  let w = Math.min(dx, dz) * 0.56;
  while (w >= 2.5) {
    const polygon = footprint(x, z, w, w);
    if (fits(cell, polygon)) return [{
      x, z, y: groundBase(sample, cell, x, z, polygon), w, d: w,
      height: config.height, shape: config.shape === 'mixed' ? 'block' : config.shape, polygon, color: parcelUses[config.use][1],
    }];
    w *= 0.7;
  }
  return [];
}

export function route(network, from, to, profile) {
  const nodes = new Map(network.nodes.map(node => [node.id, node]));
  if (!nodes.has(from) || !nodes.has(to)) return null;
  const adjacent = new Map(network.nodes.map(node => [node.id, []]));
  for (const edge of network.edges) {
    const length = meters(nodes.get(edge.a), nodes.get(edge.b));
    const cost = length * profiles[profile][edge.tier];
    adjacent.get(edge.a).push({ id: edge.b, cost, length, tier: edge.tier });
    adjacent.get(edge.b).push({ id: edge.a, cost, length, tier: edge.tier });
  }
  const best = new Map([[from, 0]]);
  const previous = new Map();
  const pending = new Set([from]);
  while (pending.size) {
    const id = [...pending].reduce((a, b) => best.get(a) <= best.get(b) ? a : b);
    if (id === to) break;
    pending.delete(id);
    for (const edge of adjacent.get(id)) {
      const score = best.get(id) + edge.cost;
      if (score >= (best.get(edge.id) ?? Infinity)) continue;
      best.set(edge.id, score);
      previous.set(edge.id, { ...edge, from: id });
      pending.add(edge.id);
    }
  }
  if (!best.has(to)) return null;
  const paths = { high: 0, moderate: 0, low: 0 };
  const points = [nodes.get(to)];
  let length = 0;
  for (let id = to; id !== from;) {
    const edge = previous.get(id);
    length += edge.length;
    paths[edge.tier] += edge.length;
    id = edge.from;
    points.unshift(nodes.get(id));
  }
  return { points, paths, length };
}
