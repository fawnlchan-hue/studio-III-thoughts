export const journeyPeople = {
  family: { label: 'Family outing', convergence: 'Moderate convergence', color: '#c66a39',
    description: 'Two parents stroll with two children, one walking and one in a stroller. A dropped toy briefly interrupts the walk before they spend time at a playground.',
    preference: 'Moderate- and low-convergence paths', speed: .88, slopeCost: 9, tiers: { high: 2.5, moderate: .98, low: .8 },
    moments: [
      { at: .19, seconds: 0, staging: 'stroll', activity: 'A family stroll', description: 'Two parents walk with one child and push the other in a stroller.' },
      { at: .48, seconds: 25, staging: 'retrieve', activity: 'The dropped toy', description: 'The family doubles back to retrieve the stroller child’s toy.' },
      { at: .77, seconds: 60, staging: 'playground', activity: 'At the playground', description: 'The older child plays while both parents stay nearby.' },
    ] },
  elder: { label: 'Older resident', convergence: 'Low convergence', color: '#318c78',
    description: 'An older resident takes a familiar outing at a relaxed pace. He reads the newspaper, feeds ducks by a pond, and walks through a landscaped greenspace.',
    preference: 'Ground-level paths with low or moderate convergence', speed: .69, slopeCost: 20, groundCost: 1.1,
    tiers: { high: 3.25, moderate: 1.05, low: .76 },
    moments: [
      { at: .19, seconds: 35, staging: 'newspaper', activity: 'Reading the newspaper', description: 'He pauses on a bench to read the newspaper.' },
      { at: .52, seconds: 55, staging: 'duck-pond', activity: 'Feeding ducks by the pond', description: 'Sitting by the water, he offers food to the ducks.' },
      { at: .81, seconds: 0, staging: 'garden-walk', activity: 'A walk through the greenspace', description: 'He follows a curving path between trees and planted beds.' },
    ] },
  solo: { label: 'Solo visitor', convergence: 'High convergence', color: '#9063c7',
    description: 'A solo visitor asks for directions in a crowd, explores the shops under a lifted podium, and pauses for a selfie by the river.',
    preference: 'High- and moderate-convergence paths', speed: 1.1, speeds: { high: 1.42, moderate: .95, low: .85 },
    slopeCost: 2.5, tiers: { high: 1.12, moderate: .46, low: 3.4 },
    moments: [
      { at: .20, seconds: 35, staging: 'directions', activity: 'Asking for directions', description: 'In a busy crowd, the visitor opens a map and asks someone which way to go.' },
      { at: .51, seconds: 0, staging: 'podium-shops', activity: 'Exploring the storefronts', description: 'They slow down to browse the shops beneath a lifted podium.' },
      { at: .82, seconds: 45, staging: 'river-selfie', activity: 'A selfie by the river', description: 'They raise their phone to frame the river behind them.' },
    ] },
};

export const journeyPathLabels = { high: 'High convergence', moderate: 'Moderate convergence', low: 'Low convergence', access: 'Parcel approach' };
export const journeySketchLimit = 120;
export const residentJourneyArea = 'resident-parcels';
const residentCommunity = { at: .94, seconds: 8, staging: 'community-visit', activity: 'Arriving at the community centre',
  description: 'He follows the public approach to the community centre for older residents.' };

export function journeyEvents(person, areaId) {
  const events = journeyPeople[person].moments;
  if (person !== 'elder' || areaId !== residentJourneyArea) return events;
  return [...events.slice(0, 2), { ...events[2], at: .78, activity: 'Walking through the community grounds',
    description: 'He walks through the grounds of the community centre for older residents.' }, residentCommunity];
}

