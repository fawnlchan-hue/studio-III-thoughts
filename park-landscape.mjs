import * as THREE from 'three';

export const passageClearance = 2.5;
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const blend = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
const unit = t => Math.max(0, Math.min(1, t));
const smooth = t => t * t * (3 - 2 * t);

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
      const ground = context.sample(inside.x, inside.z, cell.y);
      for (const reach of [1.0, 2.1, 3.7, 5.4]) {
        const point = { x: edge.x + nx * reach, z: edge.z + nz * reach };
        if (cell.inCell(point.x, point.z)) continue;
        const decks = context.decksAt(point.x, point.z).filter(item => item.walkable !== false)
          .sort((a, b) => Math.abs(a.y - ground) - Math.abs(b.y - ground));
        for (const deck of decks) {
          const rise = deck.y - ground;
          const join = { ...point, y: deck.y, tier: deck.tier };
          if (!gate.join && Math.abs(rise) <= Math.max(.38, gap(inside, point) * .16)) gate.join = join;
          if (!gate.ramp && rise >= 1.1) gate.ramp = join;
          if (deck.bottom - context.sample(point.x, point.z, cell.y) >= passageClearance + .2) gate.underpass = true;
        }
        if (gate.join && gate.ramp) break;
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

function raisedLanding(cell, gates, width, bend, context, preferUnderpass) {
  const candidates = [];
  for (const gate of gates.filter(gate => gate.ramp && !gate.join)) {
    for (const start of gates) {
      if (start === gate) continue;
      const ground = context.sample(start.inside.x, start.inside.z, cell.y);
      const rise = gate.ramp.y - ground;
      const length = gap(start.inside, gate.inside) + gap(gate.inside, gate.ramp);
      const score = rise * 2 + Math.min(7, length * .12) + (preferUnderpass && start.underpass ? 4 : start.join ? 2 : 0);
      if (rise >= 1.1 && length >= rise * 4.7) candidates.push({ gate, start, length, ground, rise, score });
    }
  }
  for (const { gate, start, ground, rise } of candidates.sort((a, b) => b.score - a.score).slice(0, 90)) {
    const line = internalTrail(cell, start.inside, gate.inside, width, Math.min(5.2, gap(start.inside, gate.inside) * .17) * bend);
    if (!line) continue;
    const route = [...line, ...curved(gate.inside, gate.ramp, 0, 1.3).slice(1)];
    let length = 0;
    const distances = route.map((p, i) => length += i ? gap(p, route[i - 1]) : 0);
    const points = route.map((p, i) => ({ ...p, y: ground + rise * distances[i] / length }));
    if (points.some((p, i) => {
      if (context.blocked?.(p.x, p.z, cell.id) || context.sample(p.x, p.z, cell.y) > p.y + .1) return true;
      return i < line.length - 1 && context.decksAt(p.x, p.z).some(deck => {
        const clearance = deck.bottom - p.y;
        return deck.y >= p.y - .3 && clearance < passageClearance;
      });
    })) continue;
    return { points, line, entry: gate.ramp.tier, rise, gate, start };
  }
  return null;
}

function landingGrade(landing, x, z, reach, width) {
  let nearest = Infinity, height = -Infinity;
  for (let i = 1; i < landing.points.length; i++) {
    const a = landing.points[i - 1], b = landing.points[i];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = unit(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1));
    const distance = Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
    if (distance >= nearest) continue;
    nearest = distance;
    height = a.y + (b.y - a.y) * t;
  }
  return { height, blend: smooth(unit(1 - (nearest - width * .58) / reach)) };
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

  const landing = trunk && parkLinks !== 'internal' ? raisedLanding(cell, gates, width, parkFlow / 100 * direction, context, parkLinks === 'passages') : null;
  if (landing) {
    trunk = landing.line;
    ends = [landing.start, landing.gate];
  }
  const turn = parcelAxes(cell, trunk);
  const features = [];
  const boundaries = cell.rings.map(ring => [...ring, ring[0]].map(([x, z]) => ({ x, z })));
  const [x0, z0, x1, z1] = cell.box;
  const falloff = Math.max(.6, Math.min(Math.sqrt(cell.area) * .17, Math.min(x1 - x0, z1 - z0) * .19));
  const shoulder = Math.max(width * 2.65, Math.sqrt(cell.area) * .50);
  const across = p => -(p.x - cell.center.x) * Math.sin(turn) + (p.z - cell.center.z) * Math.cos(turn);
  const breadth = Math.max(1, ...boundaries[0].map(p => Math.abs(across(p))));
  const shortfall = (x, z) => Math.min(...boundaries.map(ring => trailDistance(ring, x, z)));
  const atGrade = parkLinks === 'internal' ? [] : (ends ?? []).filter(gate => gate !== landing?.gate && gate.join
    && !(parkLinks === 'passages' && gate.underpass));
  function landHeight(x, z) {
    const ground = context.sample(x, z, cell.y);
    const rim = smooth(unit(shortfall(x, z) / falloff));
    const shoulderHeight = .72 + .27 * unit(.5 + across({ x, z }) * direction / breadth);
    const entryBlend = smooth(unit(Math.min(...atGrade.map(gate => gap(gate.inside, { x, z }))) / (width * 2.2)));
    const crest = parkRelief * rim * shoulderHeight * entryBlend;
    if (!landing) return ground + crest;
    const upper = landingGrade(landing, x, z, shoulder, width);
    return ground + crest * (1 - upper.blend) + Math.max(0, upper.height - ground) * upper.blend;
  }

  let pond;
  function findPond(radius) {
    for (let i = 0; i < 70; i++) {
      const x = x0 + (x1 - x0) * random(), z = z0 + (z1 - z0) * random();
      if (!cell.inCell(x, z)) continue;
      const angle = turn + (random() - .5) * .68;
      const loop = organicLoop(x, z, radius, 1.85, angle).filter((_, i) => i % 2 === 0);
      if (!loop.every(([x, z]) => cell.inCell(x, z) && shortfall(x, z) > .45
        && (!trunk || trailDistance(trunk, x, z) > width * .65 + .5)
        && (!landing || trailDistance(landing.points, x, z) > width * .7 + .65))) continue;
      const grades = loop.map(([x, z]) => landHeight(x, z));
      if (Math.max(...grades) - Math.min(...grades) > 1.6) continue;
      return { x, z, loop, r: radius, y: grades.reduce((sum, h) => sum + h, 0) / grades.length + .13 };
    }
    return null;
  }
  if (random() * 100 < parkWater && cell.area >= 95) {
    const radius = Math.min(5.6, Math.max(1.8, Math.sqrt(cell.area) * .136));
    pond = findPond(radius) ?? findPond(radius * .68);
  }
  const bank = pond && [...pond.loop, pond.loop[0]].map(([x, z]) => ({ x, z }));
  const controls = [cell.center, ...gates.filter(gate => gate.join).map(gate => gate.inside)];
  if (landing) controls.push(landing.gate.edge, landing.gate.inside, ...landing.points.filter((_, i) => i % 4 === 1 && i < landing.points.length - 2));
  const height = (x, z) => {
    const upper = landHeight(x, z) + .10;
    return bank ? pond.y - .035 + (upper - pond.y + .035) * smooth(unit(trailDistance(bank, x, z) / 2.5)) : upper;
  };
  const rings = pond ? [...cell.rings, pond.loop] : cell.rings;
  const surface = landscapeSurface(rings, height, 'grass', Math.max(7, Math.sqrt(cell.area) / 2.8), controls);
  const sampleFace = landscapeSampler(surface);
  const elevation = (x, z) => sampleFace(x, z) ?? (cell.inCell(x, z) ? (pond?.y ?? landHeight(x, z)) : context.sample(x, z, cell.y));
  const walks = [], openEnds = [];
  if (trunk) {
    const raised = landing?.points;
    const points = raised ? raised.map((p, i) => ({ ...p, crossSlope: false,
      y: i === raised.length - 1 ? p.y + .035 : Math.max(p.y + .055, sampleFace(p.x, p.z) ?? -Infinity) + .075 }))
      : trunk.map(p => ({ ...p, y: elevation(p.x, p.z) + .075 }));
    const entries = landing ? [landing.entry] : [];
    for (const gate of atGrade) {
      const start = gate === ends[0];
      const ground = start ? points[0].y : points.at(-1).y;
      const approach = curved(gate.inside, gate.join).slice(1).map((point, i, line) => ({ ...point,
        y: ground + (gate.join.y + .035 - ground) * (i + 1) / line.length, crossSlope: false }));
      if (start) points.unshift(...approach.reverse());
      else points.push(...approach);
      entries.push(gate.join.tier);
    }
    walks.push({ points, width, entries, ramp: Boolean(landing), drape: elevation, ground: entries.length ? elevation : null });
    for (const [i, gate] of ends.entries()) if (gate !== landing?.gate && !atGrade.includes(gate)) openEnds.push({ gate, i });
  }
  const ground = (x, z) => context.sample(x, z, cell.y);
  const sidewalls = landscapeSidewalls(surface, ground, (x, z) => shortfall(x, z) < .005);
  const contours = reliefContours(surface);
  return { id: cell.id, cell, y: cell.y, features, turn, elevation, surface, sidewalls, contours, pond, walks, landing, gates, openEnds, width, parkLinks, trunk };
}

