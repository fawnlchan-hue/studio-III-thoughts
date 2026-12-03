import * as THREE from 'three';

export const parkLandscapeDefaults = { parkFlow: 55, parkRelief: 2, parkWater: 24, parkLinks: 'passages' };
export const passageClearance = 2.5;
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const blend = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });

export function trailDistance(points, x, z) {
  let distance = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    distance = Math.min(distance, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
  }
  return distance;
}

function curved(a, b, bend = 0, interval = 1.4) {
  const length = gap(a, b);
  const count = Math.max(2, Math.ceil(length / interval));
  const nx = -(b.z - a.z) / (length || 1), nz = (b.x - a.x) / (length || 1);
  return Array.from({ length: count + 1 }, (_, i) => {
    const t = i / count, point = blend(a, b, t);
    const offset = Math.sin(Math.PI * t) * bend;
    return { x: point.x + nx * offset, z: point.z + nz * offset };
  });
}

function internalTrail(cell, a, b, width, bend) {
  const fits = points => points.every(({ x, z }, i) => {
    const before = points[Math.max(0, i - 1)], after = points[Math.min(points.length - 1, i + 1)];
    const length = gap(before, after) || 1;
    const dx = (after.z - before.z) * width * .42 / length, dz = (after.x - before.x) * width * .42 / length;
    return cell.inCell(x, z) && cell.inCell(x + dx, z - dz) && cell.inCell(x - dx, z + dz);
  });
  for (const curve of [bend, -bend * .75, bend * .38, 0]) {
    const line = curved(a, b, curve);
    if (fits(line)) return line;
  }
  if (gap(a, cell.center) > .8 && gap(b, cell.center) > .8) {
    const left = curved(a, cell.center, bend * .20), right = curved(cell.center, b, -bend * .20);
    if (fits(left) && fits(right)) return [...left, ...right.slice(1)];
  }
  return null;
}

function rimGates(cell, width, context) {
  const outline = cell.rings[0];
  const orientation = Math.sign(outline.reduce((sum, [x, z], i) => {
    const next = outline[(i + 1) % outline.length];
    return sum + x * next[1] - z * next[0];
  }, 0));
  const gates = [];
  for (const [i, [x, z]] of outline.entries()) {
    const b = outline[(i + 1) % outline.length];
    const dx = b[0] - x, dz = b[1] - z, length = Math.hypot(dx, dz);
    if (length < 1.1) continue;
    const nx = orientation * dz / length, nz = -orientation * dx / length;
    const bins = Math.max(1, Math.ceil(length / 5));
    for (let j = 0; j < bins; j++) {
      const t = (j + .5) / bins;
      const edge = { x: x + dx * t, z: z + dz * t };
      if (gates.some(gate => gap(gate.edge, edge) < 3.7)) continue;
      const margin = width * .7 + .6;
      const inside = { x: edge.x - nx * margin, z: edge.z - nz * margin };
      if (!cell.inCell(inside.x, inside.z)) continue;
      const gate = { edge, inside };
      for (const reach of [1.0, 2.1, 3.7, 5.4]) {
        const point = { x: edge.x + nx * reach, z: edge.z + nz * reach };
        if (cell.inCell(point.x, point.z)) continue;
        const ground = context.sample(inside.x, inside.z, cell.y);
        const deck = context.decksAt(point.x, point.z).filter(item => item.walkable !== false)
          .sort((a, b) => Math.abs(a.y - ground) - Math.abs(b.y - ground))[0];
        if (!deck) continue;
        const rise = Math.abs(deck.y - ground);
        if (rise <= Math.max(.34, gap(inside, point) * .19)) gate.join = { ...point, y: deck.y, tier: deck.tier };
        else if (deck.y > ground && rise <= 3.8) gate.ramp = { ...point, y: deck.y, tier: deck.tier };
        break;
      }
      gates.push(gate);
    }
  }
  return gates;
}

export function organicLoop(x, z, radius, stretch, turn, shape = .15) {
  const c = Math.cos(turn), s = Math.sin(turn);
  return Array.from({ length: 28 }, (_, i) => {
    const a = i / 28 * Math.PI * 2;
    const taper = 1 + shape * Math.cos(a + .38) + .09 * Math.sin(2 * a - .3);
    const along = Math.cos(a) * radius * stretch * taper;
    const across = (Math.sin(a) * taper + .12 * Math.cos(a) ** 2) * radius;
    return [x + c * along - s * across, z + s * along + c * across];
  });
}

