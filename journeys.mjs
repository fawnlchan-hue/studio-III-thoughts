export const journeyPeople = {
  family: { label: 'Family outing', description: 'A household with children heads from home to a shared outdoor space. The route favours gentler paths for the stroller.',
    color: '#c66a39', speed: 1.03, slopeCost: 8.5, tiers: { high: 1.17, moderate: .97, low: 1.05 } },
  elder: { label: 'Older resident', description: 'An older resident takes a steady walk with a rest stop in a landscaped space. The route gives slopes a higher cost.',
    color: '#318c78', speed: .76, slopeCost: 15, tiers: { high: 1.18, moderate: 1.02, low: .94 } },
  solo: { label: 'Solo visitor', description: 'A visitor having a difficult day arrives on their own, heads to an indoor destination, then takes a quieter route onward.',
    color: '#9063c7', speed: 1.29, slopeCost: 2.5, tiers: { high: 1.13, moderate: .95, low: .82 } },
};

export function journeySettings(value) {
  const areas = [];
  for (const area of Array.isArray(value?.areas) ? value.areas : []) {
    const ring = journeyAreaRing(area?.ring);
    const name = typeof area?.name === 'string' ? area.name.trim().slice(0, 64) : '';
    if (!ring || !name || typeof area.id !== 'string' || areas.some(item => item.id === area.id)) continue;
    areas.push({ id: area.id, name, ring });
  }
  return {
    person: Object.hasOwn(journeyPeople, value?.person) ? value.person : 'family',
    progress: Number.isFinite(value?.progress) ? Math.max(0, Math.min(100, value.progress)) : 0,
    compare: value?.compare !== false,
    stops: Object.fromEntries(Object.keys(journeyPeople).map(person => [person,
      Array.from({ length: 3 }, (_, i) => typeof value?.stops?.[person]?.[i] === 'string' ? value.stops[person][i].slice(0, 240) : '')])),
    areas, focus: areas.some(area => area.id === value?.focus) ? value.focus : '',
  };
}

export function journeyAreaRing(points) {
  if (!Array.isArray(points)) return null;
  const ring = [];
  for (const [i, point] of points.entries()) {
    if (points.length > 240 && i % Math.ceil(points.length / 240)) continue;
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.z)) continue;
    const prev = ring.at(-1);
    if (!prev || Math.hypot(point.x - prev.x, point.z - prev.z) > .1) ring.push({ x: point.x, z: point.z });
  }
  if (ring.length > 1 && Math.hypot(ring[0].x - ring.at(-1).x, ring[0].z - ring.at(-1).z) <= .1) ring.pop();
  if (ring.length < 3) return null;
  const area = ring.reduce((sum, point, i) => {
    const next = ring[(i + 1) % ring.length];
    return sum + point.x * next.z - point.z * next.x;
  }, 0);
  return Math.abs(area) >= 4 ? ring : null;
}

export function inJourneyArea({ x, z }, ring) {
  let inside = false;
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x, dz = b.z - a.z;
    if (Math.abs((x - a.x) * dz - (z - a.z) * dx) < 1e-7
      && x >= Math.min(a.x, b.x) && x <= Math.max(a.x, b.x) && z >= Math.min(a.z, b.z) && z <= Math.max(a.z, b.z)) return true;
    if ((a.z > z) !== (b.z > z) && x < a.x + (z - a.z) * (b.x - a.x) / (b.z - a.z)) inside = !inside;
  }
  return inside;
}

