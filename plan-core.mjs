export const tiers = {
  high: { label: 'High', color: '#ab465b', width: 4, corridor: 8 },
  moderate: { label: 'Moderate', color: '#63559e', width: 2.8, corridor: 5 },
  low: { label: 'Low', color: '#3c7f75', width: 1.8, corridor: 2.5, dash: '5 3' },
};
export const profiles = {
  visitor: { high: 0.9, moderate: 1.15, low: 1.65 },
  resident: { high: 1.2, moderate: 1, low: 0.85 },
  event: { high: 0.8, moderate: 1.35, low: 2 },
};
export const groundDefaults = { condition: 'terrain', elevation: 0, shiftX: 0, shiftZ: 0, visible: true, walkable: true };
export const tierGround = tier => ({ ...groundDefaults, width: tiers[tier].corridor });
export const groundConditions = { terrain: 'Follow terrain', raised: 'Raised above terrain', recessed: 'Recessed below terrain', datum: 'Level datum' };
export const connectorKinds = { direct: 'At-grade junction', ramp: 'Ramp', stairs: 'Stairs', bridge: 'Bridge' };

export function groundLevel(ground, x, z, terrain) {
  if (ground.condition === 'datum') return ground.elevation;
  const offset = ground.condition === 'raised' ? Math.abs(ground.elevation)
    : ground.condition === 'recessed' ? -Math.abs(ground.elevation) : ground.elevation;
  return terrain(x, z, 0) + offset;
}

export function buildLayeredNetwork(network, terrain) {
  const grounds = Object.fromEntries(Object.keys(tiers).map(tier => [tier, { ...tierGround(tier), ...network.grounds?.[tier] }]));
  const anchors = new Map(network.nodes.map(node => [node.id, node]));
  const ports = new Map();
  const byNode = new Map();
  function portFor(id, tier) {
    const key = id + ':' + tier;
    if (ports.has(key)) return ports.get(key);
    const node = anchors.get(id);
    if (!node) return null;
    const ground = grounds[tier];
    const x = node.x + ground.shiftX, z = node.z + ground.shiftZ;
    const port = { ...node, id: key, node: id, tier, x, z, y: groundLevel(ground, x, z, terrain) };
    ports.set(key, port);
    if (!byNode.has(id)) byNode.set(id, []);
    byNode.get(id).push(port);
    return port;
  }
  const edges = [];
  const guides = [];
  for (const [index, edge] of network.edges.entries()) {
    const a = portFor(edge.a, edge.tier), b = portFor(edge.b, edge.tier);
    if (!a || !b) continue;
    const distance = meters(a, b);
    const steps = Math.max(1, Math.ceil(distance / 8));
    let length = 0, previous = a;
    for (let i = 1; i <= steps; i++) {
      const fraction = i / steps;
      const x = a.x + (b.x - a.x) * fraction, z = a.z + (b.z - a.z) * fraction;
      const y = groundLevel(grounds[edge.tier], x, z, terrain);
      length += Math.hypot(meters(previous, { x, z }), y - previous.y);
      previous = { x, z, y };
    }
    if (grounds[edge.tier].walkable) edges.push({ a: a.id, b: b.id, tier: edge.tier, length });
    guides.push({ a, b, tier: edge.tier, index });
  }
  for (const node of network.nodes) if (!byNode.has(node.id) && node.tier && Object.hasOwn(tiers, node.tier)) portFor(node.id, node.tier);

  const connections = [];
  function addConnection(a, b, kind, automatic = false) {
    const run = meters(a, b);
    const rise = Math.abs(a.y - b.y);
    const valid = kind !== 'direct' || (run <= 2 && rise <= .6);
    const record = { a, b, kind, run, rise, valid, automatic };
    connections.push(record);
    if (valid && grounds[a.tier].walkable && grounds[b.tier].walkable) edges.push({ a: a.id, b: b.id, kind, length: Math.hypot(run, rise) });
  }
  for (const [id, branches] of byNode) {
    if (network.separate?.[id]) continue;
    for (let i = 0; i < branches.length; i++) {
      for (let j = i + 1; j < branches.length; j++) {
        const a = branches[i], b = branches[j];
        if (meters(a, b) < .05 && Math.abs(a.y - b.y) <= .6) addConnection(a, b, 'direct', true);
      }
    }
  }
  for (const link of network.links ?? []) {
    const a = ports.get(link.a), b = ports.get(link.b);
    if (a && b && a.tier !== b.tier && Object.hasOwn(connectorKinds, link.kind)) addConnection(a, b, link.kind);
  }
  return { nodes: [...ports.values()], edges, ports, byNode, grounds, guides, connections };
}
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