function parcelAxes(cell, trunk) {
  if (trunk?.length) {
    const a = trunk[0], b = trunk.at(-1);
    return Math.atan2(b.z - a.z, b.x - a.x);
  }
  const longest = cell.rings[0].reduce((best, p) => {
    const candidate = { x: p[0], z: p[1] };
    return gap(cell.center, candidate) > gap(cell.center, best) ? candidate : best;
  }, cell.center);
  return Math.atan2(longest.z - cell.center.z, longest.x - cell.center.x);
}

export function shapePark(cell, config, random, context) {
  const { parkFlow, parkRelief, parkWater, parkLinks } = config;
  const width = Math.min(3.4, Math.max(1.35, Math.sqrt(cell.area) * .098));
  const gates = rimGates(cell, width, context);
  const pairs = [];
  for (const [i, a] of gates.entries()) for (const b of gates.slice(i + 1)) {
    const length = gap(a.inside, b.inside);
    if (length < 4.5) continue;
    const score = length + (parkLinks === 'internal' ? 0 : 15 * (Number(Boolean(a.join)) + Number(Boolean(b.join))));
    pairs.push({ a, b, length, score });
  }
  let trunk, ends;
  const direction = random() > .5 ? 1 : -1;
  for (const { a, b, length } of pairs.sort((a, b) => b.score - a.score).slice(0, 70)) {
    trunk = internalTrail(cell, a.inside, b.inside, width, Math.min(6.4, length * .18) * parkFlow / 100 * direction);
    if (trunk) { ends = [a, b]; break; }
  }

  const turn = parcelAxes(cell, trunk);
  const features = [], mounds = [];
  let pond;
  const [x0, z0, x1, z1] = cell.box;
  function findPatch(radius, stretch, margin) {
    for (let i = 0; i < 70; i++) {
      const x = x0 + (x1 - x0) * random(), z = z0 + (z1 - z0) * random();
      if (!cell.inCell(x, z)) continue;
      const angle = turn + (random() - .5) * .68;
      const loop = organicLoop(x, z, radius, stretch, angle);
      if (loop.every(([x, z]) => cell.inCell(x, z) && (!trunk || trailDistance(trunk, x, z) > width * .55 + margin))
        && mounds.every(other => gap({ x, z }, other) > (radius + other.r) * 1.42)
        && (!pond || gap({ x, z }, pond) > (radius + pond.r) * 1.45)) return { x, z, loop, turn: angle, r: radius, stretch };
    }
    return null;
  }

  if (random() * 100 < parkWater && cell.area >= 95) {
    const radius = Math.min(5.6, Math.max(1.8, Math.sqrt(cell.area) * .136));
    for (const size of [radius, radius * .68]) {
      const basin = findPatch(size, 1.85, .65);
      if (!basin) continue;
      const grades = [...basin.loop, [basin.x, basin.z]].map(([x, z]) => context.sample(x, z, cell.y));
      if (Math.max(...grades) - Math.min(...grades) > 1.5) continue;
      pond = { ...basin, y: Math.max(...grades) + .21 };
      break;
    }
  }
  const radius = Math.min(7.8, Math.max(1.8, Math.sqrt(cell.area) * .17));
  for (let i = 0; i < (cell.area > 520 ? 3 : cell.area > 110 ? 2 : 1); i++) {
    const mound = findPatch(radius * (.95 - i * .20), 1.70, .35);
    if (mound) mounds.push({ ...mound, h: parkRelief * (.52 + random() * .48) });
  }
  const elevation = (x, z) => {
    const distance = trunk ? trailDistance(trunk, x, z) : Infinity;
    let rise = 0;
    for (const mound of mounds) {
      const c = Math.cos(mound.turn), s = Math.sin(mound.turn), dx = x - mound.x, dz = z - mound.z;
      const r = Math.hypot((c * dx + s * dz) / (mound.r * mound.stretch), (c * dz - s * dx) / mound.r);
      if (r < 1.1) rise = Math.max(rise, mound.h * Math.cos(Math.PI / 2 * r / 1.1) ** 2);
    }
    const buffer = Math.max(0, Math.min(1, (distance - width * .6) / 2));
    return context.sample(x, z, cell.y) + rise * buffer;
  };
  const walks = trunk ? [{ points: trunk.map(p => ({ ...p, y: elevation(p.x, p.z) + .17 })), width }] : [];
  if (ends && parkLinks !== 'internal') {
    for (const gate of ends.filter(gate => gate.join)) {
      const points = curved(gate.inside, gate.join).map((point, i, line) => {
        const t = i / (line.length - 1);
        const ground = elevation(gate.inside.x, gate.inside.z) + .17;
        return { ...point, y: ground + (gate.join.y + .035 - ground) * t };
      });
      walks.push({ points, width: width * .88, entry: gate.join.tier });
    }
    const approaches = [];
    for (const gate of gates.filter(gate => gate.ramp)) {
      for (const start of trunk.filter((_, i) => i % 4 === 0)) {
        const ground = elevation(start.x, start.z) + .17;
        const rise = gate.ramp.y - ground;
        const length = gap(start, gate.inside) + gap(gate.inside, gate.ramp);
        if (rise > .35 && length > rise * 8 && length < 35) approaches.push({ gate, start, length, ground, rise });
      }
    }
    for (const { gate, start, ground, rise } of approaches.sort((a, b) => a.length - b.length).slice(0, 50)) {
      const line = internalTrail(cell, start, gate.inside, width * .81, Math.min(3.4, gap(start, gate.inside) * .13) * direction);
      if (!line) continue;
      const route = [...line, ...curved(gate.inside, gate.ramp).slice(1)];
      const distances = route.reduce((list, p, i) => [...list, i ? list.at(-1) + gap(route[i - 1], p) : 0], []);
      const run = distances.at(-1);
      const points = route.map((p, i) => ({ ...p, y: ground + (rise + .035) * distances[i] / run }));
      if (points.some((p, i) => i && (p.y + .25 < elevation(p.x, p.z)
        || (i < line.length - 1 && context.decksAt(p.x, p.z).some(deck => deck.bottom - p.y < passageClearance))))) continue;
      walks.push({ points, width: width * .81, entry: gate.ramp.tier, ramp: true, ground: elevation });
      break;
    }
  }
  return { id: cell.id, cell, y: cell.y, rings: cell.rings, features, turn, elevation, pond, mounds, walks, gates, width, parkLinks, trunk };
}