export function journeySettings(value) {
  const areas = [];
  for (const area of Array.isArray(value?.areas) ? value.areas : []) {
    const ring = journeyAreaRing(area?.ring);
    const name = typeof area?.name === 'string' ? area.name.trim().slice(0, 64) : '';
    if (!ring || !name || typeof area.id !== 'string' || areas.some(item => item.id === area.id)) continue;
    const stops = {}, paths = {};
    for (const id of Object.keys(journeyPeople)) {
      const entries = journeyEvents(id, area.id).flatMap(({ staging }) => {
        const parcel = area.stops?.[id]?.[staging];
        return typeof parcel === 'string' && parcel && parcel.length <= 256 ? [[staging, parcel]] : [];
      });
      if (entries.length) stops[id] = Object.fromEntries(entries);
      const points = journeySketchPoints(area.paths?.[id]);
      if (points.length >= 2) paths[id] = points;
    }
    areas.push({ id: area.id, name, ring, ...(Object.keys(stops).length && { stops }), ...(Object.keys(paths).length && { paths }) });
  }
  return {
    person: Object.hasOwn(journeyPeople, value?.person) ? value.person : 'family',
    compare: value?.compare === true,
    areas, focus: areas.some(area => area.id === value?.focus) ? value.focus : '',
  };
}