export function parkPassages(parks, context) {
  const candidates = [];
  const linked = new Set();
  const eligible = [...parks].filter(park => park.parkLinks === 'passages' && park.openEnds.length);
  const exits = new Map(eligible.map(park => [park.id, park.openEnds.flatMap(end => park.gates
    .map(gate => ({ end, gate, approach: gap(gate.inside, end.gate.inside) }))
    .filter(exit => exit.approach <= 12))]));
  for (const [index, a] of eligible.entries()) for (const b of eligible.slice(index + 1)) {
    const A = a.cell.box, B = b.cell.box;
    if (Math.hypot(Math.max(0, A[0] - B[2], B[0] - A[2]), Math.max(0, A[1] - B[3], B[1] - A[3])) > 20) continue;
    const pairs = [];
    for (const start of exits.get(a.id)) for (const end of exits.get(b.id)) {
      const length = gap(start.gate.edge, end.gate.edge);
      if (length >= 3.25 && length <= 22) pairs.push({ start, end, length, score: length + start.approach + end.approach });
    }
    const width = Math.min(a.width, b.width, 2.7);
    function connector(park, { gate, end, approach }) {
      const pool = park.pond && [...park.pond.loop, park.pond.loop[0]].map(([x, z]) => ({ x, z }));
      const point = end.gate.inside;
      const line = approach < .05 ? [point] : internalTrail(park.cell, point, gate.inside, width, 0);
      if (!line || line.some(p => pool && (trailDistance(pool, p.x, p.z) < width * .65 || gap(p, park.pond) < park.pond.r))) return null;
      if (line.some(p => gap(p, point) > width * .9 && trailDistance(park.trunk, p.x, p.z) < width * .66)) return null;
      return [...line, ...curved(gate.inside, gate.edge, 0, .75).slice(1, -1)];
    }
    for (const { start, end, length, score } of pairs.sort((p, q) => p.score - q.score).slice(0, 30)) {
      const middle = curved(start.gate.edge, end.gate.edge, Math.min(.9, length * .06), .75);
      let clearance = Infinity, spans = 0, blocked = false;
      const nx = -(end.gate.edge.z - start.gate.edge.z) / length, nz = (end.gate.edge.x - start.gate.edge.x) / length;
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
      const drape = (x, z) => a.cell.inCell(x, z) ? a.elevation(x, z)
        : b.cell.inCell(x, z) ? b.elevation(x, z) : context.sample(x, z, a.y);
      const points = [...first, ...middle, ...last.reverse()].map(point => ({ ...point, y: drape(point.x, point.z) + .075 }));
      // Check the approach surfaces as well as the span in case a berm or a second deck overlaps a landing.
      const ribbon = walkwayMesh({ points, width, drape });
      for (let i = 0; i < ribbon.positions.length; i += 3) {
        const [x, y, z] = ribbon.positions.slice(i, i + 3);
        for (const deck of context.decksAt(x, z)) clearance = Math.min(clearance, deck.bottom - y);
      }
      if (clearance < passageClearance || points.some(p => context.decksAt(p.x, p.z).some(deck => deck.bottom - p.y < passageClearance))) continue;
      candidates.push({ a: a.id, b: b.id, aEnd: start.end.i, bEnd: end.end.i, points, width, clearance, score, drape });
    }
  }
  return candidates.sort((a, b) => a.score - b.score).filter(item => {
    const a = item.a + ':' + item.aEnd, b = item.b + ':' + item.bEnd;
    if (linked.has(a) || linked.has(b)) return false;
    linked.add(a);
    linked.add(b);
    return true;
  });
}