export function parkPassages(parks, context) {
  const candidates = [];
  const linked = new Map();
  const eligible = [...parks].filter(park => park.parkLinks === 'passages' && park.trunk);
  for (const [index, a] of eligible.entries()) for (const b of eligible.slice(index + 1)) {
    const A = a.cell.box, B = b.cell.box;
    if (Math.hypot(Math.max(0, A[0] - B[2], B[0] - A[2]), Math.max(0, A[1] - B[3], B[1] - A[3])) > 20) continue;
    const pairs = [];
    for (const start of a.gates) for (const end of b.gates) {
      const length = gap(start.edge, end.edge);
      if (length >= 3.25 && length <= 22) pairs.push({ start, end, length });
    }
    const width = Math.min(a.width, b.width, 2.7);
    function connector(park, gate) {
      for (const point of park.trunk.slice().sort((p, q) => gap(p, gate.inside) - gap(q, gate.inside)).slice(0, 8)) {
        const line = internalTrail(park.cell, point, gate.inside, width, 0);
        if (line && !line.some(p => park.pond && gap(p, park.pond) < park.pond.r * 1.18)) return line;
      }
      return null;
    }
    for (const { start, end, length } of pairs.sort((p, q) => p.length - q.length).slice(0, 24)) {
      const middle = curved(start.edge, end.edge, Math.min(.9, length * .06), .75);
      let clearance = Infinity, spans = 0, blocked = false;
      const nx = -(end.edge.z - start.edge.z) / length, nz = (end.edge.x - start.edge.x) / length;
      for (const point of middle) {
        if (context.blocked?.(point.x, point.z, a.id, b.id)) { blocked = true; break; }
        for (const offset of [-width * .4, 0, width * .4]) {
          const x = point.x + nx * offset, z = point.z + nz * offset;
          for (const deck of context.decksAt(x, z)) {
            const free = deck.bottom - context.sample(x, z, a.y) - .17;
            clearance = Math.min(clearance, free);
            if (offset === 0) spans++;
          }
        }
        if (clearance < passageClearance) break;
      }
      if (blocked || spans < 2 || clearance < passageClearance) continue;
      const first = connector(a, start), last = connector(b, end);
      if (!first || !last) continue;
      const points = [...first, ...middle, ...last.reverse()].map(point => {
        const grade = a.cell.inCell(point.x, point.z) ? a.elevation(point.x, point.z)
          : b.cell.inCell(point.x, point.z) ? b.elevation(point.x, point.z) : context.sample(point.x, point.z, a.y);
        return { ...point, y: grade + .17 };
      });
      // Check the approach surfaces as well as the span in case a berm or a second deck overlaps a landing.
      if (points.some(p => context.decksAt(p.x, p.z).some(deck => deck.bottom - p.y < passageClearance))) continue;
      if ([...a.walks, ...b.walks].some(walk => walk.ramp && points.some(p => trailDistance(walk.points, p.x, p.z) < walk.width * .7))) continue;
      candidates.push({ a: a.id, b: b.id, points, width, clearance, length });
      break;
    }
  }
  return candidates.sort((a, b) => a.length - b.length).filter(item => {
    if ((linked.get(item.a) ?? 0) >= 2 || (linked.get(item.b) ?? 0) >= 2) return false;
    for (const id of [item.a, item.b]) linked.set(id, (linked.get(id) ?? 0) + 1);
    return true;
  });
}