export function journeyAreaRoutes(route, ring) {
  const tracks = [];
  let distance = 0, track;
  if (!route) return { tracks, distance };
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1], b = route.points[i];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const limits = [0, 1];
    for (const [j, p] of ring.entries()) {
      const q = ring[(j + 1) % ring.length];
      const ex = q.x - p.x, ez = q.z - p.z, sx = p.x - a.x, sz = p.z - a.z;
      const determinant = dx * ez - dz * ex;
      if (Math.abs(determinant) < 1e-9) continue;
      const t = (sx * ez - sz * ex) / determinant, u = (sx * dz - sz * dx) / determinant;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) limits.push(t);
    }
    limits.sort((left, right) => left - right);
    const at = t => ({ x: a.x + dx * t, y: a.y + dy * t, z: a.z + dz * t });
    for (let j = 1; j < limits.length; j++) {
      const begin = limits[j - 1], end = limits[j];
      if (end - begin < 1e-8) continue;
      if (!inJourneyArea(at((begin + end) / 2), ring)) { track = null; continue; }
      if (!track) tracks.push(track = [at(begin)]);
      track.push(at(end));
      distance += (end - begin) * Math.hypot(dx, dy, dz);
    }
  }
  return { tracks, distance };
}

export function mapJourneys(layers, tracks = []) {
  const nodes = [], buckets = new Map();
  const step = 4;
  const bucket = (x, z) => `${x},${z}`;
  function node(x, y, z, tier) {
    const i = nodes.length;
    nodes.push({ x, y, z, tier, edges: new Map() });
    const key = bucket(Math.floor(x / step), Math.floor(z / step));
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(i);
    return i;
  }

  function link(a, b) {
    if (a === b || nodes[a].edges.has(b)) return;
    const from = nodes[a], to = nodes[b];
    const run = Math.hypot(from.x - to.x, from.z - to.z);
    const rise = Math.abs(from.y - to.y);
    if (run < .03 && from.tier === to.tier) return;
    const edge = { length: Math.max(.02, Math.hypot(run, rise)), slope: rise / Math.max(run, .08), transfer: from.tier !== to.tier };
    from.edges.set(b, edge);
    to.edges.set(a, edge);
  }

  for (const { positions, triangles, tier } of layers) {
    const welded = new Map(), ids = [];
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = positions.slice(i, i + 3);
      const key = `${Math.round(x * 20)},${Math.round(y * 20)},${Math.round(z * 20)}`;
      if (!welded.has(key)) welded.set(key, node(x, y, z, tier));
      ids.push(welded.get(key));
    }
    for (let i = 0; i < triangles.length; i += 3) {
      const a = ids[triangles[i]], b = ids[triangles[i + 1]], c = ids[triangles[i + 2]];
      link(a, b);
      link(b, c);
      link(c, a);
    }
  }
  if (!layers.length) for (const track of tracks) {
    const ids = track.map(([x, y, z]) => node(x, y, z, 'low'));
    for (let i = 1; i < ids.length; i++) link(ids[i - 1], ids[i]);
  }
  for (const [i, start] of nodes.entries()) {
    const sx = Math.floor(start.x / step), sz = Math.floor(start.z / step);
    const transfers = new Map();
    for (let x = sx - 1; x <= sx + 1; x++) for (let z = sz - 1; z <= sz + 1; z++) {
      for (const end of buckets.get(bucket(x, z)) ?? []) {
        const target = nodes[end];
        if (target.tier === start.tier) continue;
        const run = Math.hypot(start.x - target.x, start.z - target.z), rise = Math.abs(start.y - target.y);
        if (run > 3.5 || rise > .55 || rise > .12 + .25 * run) continue;
        const cost = run + rise * 3;
        if (!transfers.has(target.tier) || cost < transfers.get(target.tier).cost) transfers.set(target.tier, { end, cost });
      }
    }
    for (const { end } of transfers.values()) link(i, end);
  }
  const visited = new Uint8Array(nodes.length);
  let largest = [];
  for (const [i] of nodes.entries()) {
    if (visited[i]) continue;
    const group = [i];
    visited[i] = 1;
    for (const id of group) for (const next of nodes[id].edges.keys()) {
      if (visited[next]) continue;
      visited[next] = 1;
      group.push(next);
    }
    if (group.length > largest.length) largest = group;
  }
  for (const index of largest) nodes[index].main = true;
  return nodes;
}

class Frontier {
  items = [];