export function walkwayMesh({ points, width, ground, drape, flare = .10 }, kind = 'walk') {
  const positions = [], indices = [];
  for (const [i, p] of points.entries()) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], length = gap(a, b) || 1;
    const half = width / 2 * (1 + flare * Math.sin(Math.PI * i / (points.length - 1)));
    for (const side of [-1, 0, 1]) {
      const x = p.x + side * (b.z - a.z) * half / length, z = p.z - side * (b.x - a.x) * half / length;
      positions.push(x, side && drape && p.crossSlope !== false ? drape(x, z) + .075 : p.y, z);
    }
    if (i) for (const side of [0, 1]) {
      const a = (i - 1) * 3 + side, b = i * 3 + side;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  if (ground) {
    const count = positions.length / 3;
    for (const [i] of points.entries()) for (const [edge, side] of [0, 2].entries()) {
      const index = i * 3 + side, bottom = count + i * 2 + edge;
      const [x, y, z] = positions.slice(index * 3, index * 3 + 3);
      positions.push(x, Math.min(y, ground(x, z)), z);
      if (i) indices.push(index - 3, index, bottom, index - 3, bottom, bottom - 2);
    }
  }
  return { kind, positions, indices };
}

function weightsAt(a, b, c, x, z) {
  const determinant = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
  if (Math.abs(determinant) < 1e-8) return null;
  const u = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (z - c.y)) / determinant;
  const v = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (z - c.y)) / determinant;
  return [u, v, 1 - u - v];
}