export function journeySketchPoints(input) {
  if (!Array.isArray(input)) return [];
  const points = [];
  for (const item of input.slice(0, journeySketchLimit)) {
    if (!Number.isFinite(item?.x) || !Number.isFinite(item?.z)) continue;
    const tier = ['high', 'moderate', 'low'].includes(item.tier) ? item.tier : undefined;
    const last = points.at(-1);
    if (!last || last.tier !== tier || planarDistance(last, item) > .35) points.push({ x: item.x, z: item.z, ...(tier && { tier }) });
  }
  return points;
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

function interpolate(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

function insideIntervals(a, b, ring) {
  const dx = b.x - a.x, dz = b.z - a.z, cuts = [0, 1];
  for (const [i, p] of ring.entries()) {
    const q = ring[(i + 1) % ring.length];
    const ex = q.x - p.x, ez = q.z - p.z, sx = p.x - a.x, sz = p.z - a.z;
    const determinant = dx * ez - dz * ex;
    if (Math.abs(determinant) < 1e-9) continue;
    const t = (sx * ez - sz * ex) / determinant, u = (sx * dz - sz * dx) / determinant;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
  }
  cuts.sort((left, right) => left - right);
  return cuts.slice(1).flatMap((end, i) => {
    const begin = cuts[i];
    return end - begin > 1e-8 && inJourneyArea(interpolate(a, b, (begin + end) / 2), ring) ? [[begin, end]] : [];
  });
}

export function mapJourneys(layers, tracks = [], terrain) {
  const nodes = [], buckets = new Map();
  const step = 4;
  const bucket = (x, z) => `${x},${z}`;
  function node(x, y, z, tier) {
    const i = nodes.length;
    const ground = terrain?.(x, z);
    nodes.push({ x, y, z, tier, groundOffset: Number.isFinite(ground) ? Math.abs(y - ground) : null, edges: new Map() });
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

export function siteRoamingRoutes(network) {
  const slopeLimit = .19;
  const seen = new Uint8Array(network.length);
  let largest = [];
  for (const [start, node] of network.entries()) {
    if (seen[start] || !node.edges.size) continue;
    const members = [start];
    seen[start] = 1;
    for (const i of members) for (const [j, edge] of network[i].edges) {
      if (seen[j] || edge.slope > slopeLimit) continue;
      seen[j] = 1;
      members.push(j);
    }
    if (members.length > largest.length) largest = members;
  }
  if (largest.length < 2) return { routes: [], visit: () => null };
  const [west, east, north, south] = largest.reduce(([w,e,n,s], i) => {
    const { x, z } = network[i];
    return [Math.min(w,x),Math.max(e,x),Math.min(n,z),Math.max(s,z)];
  }, [Infinity,-Infinity,Infinity,-Infinity]);
  const anchors = [...new Set(Array.from({ length: 12 }, (_, i) => {
    const x = west + (east-west) * (i % 6 + .25) / 5.5;
    const z = north + (south-north) * (i < 6 ? .28 : .72);
    return nearest([x,z], Infinity)[0]?.i;
  }))].filter(Number.isInteger);
  const trees = new Map();
  const points = indices => indices.map(i => [network[i].x,network[i].z,network[i].y + .04]);
  function nearest([x, z, y], reach, limit = 1) {
    const local = [];
    for (const i of largest) {
      const node = network[i], run = Math.hypot(node.x-x,node.z-z);
      const rise = Number.isFinite(y) ? Math.abs(node.y-y) : 0;
      if (run > reach || rise > .20 + run * .16) continue;
      const score = run + rise * 4;
      if (local.length === limit && local.at(-1).score <= score) continue;
      local.push({ i, score });
      local.sort((a,b) => a.score-b.score);
      if (local.length > limit) local.pop();
    }
    return local;
  }
  function trace(start, end) {
    if (!trees.has(start)) {
      const previous = new Int32Array(network.length).fill(-1), costs = new Float64Array(network.length).fill(Infinity);
      const queue = new Frontier();
      costs[start] = 0;
      queue.push({ i: start, cost: 0 });
      while (queue.items.length) {
        const { i, cost } = queue.take();
        if (cost > costs[i]) continue;
        for (const [j, edge] of network[i].edges) {
          if (edge.slope > slopeLimit) continue;
          const next = cost + edge.length * (1 + 2 * edge.slope) + (edge.transfer ? 1.2 : 0);
          if (next >= costs[j]) continue;
          previous[j] = i;
          costs[j] = next;
          queue.push({ i: j, cost: next });
        }
      }
      trees.set(start, previous);
    }
    const indices = [end], previous = trees.get(start);
    for (let i = previous[end]; i >= 0; i = previous[i]) indices.push(i);
    return indices.at(-1) === start ? points(indices.reverse()) : [];
  }
  const routes = anchors.flatMap((start,i) => {
    const middle = anchors[(i + 4) % anchors.length], end = anchors[(i + 8) % anchors.length];
    const first = trace(start,middle), second = trace(middle,end), last = trace(end,start);
    return first.length > 1 && second.length > 1 && last.length > 1
      ? [{ points: [...first,...second.slice(1),...last.slice(1)], closed: true }] : [];
  });
  function visit(path, index, canJoin) {
    if (path.length < 2) return null;
    const ends = [path[0],path.at(-1)];
    for (const [side, end] of ends.entries()) {
      for (const { i } of nearest(end, 8, 8)) {
        const [join] = points([i]);
        if (!canJoin(end, join)) continue;
        const options = anchors.filter(anchor => Math.hypot(network[anchor].x-end[0],network[anchor].z-end[1]) > 90);
        const start = options.length ? options[index % options.length] : anchors[0];
        const approach = trace(start,i);
        if (approach.length > 1) return [...approach,...(side ? path.slice().reverse() : path)];
      }
    }
    return null;
  }
  return { routes, visit };
}

const planarDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function groundOffset(a, b) {
  return Number.isFinite(a.groundOffset) && Number.isFinite(b.groundOffset) ? (a.groundOffset + b.groundOffset) / 2 : null;
}

function localGraph(network, ring) {
  const xs = ring.map(p => p.x), zs = ring.map(p => p.z);
  const bounds = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
  const [left, top, right, bottom] = bounds;
  const nodes = [], original = new Map();
  function insert(point, tier, offset, boundary) {
    const id = nodes.length;
    nodes.push({ ...point, tier, groundOffset: offset, boundary, edges: new Map() });
    return id;
  }
  function existing(id) {
    if (!original.has(id)) {
      const node = network[id];
      original.set(id, insert(node, node.tier, node.groundOffset, false));
    }
    return original.get(id);
  }
  for (const [i, a] of network.entries()) for (const [j, edge] of a.edges) {
    if (j <= i) continue;
    const b = network[j];
    if (Math.max(a.x, b.x) < left || Math.min(a.x, b.x) > right || Math.max(a.z, b.z) < top || Math.min(a.z, b.z) > bottom) continue;
    for (const [t, u] of insideIntervals(a, b, ring)) {
      const from = t < 1e-8 ? existing(i) : insert(interpolate(a, b, t), a.tier, groundOffset(a, b), true);
      const to = u > 1 - 1e-8 ? existing(j) : insert(interpolate(a, b, u), b.tier, groundOffset(a, b), true);
      const part = { ...edge, length: edge.length * (u - t) };
      nodes[from].edges.set(to, part);
      nodes[to].edges.set(from, part);
    }
  }

  const visited = new Uint8Array(nodes.length), components = [];
  for (const [i, node] of nodes.entries()) {
    if (visited[i] || !node.edges.size) continue;
    const ids = [i];
    visited[i] = 1;
    for (const id of ids) for (const next of nodes[id].edges.keys()) {
      if (visited[next]) continue;
      visited[next] = 1;
      ids.push(next);
    }
    const min = { x: Infinity, z: Infinity }, max = { x: -Infinity, z: -Infinity };
    for (const id of ids) {
      const { x, z } = nodes[id];
      min.x = Math.min(min.x, x); min.z = Math.min(min.z, z);
      max.x = Math.max(max.x, x); max.z = Math.max(max.z, z);
    }
    const span = planarDistance(min, max);
    if (span > .25) components.push({ ids, span, center: interpolate({ ...min, y: 0 }, { ...max, y: 0 }, .5) });
  }
  return { nodes, components };
}

function walkingResistance(node, profile) {
  const offGround = Math.max(0, (node.groundOffset ?? 1) - 1);
  return (profile.tiers[node.tier] ?? 1) + (profile.groundCost ?? 0) * Math.min(10, offGround);
}

function localTrace({ nodes, components }, profile) {
  let chosen, best = -Infinity;
  const resistance = nodes.map(node => walkingResistance(node, profile));
  for (const component of components) {
    const average = component.ids.reduce((sum, id) => sum + resistance[id], 0) / component.ids.length;
    const score = component.span / (.7 + .64 * average);
    if (score > best) { best = score; chosen = component; }
  }
  if (!chosen) return null;
  const boundary = chosen.ids.filter(id => nodes[id].boundary);
  const candidates = boundary.length > 1 ? boundary : chosen.ids;
  function farFrom(point, pool) {
    let far = -Infinity, pick = -1;
    for (const id of pool) {
      const score = planarDistance(point, nodes[id]) / (.72 + .46 * resistance[id]);
      if (score > far) { far = score; pick = id; }
    }
    return pick;
  }
  const first = farFrom(chosen.center, candidates);
  let second = farFrom(nodes[first], candidates);
  if (planarDistance(nodes[first], nodes[second]) < .25) second = farFrom(nodes[first], chosen.ids);
  const baseline = shortestWalk(nodes, profile, resistance, first, second);
  return baseline && { baseline, connected: chosen.ids, resistance };
}

function shortestWalk(nodes, profile, resistance, first, second) {
  const cost = new Float64Array(nodes.length).fill(Infinity), previous = new Int32Array(nodes.length).fill(-1), queue = new Frontier();
  cost[first] = 0;
  queue.push({ i: first, cost: 0 });
  while (queue.items.length) {
    const { i, cost: distance } = queue.take();
    if (distance > cost[i]) continue;
    if (i === second) {
      const points = [];
      for (let at = i; at !== -1; at = previous[at]) points.push(at);
      return points.reverse();
    }
    for (const [end, edge] of nodes[i].edges) {
      const weight = (resistance[i] + resistance[end]) / 2 + profile.slopeCost * edge.slope ** 1.4;
      const candidate = distance + edge.length * weight + (edge.transfer ? 1.8 : 0);
      if (candidate >= cost[end]) continue;
      cost[end] = candidate;
      previous[end] = i;
      queue.push({ i: end, cost: candidate });
    }
  }
  return null;
}

function projectOnSegment(point, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  const projected = interpolate(a, b, t);
  return { t, point: projected, distance: planarDistance(point, projected) };
}

function sketchCandidates(nodes, points) {
  const edges = [];
  for (const [i, a] of nodes.entries()) for (const [j, edge] of a.edges) {
    if (i < j && !edge.transfer) edges.push({ i, j, splits: [] });
  }
  const candidates = points.map(waypoint => {
    const nearest = new Map();
    for (const { i, j, splits } of edges) {
      const a = nodes[i], b = nodes[j];
      if (waypoint.tier && waypoint.tier !== a.tier) continue;
      const projected = projectOnSegment(waypoint, a, b);
      if (projected.distance > 12) continue;
      const edgePoint = projected.t < .001 ? i : projected.t > .999 ? j : null;
      const key = edgePoint ?? [a.tier, Math.round(projected.point.x * 4), Math.round(projected.point.y * 4), Math.round(projected.point.z * 4)].join('/');
      if ((nearest.get(key)?.distance ?? Infinity) > projected.distance) nearest.set(key, { ...projected, edgePoint, i, splits });
    }
    const tiers = {};
    return [...nearest.values()].sort((a, b) => a.distance - b.distance).flatMap(({ i, splits, point, t, edgePoint, distance }) => {
      const { tier, groundOffset } = nodes[i];
      tiers[tier] = (tiers[tier] ?? 0) + 1;
      if (tiers[tier] > 4) return [];
      let id = edgePoint ?? splits.find(split => planarDistance(nodes[split.id], point) < .04)?.id;
      if (id === undefined) {
        id = nodes.length;
        nodes.push({ ...point, tier, groundOffset, edges: new Map() });
        splits.push({ t, id });
      }
      return [{ id, distance }];
    });
  });
  for (const { i, j, splits } of edges) if (splits.length) {
    const ids = [i, ...splits.sort((a, b) => a.t - b.t).map(split => split.id), j];
    for (let k = 1; k < ids.length; k++) {
      const a = nodes[ids[k - 1]], b = nodes[ids[k]];
      const length = Math.hypot(planarDistance(a, b), b.y - a.y);
      const edge = { length, slope: Math.abs(b.y - a.y) / Math.max(.08, planarDistance(a, b)) };
      a.edges.set(ids[k], edge);
      b.edges.set(ids[k - 1], edge);
    }
  }
  return candidates;
}

function sketchTrace(local, sketch, profile) {
  // Project to walkable edges. A transfer between decks still uses the site's actual network links.
  const nodes = local.nodes.map(node => ({ ...node, edges: new Map(node.edges) }));
  const candidates = sketchCandidates(nodes, sketch);
  if (candidates.some(group => !group.length)) return null;
  const resistance = nodes.map(node => walkingResistance(node, profile));
  let current = new Map(candidates[0].map(({ id, distance }) => [id, { cost: distance * 3 + resistance[id] * .25, points: [id] }]));
  for (let i = 1; i < sketch.length; i++) {
    const start = sketch[i - 1], end = sketch[i], goals = new Set(candidates[i].map(point => point.id));
    const reach = Math.min(34, 13 + planarDistance(start, end) * .18);
    const offset = nodes.map(node => projectOnSegment(node, start, end).distance);
    const previous = new Int32Array(nodes.length).fill(-1);
    const cost = new Float64Array(nodes.length).fill(Infinity), queue = new Frontier();
    for (const [id, trail] of current) {
      cost[id] = trail.cost;
      queue.push({ i: id, cost: trail.cost });
    }
    while (queue.items.length && goals.size) {
      const { i: id, cost: travelled } = queue.take();
      if (travelled > cost[id]) continue;
      goals.delete(id);
      for (const [next, edge] of nodes[id].edges) {
        if (offset[next] > reach) continue;
        const weight = 1 + .12 * resistance[next] + .18 * (offset[id] + offset[next]) / 2
          + profile.slopeCost * edge.slope ** 1.4;
        const total = travelled + edge.length * weight + (edge.transfer ? 2 : 0);
        if (total >= cost[next]) continue;
        cost[next] = total;
        previous[next] = id;
        queue.push({ i: next, cost: total });
      }
    }
    const next = new Map();
    for (const { id, distance } of candidates[i]) {
      if (!Number.isFinite(cost[id])) continue;
      const leg = [];
      let root = id;
      while (previous[root] !== -1) {
        leg.push(root);
        root = previous[root];
      }
      next.set(id, { cost: cost[id] + distance * 3, points: current.get(root).points.concat(leg.reverse()) });
    }
    if (!next.size) return null;
    current = next;
  }
  const best = [...current.values()].sort((a, b) => a.cost - b.cost)[0];
  return best.points.length > 1 ? best.points.map(id => nodes[id]) : null;
}

function eventsOnSketch(points, profile, stops, locate, communityWalk) {
  const distanceAt = [0];
  for (let i = 1; i < points.length; i++) distanceAt.push(distanceAt[i - 1]
    + Math.hypot(planarDistance(points[i - 1], points[i]), points[i].y - points[i - 1].y));
  const byIndex = new Map(), unreached = [], total = distanceAt.at(-1);
  for (const [i, event] of profile.moments.entries()) {
    const goal = total * event.at, parcel = stops?.[event.staging];
    const ideal = distanceAt.findIndex(distance => distance >= goal);
    const stop = parcel && locate?.(event.staging, parcel, points[ideal], points, 22);
    if (parcel && !stop) {
      unreached.push(event.staging);
      continue;
    }
    const index = stop ? stop.entry : ideal;
    if (!byIndex.has(index)) byIndex.set(index, []);
    byIndex.get(index).push({ event, stop, order: i + 1 });
  }
  const walk = [], events = [];
  for (const [i, point] of points.entries()) {
    walk.push(point);
    for (const { event, stop, order } of byIndex.get(i) ?? []) {
      if (stop) walk.push(...stop.approach);
      events.push({ ...event, order, parcel: stop?.parcel, pointIndex: walk.length - 1,
        seconds: communityWalk && event.staging === 'garden-walk' ? 0 : event.seconds || 8 });
      if (stop) walk.push(...stop.approach.slice(0, -1).reverse(), point);
    }
  }
  return studyTrace(walk, profile, events, unreached);
}

function walkThroughParcels(local, trace, profile, stops, locate, destinationWalk) {
  const { nodes } = local;
  const { baseline, connected, resistance } = trace;
  const distanceAt = [0];
  for (let i = 1; i < baseline.length; i++) {
    const a = nodes[baseline[i - 1]], b = nodes[baseline[i]];
    distanceAt.push(distanceAt[i - 1] + Math.hypot(planarDistance(a, b), b.y - a.y));
  }
  const total = distanceAt.at(-1), events = [], unreached = [], points = [];
  let from = baseline[0];
  for (const [index, event] of profile.moments.entries()) {
    const parcel = stops?.[event.staging];
    const lower = ((profile.moments[index - 1]?.at ?? 0) + event.at) / 2;
    const upper = ((profile.moments[index + 1]?.at ?? 1) + event.at) / 2;
    const at = distanceAt.findIndex(distance => distance >= event.at * total);
    const candidates = parcel ? connected : baseline.filter((_, i) => distanceAt[i] >= lower * total && distanceAt[i] <= upper * total);
    const stop = locate?.(event.staging, parcel, nodes[baseline[at]], candidates.map(id => nodes[id]));
    if (parcel && !stop) {
      unreached.push(event.staging);
      continue;
    }
    const to = stop ? candidates[stop.entry] : baseline[at];
    const leg = destinationWalk && !points.length ? [to] : shortestWalk(nodes, profile, resistance, from, to);
    points.push(...leg.slice(points.length ? 1 : 0).map(id => nodes[id]));
    if (stop) points.push(...stop.approach);
    events.push({ ...event, parcel: stop?.parcel, pointIndex: points.length - 1, order: index + 1,
      seconds: destinationWalk && event.staging === 'garden-walk' ? 0 : event.seconds || 8 });
    from = to;
    if (stop && !(destinationWalk && index === profile.moments.length - 1)) {
      from = stop.exit === undefined ? to : candidates[stop.exit];
      points.push(...(stop.departure ?? stop.approach).slice(0, -1).reverse(), nodes[from]);
    }
  }
  if (!destinationWalk || points.length < 2) points.push(...shortestWalk(nodes, profile, resistance, from, baseline.at(-1)).slice(1).map(id => nodes[id]));
  return { points, events, unreached };
}

function studyTrace(points, profile, placedEvents, unreached = []) {
  if (!points || points.length < 2) return null;
  let distance = 0;
  const distanceAt = [0], segments = [];
  for (let i = 1; i < points.length; i++) {
    const b = points[i];
    const a = points[i - 1];
    const length = Math.hypot(planarDistance(a, b), b.y - a.y);
    if (length > .001) {
      segments.push({ a, b, length });
      distance += length;
    }
    distanceAt.push(distance);
  }
  if (distance < .25) return null;
  const events = placedEvents ?? profile.moments;
  const moments = [], timeline = [], pathDistances = { high: 0, moderate: 0, low: 0 };
  let walked = 0, walkSeconds = 0, dwell = 0, nearGround = 0, surveyed = 0, next = 0;
  for (const { a, b, length } of segments) {
    const angle = Math.atan2(b.z - a.z, b.x - a.x);
    const tierAt = fraction => fraction < .5 ? a.tier : b.tier;
    let from = 0;
    function walkTo(to, tier) {
      if (to <= from) return;
      const speed = profile.speeds?.[tier] ?? profile.speed;
      const start = walkSeconds + dwell;
      walkSeconds += length * (to - from) / speed;
      timeline.push({ start, end: walkSeconds + dwell, a: interpolate(a, b, from), b: interpolate(a, b, to),
        angle, tier, distance: walked + length * from, length: length * (to - from) });
      from = to;
    }
    function advance(to) {
      if (a.tier !== b.tier && from < .5 && to > .5) walkTo(.5, a.tier);
      walkTo(to, tierAt((from + to) / 2));
    }
    if (Object.hasOwn(pathDistances, a.tier)) pathDistances[a.tier] += length / 2;
    if (Object.hasOwn(pathDistances, b.tier)) pathDistances[b.tier] += length / 2;
    const offset = groundOffset(a, b);
    if (offset !== null) {
      surveyed += length;
      if (offset <= 1) nearGround += length;
    }
    while (events[next]) {
      const { at, pointIndex, ...moment } = events[next];
      const anchor = points[pointIndex];
      const stopDistance = anchor ? distanceAt[pointIndex] : distance * at;
      if (stopDistance > walked + length + 1e-7) break;
      next++;
      const fraction = Math.max(0, Math.min(1, (stopDistance - walked) / length));
      const point = anchor ?? interpolate(a, b, fraction);
      const facing = point.heading ?? angle;
      if (moment.seconds > 0) {
        advance(fraction);
        const start = walkSeconds + dwell;
        dwell += moment.seconds;
        timeline.push({ start, end: walkSeconds + dwell, a: point, b: point, angle: facing, tier: tierAt(fraction),
          distance: walked + length * fraction, length: 0, moment: moment.activity, staging: moment.staging, parcel: moment.parcel });
        moments.push({ ...moment, point, angle: facing, start });
      } else {
        advance(fraction);
        moments.push({ ...moment, point, angle, start: walkSeconds + dwell });
      }
    }
    advance(1);
    walked += length;
  }
  return { points, moments, unreached, distance, pathDistances, nearGround, surveyed, walkSeconds, dwell, timeline, duration: walkSeconds + dwell };
}

export function journeyPose({ timeline, duration, moments = [] }, time) {
  const seconds = Math.max(0, Math.min(time, duration));
  let low = 0, high = timeline.length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (timeline[middle].end <= seconds) low = middle + 1;
    else high = middle;
  }
  const { start, end, a, b, angle, tier, distance, length, moment, staging, parcel } = timeline[low];
  const fraction = (seconds - start) / (end - start);
  const pass = !moment && moments.find(item => !item.seconds && item.parcel && Math.abs(seconds - item.start) <= 2.5);
  return { ...interpolate(a, b, fraction), angle, tier, distance: distance + length * fraction,
    walking: length > 0 && seconds < duration, moment: moment ?? pass?.activity, staging: staging ?? pass?.staging,
    parcel: parcel ?? pass?.parcel, eventTime: seconds - start,
    setting: moment ? a.setting : undefined, water: moment ? a.water : undefined };
}

export function journeyPointAtDistance({ timeline }, distance) {
  let low = 0, high = timeline.length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1, interval = timeline[middle];
    if (interval.distance + interval.length <= distance) low = middle + 1;
    else high = middle;
  }
  const { a, b, length, distance: start } = timeline[low];
  const fraction = Math.max(0, Math.min(1, (distance - start) / (length || 1)));
  return interpolate(a, b, fraction);
}

export function journeysInArea(network, ring, { stops, locate, areaId, paths = {} } = {}) {
  const local = localGraph(network, ring);
  return Object.fromEntries(Object.entries(journeyPeople).map(([id, style]) => {
    const profile = { ...style, moments: journeyEvents(id, areaId) };
    const communityWalk = id === 'elder' && areaId === residentJourneyArea;
    if (paths[id]?.length >= 2) {
      const points = sketchTrace(local, paths[id], profile);
      return [id, points && eventsOnSketch(points, profile, stops?.[id], locate, communityWalk)];
    }
    const trace = localTrace(local, profile);
    if (!trace) return [id, null];
    if (!locate) return [id, studyTrace(trace.baseline.map(index => local.nodes[index]), profile)];
    const { points, events, unreached } = walkThroughParcels(local, trace, profile, stops?.[id], locate, communityWalk);
    return [id, studyTrace(points, profile, events, unreached)];
  }));
}