export const fillDefaults = {
  use: 'residential', density: 4, height: 12, heightVariation: 25, diversity: 55, shape: 'organic', seed: 1,
  envelope: 'petal', split: 'staggered', depthProfile: 'crest', bend: 26, taper: 0, turn: 0,
  occupancy: 90, aspect: 56, seam: 3, roofFlow: 45,
};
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

function randomSequence(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

function organicMassing(cell, config, sample) {
  const rand = randomSequence(config.seed >>> 0);
  const [left, top, right, bottom] = cell.box;
  const mean = { x: (left + right) / 2, z: (top + bottom) / 2 };
  let sumXX = 0, sumZZ = 0, sumXZ = 0;
  for (const { p } of cell.triangles) {
    for (const index of [0, 3, 6]) {
      const x = p[index] - mean.x, z = p[index + 2] - mean.z;
      sumXX += x * x;
      sumZZ += z * z;
      sumXZ += x * z;
    }
  }
  const rotation = config.turn * Math.PI / 180 + .5 * Math.atan2(2 * sumXZ, sumXX - sumZZ);
  const c = Math.cos(rotation), s = Math.sin(rotation);
  function profile(u) {
    const shoulder = Math.max(0, Math.sin(Math.PI * u));
    if (config.envelope === 'ribbon') return shoulder ** .24;
    if (config.envelope === 'lobed') return shoulder ** .53 * (.88 + .12 * Math.cos((u - .2) * Math.PI * 4));
    return shoulder ** .72;
  }
  function mapPoint(center, length, u, v) {
    const x = (u - .5) * length;
    const bend = config.bend / 100 * Math.sin(Math.PI * 2 * (u - .5)) * .32;
    const radius = config.aspect / 200 * profile(u) * (1 + config.taper / 100 * (u - .5));
    const z = length * (bend + radius * v);
    return { x: center.x + c * x - s * z, z: center.z + s * x + c * z };
  }

  const seeds = [mean, cell.center, ...[...cell.triangles].sort((a, b) => Math.abs(b.det) - Math.abs(a.det)).slice(1, 5).map(({ p }) => ({
    x: (p[0] + p[3] + p[6]) / 3, z: (p[2] + p[5] + p[8]) / 3,
  }))].filter(point => cell.inCell(point.x, point.z));
  let best = { center: cell.center, length: 0 };
  const limit = Math.hypot(right - left, bottom - top);
  for (const center of seeds) {
    let min = 0, max = limit;
    for (let i = 0; i < 13; i++) {
      const length = (min + max) / 2;
      let inside = true;
      for (let j = 0; j <= 24 && inside; j++) {
        const u = j / 24;
        inside = [-1, 0, 1].every(v => {
          const point = mapPoint(center, length, u, v);
          return cell.inCell(point.x, point.z);
        });
      }
      if (inside) min = length;
      else max = length;
    }
    if (min > best.length) best = { center, length: min };
  }
  const length = best.length * config.occupancy / 100;
  if (length < 2.5) return { masses: [], envelope: [] };
  const samplePoint = (u, v) => mapPoint(best.center, length, u, v);
  function polygonBetween(start, end, lower, upper) {
    const count = Math.max(6, Math.ceil((end - start) * 48));
    const points = [];
    for (let i = 0; i <= count; i++) {
      const u = start + (end - start) * i / count;
      points.push({ ...samplePoint(u, lower(u)), u });
    }
    for (let i = count; i >= 0; i--) {
      const u = start + (end - start) * i / count;
      points.push({ ...samplePoint(u, upper(u)), u });
    }
    return points;
  }

  const envelope = polygonBetween(0, 1, () => -1, () => 1);
  const masses = [];
  const variation = config.diversity / 100;
  const centerSeam = u => Math.sin(u * Math.PI * 2 + .4) * variation * .32;
  const gap = config.seam / 100;
  const rows = config.split === 'bands' ? 1 : 2;
  const n = Math.max(1, Math.min(config.density, Math.floor(length / 3)));
  const cuts = Array.from({ length: n + 1 }, (_, i) => {
    if (i === 0 || i === n) return i / n;
    return (i + (rand() - .5) * variation * .65) / n;
  });
  for (let row = 0; row < rows; row++) {
    const rowCuts = row === 1 && config.split === 'staggered'
      ? cuts.map((u, index) => index > 0 && index < n ? Math.min(u + .36 / n, cuts[index + 1] - .12 / n) : u)
      : cuts;
    for (let i = 0; i < n; i++) {
      const start = rowCuts[i] + (i ? gap / (2 * n) : 0);
      const end = rowCuts[i + 1] - (i < n - 1 ? gap / (2 * n) : 0);
      const lo = rows === 1 || row === 0 ? () => -1 : u => centerSeam(u) + gap;
      const hi = rows === 1 || row === 1 ? () => 1 : u => centerSeam(u) - gap;
      const polygon = polygonBetween(start, end, lo, hi);
      const u = (start + end) / 2;
      const { x, z } = samplePoint(u, (lo(u) + hi(u)) / 2);
      const profileAt = t => config.depthProfile === 'crest' ? .64 + .6 * Math.sin(Math.PI * t)
        : config.depthProfile === 'terrace' ? .62 + .74 * t : 1;
      const profile = profileAt(u);
      const height = Math.max(2, config.height * profile * (1 + (rand() * 2 - 1) * config.heightVariation / 100));
      for (const point of polygon) {
        point.roof = Math.max(2, height + config.height * (profileAt(point.u) - profile) * config.roofFlow / 100);
      }
      masses.push({ x, z, y: groundBase(sample, cell, x, z, polygon), height: Math.max(...polygon.map(point => point.roof)), polygon, shape: 'organic', color: parcelUses[config.use][1] });
    }
  }
  return { masses, envelope };
}

export function generateMassing(cell, config, sample) {
  if (!config) return { masses: [], envelope: [] };
  if (config.shape === 'organic') return organicMassing(cell, config, sample);
  const rand = randomSequence(config.seed >>> 0);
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
  if (output.length) return { masses: output, envelope: [] };
  const { x, z } = cell.center;
  let w = Math.min(dx, dz) * 0.56;
  while (w >= 2.5) {
    const polygon = footprint(x, z, w, w);
    if (fits(cell, polygon)) return { masses: [{
      x, z, y: groundBase(sample, cell, x, z, polygon), w, d: w,
      height: config.height, shape: config.shape === 'mixed' ? 'block' : config.shape, polygon, color: parcelUses[config.use][1],
    }], envelope: [] };
    w *= 0.7;
  }
  return { masses: [], envelope: [] };
}

export function route(network, from, to, profile) {
  const nodes = new Map(network.nodes.map(node => [node.id, node]));
  if (!nodes.has(from) || !nodes.has(to)) return null;
  const adjacent = new Map(network.nodes.map(node => [node.id, []]));
  for (const edge of network.edges) {
    const length = edge.length ?? meters(nodes.get(edge.a), nodes.get(edge.b));
    const factor = edge.kind === 'stairs' ? (profile === 'event' ? 1.45 : 1.2) : profiles[profile][edge.tier] ?? 1;
    const cost = length * factor;
    adjacent.get(edge.a).push({ id: edge.b, cost, length, tier: edge.tier, kind: edge.kind });
    adjacent.get(edge.b).push({ id: edge.a, cost, length, tier: edge.tier, kind: edge.kind });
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
  const transfers = [];
  const points = [nodes.get(to)];
  let length = 0;
  for (let id = to; id !== from;) {
    const edge = previous.get(id);
    length += edge.length;
    if (edge.tier) paths[edge.tier] += edge.length;
    if (edge.kind) transfers.unshift(edge.kind);
    id = edge.from;
    points.unshift(nodes.get(id));
  }
  return { points, paths, length, transfers, cost: best.get(to) };
}