export function landscapeSampler({ positions, indices }) {
  const points = [];
  for (let i = 0; i < positions.length; i += 3) points.push({ x: positions[i], y: positions[i + 2], height: positions[i + 1] });
  const faces = [];
  for (let i = 0; i < indices.length; i += 3) {
    const vertices = [points[indices[i]], points[indices[i + 1]], points[indices[i + 2]]];
    faces.push({ vertices, minX: Math.min(...vertices.map(p => p.x)), maxX: Math.max(...vertices.map(p => p.x)),
      minZ: Math.min(...vertices.map(p => p.y)), maxZ: Math.max(...vertices.map(p => p.y)) });
  }
  return (x, z) => {
    for (const { vertices, minX, maxX, minZ, maxZ } of faces) {
      if (x < minX - .0001 || x > maxX + .0001 || z < minZ - .0001 || z > maxZ + .0001) continue;
      const weights = weightsAt(...vertices, x, z);
      if (weights?.every(value => value >= -.0001)) return weights.reduce((y, value, i) => y + value * vertices[i].height, 0);
    }
    return undefined;
  };
}

function reliefContours({ positions, indices }) {
  let low = Infinity, high = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    low = Math.min(low, positions[i]);
    high = Math.max(high, positions[i]);
  }
  const rise = high - low;
  if (rise < .35) return [];
  const lines = [];
  for (const level of [.25, .5, .75].map(fraction => low + rise * fraction)) {
    for (let i = 0; i < indices.length; i += 3) {
      const ends = [];
      for (let j = 0; j < 3; j++) {
        const a = indices[i + j], b = indices[i + (j + 1) % 3];
        const ya = positions[a * 3 + 1], yb = positions[b * 3 + 1];
        if ((ya >= level) === (yb >= level)) continue;
        const t = (level - ya) / (yb - ya);
        ends.push([positions[a * 3] + t * (positions[b * 3] - positions[a * 3]),
          positions[a * 3 + 2] + t * (positions[b * 3 + 2] - positions[a * 3 + 2])]);
      }
      if (ends.length === 2) lines.push(ends);
    }
  }
  return lines;
}

export function landscapeSidewalls(surface, ground, atRim, kind = 'parkEdge') {
  const { positions: top, indices: faces } = surface;
  const edges = new Map();
  for (let i = 0; i < faces.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = faces[i + j], b = faces[i + (j + 1) % 3];
    const key = Math.min(a, b) + ':' + Math.max(a, b);
    edges.set(key, edges.has(key) ? null : [a, b]);
  }
  const positions = [], indices = [];
  for (const edge of edges.values()) {
    if (!edge) continue;
    const [a, b] = edge.map(index => top.slice(index * 3, index * 3 + 3));
    if (!atRim((a[0] + b[0]) * .5, (a[2] + b[2]) * .5)) continue;
    const ga = Math.min(a[1], ground(a[0], a[2])), gb = Math.min(b[1], ground(b[0], b[2]));
    if (Math.max(a[1] - ga, b[1] - gb) <= .18) continue;
    const offset = positions.length / 3;
    positions.push(...a, ...b, b[0], gb, b[2], a[0], ga, a[2]);
    indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
  }
  return { positions, indices, kind };
}

export function landscapeSurface(rings, height, kind, spacing = 0, controls = []) {
  const loops = rings.map(ring => ring.flatMap(([x, z], i) => {
    const a = new THREE.Vector2(x, z);
    const [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - x, dz = bz - z, length = dx * dx + dz * dz;
    if (length < 1e-8) return [a];
    const intermediate = controls.map(p => ({ p, t: ((p.x - x) * dx + (p.z - z) * dz) / length }))
      .filter(({ p, t }) => t > .005 && t < .995 && Math.hypot(p.x - x - dx * t, p.z - z - dz * t) < .002)
      .sort((a, b) => a.t - b.t);
    return [a, ...intermediate.map(({ t }) => new THREE.Vector2(x + dx * t, z + dz * t))];
  }));
  let faces = THREE.ShapeUtils.triangulateShape(loops[0], loops.slice(1));
  const points = loops.flat();
  for (const point of controls) {
    if (points.some(p => Math.hypot(p.x - point.x, p.y - point.z) < .4)) continue;
    const index = faces.findIndex(face => weightsAt(...face.map(i => points[i]), point.x, point.z)?.every(w => w > .025));
    if (index === -1) continue;
    const tip = points.push(new THREE.Vector2(point.x, point.z)) - 1;
    const [a, b, c] = faces[index];
    faces.splice(index, 1, [a, b, tip], [b, c, tip], [c, a, tip]);
  }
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