  push(value) {
    let i = this.items.length;
    this.items.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].cost <= value.cost) break;
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.items[i] = value;
  }

  take() {
    const first = this.items[0], last = this.items.pop();
    if (!this.items.length) return first;
    let i = 0;
    while (i * 2 + 1 < this.items.length) {
      const left = i * 2 + 1, right = left + 1;
      const child = right < this.items.length && this.items[right].cost < this.items[left].cost ? right : left;
      if (this.items[child].cost >= last.cost) break;
      this.items[i] = this.items[child];
      i = child;
    }
    this.items[i] = last;
    return first;
  }
}

export function studyJourney(nodes, stops, person) {
  const profile = journeyPeople[person];
  if (stops.length < 2 || !nodes.length) return null;
  const nearest = point => {
    let closest = -1, best = Infinity;
    for (const [i, node] of nodes.entries()) {
      if (!node.main || !node.edges.size) continue;
      const rise = Number.isFinite(point.y) ? (node.y - point.y) ** 2 * 8 : 0;
      const distance = (node.x - point.x) ** 2 + (node.z - point.z) ** 2 + rise;
      if (distance < best) { best = distance; closest = i; }
    }
    return closest;
  };
  const points = [], legs = [];
  let distance = 0, climb = 0, steep = 0, transfers = 0;
  for (let i = 1; i < stops.length; i++) {
    const start = stops[i - 1], end = stops[i];
    const segment = findPath(nearest(start.approach?.[0] ?? start), nearest(end.approach?.[0] ?? end));
    if (!segment) return null;
    const nodesOnLeg = segment.map(index => nodes[index]);
    transfers += segment.slice(1).filter((index, i) => nodesOnLeg[i].edges.get(index).transfer).length;
    const route = [...(start.approach ?? []).slice().reverse(), ...nodesOnLeg, ...(end.approach ?? [])];
    let length = 0;
    for (let j = 1; j < route.length; j++) {
      const a = route[j - 1], b = route[j];
      const run = Math.hypot(a.x - b.x, a.z - b.z);
      const rise = Math.abs(b.y - a.y);
      const travel = Math.hypot(run, rise);
      length += travel;
      climb += Math.max(0, b.y - a.y);
      if (rise > .09 * Math.max(.08, run)) steep += travel;
    }
    legs.push({ from: stops[i - 1].label, to: stops[i].label, length });
    distance += length;
    for (const point of route) {
      const previous = points.at(-1);
      if (!previous || Math.hypot(previous.x - point.x, previous.y - point.y, previous.z - point.z) > .001) points.push(point);
    }
  }
  if (points.length < 2) return null;
  return { points, distance, climb, steep, transfers, minutes: distance / profile.speed / 60, legs };

  function findPath(from, to) {
    if (from < 0 || to < 0) return null;
    const score = new Float64Array(nodes.length).fill(Infinity), previous = new Int32Array(nodes.length).fill(-1);
    const queue = new Frontier();
    score[from] = 0;
    queue.push({ i: from, cost: 0 });
    while (queue.items.length) {
      const { i, cost } = queue.take();
      if (cost > score[i]) continue;
      if (i === to) {
        const path = [];
        for (let point = to; point !== -1; point = previous[point]) path.push(point);
        return path.reverse();
      }
      for (const [end, edge] of nodes[i].edges) {
        const weight = (profile.tiers[nodes[end].tier] ?? 1) + profile.slopeCost * edge.slope ** 1.4;
        const candidate = cost + edge.length * weight + (edge.transfer ? 1.8 : 0);
        if (candidate >= score[end]) continue;
        score[end] = candidate;
        previous[end] = i;
        queue.push({ i: end, cost: candidate });
      }
    }
    return null;
  }
}

export function journeyPosition(route, fraction) {
  let remain = route.distance * Math.max(0, Math.min(1, fraction));
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1], b = route.points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (remain > length && i < route.points.length - 1) { remain -= length; continue; }
    const t = Math.min(1, remain / length);
    return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z), angle: Math.atan2(b.z - a.z, b.x - a.x) };
  }
  return route.points[0];
}