export function walkwayMesh({ points, width, ground }, kind = 'walk') {
  const positions = [], indices = [];
  for (const [i, p] of points.entries()) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], length = gap(a, b) || 1;
    const half = width / 2 * (1 + .10 * Math.sin(Math.PI * i / (points.length - 1)));
    for (const side of [-1, 1]) positions.push(p.x + side * (b.z - a.z) * half / length, p.y, p.z - side * (b.x - a.x) * half / length);
    if (i) indices.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
  }
  if (ground) {
    const count = positions.length / 3;
    for (let i = 0; i < count; i++) {
      const [x, y, z] = positions.slice(i * 3, i * 3 + 3);
      positions.push(x, Math.min(y, ground(x, z)), z);
      if (i >= 2) indices.push(i - 2, i, i + count, i - 2, i + count, i + count - 2);
    }
  }
  return { kind, positions, indices };
}

export function landscapeSurface(rings, height, kind, spacing = 0) {
  const loops = rings.map(ring => ring.map(([x, z]) => new THREE.Vector2(x, z)));
  let faces = THREE.ShapeUtils.triangulateShape(loops[0], loops.slice(1));
  const points = loops.flat();
  // Share edge midpoints between faces so the sampled terrain surface stays watertight along the subdivision.
  for (let i = 0; spacing && i < 4; i++) {
    const edgePoints = new Map();
    function midpoint(a, b) {
      if (points[a].distanceTo(points[b]) <= spacing) return null;
      const key = Math.min(a, b) + ':' + Math.max(a, b);
      if (!edgePoints.has(key)) edgePoints.set(key, points.push(points[a].clone().lerp(points[b], .5)) - 1);
      return edgePoints.get(key);
    }
    const revised = [];
    for (const [a, b, c] of faces) {
      const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
      if (ab !== null && bc !== null && ca !== null) revised.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
      else if (ab !== null && bc !== null) revised.push([b, bc, ab], [ab, bc, c], [ab, c, a]);
      else if (bc !== null && ca !== null) revised.push([c, ca, bc], [ca, a, b], [ca, b, bc]);
      else if (ca !== null && ab !== null) revised.push([a, ab, ca], [ab, b, c], [ab, c, ca]);
      else if (ab !== null) revised.push([a, ab, c], [ab, b, c]);
      else if (bc !== null) revised.push([b, bc, a], [bc, c, a]);
      else if (ca !== null) revised.push([c, ca, b], [ca, a, b]);
      else revised.push([a, b, c]);
    }
    faces = revised;
    if (!edgePoints.size) break;
  }
  return { kind, indices: faces.flat(), positions: points.flatMap(({ x, y: z }) => [x, height(x, z), z]) };
}
