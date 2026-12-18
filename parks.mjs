import * as THREE from 'three';
import Clipper from './vendor/clipper.mjs';
import { landscapeSurface, organicLoop, reliefContours } from './park-landscape.mjs';
import { playgroundEquipment } from './people.mjs';

export const parkPalette = {
  grass: '#9ca97b', planting: '#71865d', tree: '#526d51', relief: '#677d55',
  paving: '#d4d1c4', frame: '#e2dfd4', court: '#c6bdab', step: '#b6b3a7', bench: '#8c694b', table: '#8c694b',
  parkGround: '#93aa78', planterWall: '#bdb7a5', planterSoil: '#5e6650', pond: '#56949a', pondBank: '#a7a97b',
  shrub: '#71865d', playground: '#b88e79',
};
export const parkLabels = { relief: 'Landform contour', planting: 'Manicured planting', tree: 'Tree',
  paving: 'Terraced walk', frame: 'Concrete edging', court: 'Seating court', step: 'Stair tread', bench: 'Bench', table: 'Table', shrub: 'Shoreline planting' };
export const parkDefaults = { parkDensity: 60 };
const units = 1000;
const planRing = ring => ring.map(([x, z]) => ({ X: Math.round(x * units), Y: Math.round(z * units) }));
const ringsOf = part => [part.outer, ...part.holes];
const worldRing = ring => ring.map(({ X, Y }) => [X / units, Y / units]);
const areaOf = part => ringsOf(part).reduce((sum, ring) => sum + Clipper.Clipper.Area(ring), 0) / units ** 2;

function combine(subject, clip, operation) {
  const cutter = new Clipper.Clipper();
  cutter.StrictlySimple = true;
  cutter.AddPaths(subject, Clipper.PolyType.ptSubject, true);
  cutter.AddPaths(clip, Clipper.PolyType.ptClip, true);
  const result = new Clipper.PolyTree();
  cutter.Execute(operation, result, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return Clipper.JS.PolyTreeToExPolygons(result);
}

const intersect = (a, b) => combine(a, b, Clipper.ClipType.ctIntersection);
const difference = (a, b) => combine(a, b, Clipper.ClipType.ctDifference);
const union = a => combine(a, [], Clipper.ClipType.ctUnion).flatMap(ringsOf);

function offset(paths, metres) {
  const engine = new Clipper.ClipperOffset(2, 65);
  engine.AddPaths(paths, Clipper.JoinType.jtRound, Clipper.EndType.etClosedPolygon);
  const result = [];
  engine.Execute(result, metres * units);
  return result;
}

function layoutAxis(cells) {
  const corners = cells.flatMap(cell => cell.rings[0]);
  const center = corners.reduce(([x, z], point) => [x + point[0] / corners.length, z + point[1] / corners.length], [0, 0]);
  let xx = 0, xz = 0, zz = 0;
  for (const [x, z] of corners) {
    const dx = x - center[0], dz = z - center[1];
    xx += dx * dx;
    xz += dx * dz;
    zz += dz * dz;
  }
  const turn = Math.atan2(2 * xz, xx - zz) / 2, cos = Math.cos(turn), sin = Math.sin(turn);
  const local = ([x, z]) => [(x - center[0]) * cos + (z - center[1]) * sin, (z - center[1]) * cos - (x - center[0]) * sin];
  const world = (u, v) => [center[0] + u * cos - v * sin, center[1] + u * sin + v * cos];
  return { local, world, turn };
}

function closeParcels(a, b, reach = 7) {
  const [x0, z0, x1, z1] = a.box, [u0, v0, u1, v1] = b.box;
  if (x0 - u1 > reach || u0 - x1 > reach || z0 - v1 > reach || v0 - z1 > reach) return false;
  function near(first, second) {
    return first.some(([x, z]) => second.some(([a, b], i) => {
      const [endX, endZ] = second[(i + 1) % second.length];
      const dx = endX - a, dz = endZ - b;
      const t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1)));
      return (x - a - dx * t) ** 2 + (z - b - dz * t) ** 2 <= reach ** 2;
    }));
  }
  return near(a.rings[0], b.rings[0]) || near(b.rings[0], a.rings[0]);
}

export function landscapeGroups(cells) {
  const pending = new Set(cells);
  const groups = new Map();
  while (pending.size) {
    const neighbors = [pending.values().next().value];
    pending.delete(neighbors[0]);
    for (const cell of neighbors) for (const other of pending) {
      if (!closeParcels(cell, other)) continue;
      pending.delete(other);
      neighbors.push(other);
    }
    const key = neighbors.map(cell => cell.id).sort().join(':');
    const group = { key, count: neighbors.length, axis: layoutAxis(neighbors), boundary: union(neighbors.flatMap(cell => cell.paths)) };
    for (const cell of neighbors) groups.set(cell.id, group);
  }
  return groups;
}

function randomSequence(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function circle(x, z, radius, count = 12) {
  return Array.from({ length: count }, (_, index) => {
    const angle = index / count * Math.PI * 2;
    return [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius];
  });
}

export function parkFeatureRing({ kind, x, z, radius, turn }) {
  if (kind !== 'bench') return circle(x, z, radius);
  const c = Math.cos(turn), s = Math.sin(turn);
  return [[-radius, -.24], [radius, -.24], [radius, .24], [-radius, .24]]
    .map(([a, b]) => [x + c * a - s * b, z + s * a + c * b]);
}

function promenade(cell, axis) {
  const border = cell.rings.map(ring => ring.map(axis.local));
  const values = border[0].map(([u]) => u), start = Math.min(...values), end = Math.max(...values);
  if (end - start < 6) return [];
  const count = Math.max(5, Math.ceil((end - start) / 2.4));
  const runs = [[]];
  for (let i = 0; i <= count; i++) {
    const u = start + .12 + (end - start - .24) * i / count;
    const crosses = border.flatMap(ring => ring.flatMap(([a, v], j) => {
      const [b, w] = ring[(j + 1) % ring.length];
      return (a > u) === (b > u) ? [] : [v + (w - v) * (u - a) / (b - a)];
    })).sort((a, b) => a - b);
    const spans = crosses.filter((_, j) => j % 2 === 0).map((a, j) => [a, crosses[j * 2 + 1]])
      .filter(([a, b]) => b - a > 1.9);
    const previous = runs.at(-1).at(-1);
    const wish = .9 * Math.sin(u / 11);
    spans.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])
      + .45 * (Math.abs((a[0] + a[1]) / 2 - (previous?.v ?? wish)) - Math.abs((b[0] + b[1]) / 2 - (previous?.v ?? wish))));
    if (!spans.length) {
      if (previous) runs.push([]);
      continue;
    }
    const [lo, hi] = spans[0], width = Math.min(3.4, Math.max(1.6, (hi - lo) * .29));
    const v = Math.max(lo + width * .58, Math.min(hi - width * .58, wish));
    const [x, z] = axis.world(u, v);
    if (previous && !cell.inCell((previous.x + x) / 2, (previous.z + z) / 2)) runs.push([]);
    runs.at(-1).push({ x, z, v, width });
  }
  const points = runs.sort((a, b) => b.length - a.length)[0];
  if (points.length < 3) return [];
  points.push(accessPoint(points.at(-1), points.at(-2)));
  points.unshift(accessPoint(points[0], points[1]));
  return points;

  function accessPoint(end, prior) {
    const length = Math.hypot(end.x - prior.x, end.z - prior.z) || 1;
    const dx = (end.x - prior.x) / length, dz = (end.z - prior.z) / length;
    const at = distance => ({ x: end.x + distance * dx, z: end.z + distance * dz, width: end.width });
    let last = 0;
    for (let distance = .45; distance <= 8; distance += .45) {
      const point = at(distance);
      if (!cell.inCell(point.x, point.z)) return at(distance);
      last = distance;
    }
    return at(last);
  }
}

function across(points, i) {
  const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
  const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return [(b.z - a.z) / length, (a.x - b.x) / length];
}

function edgePoints(point, normal) {
  return [-1, 1].map(side => [point.x + normal[0] * point.width * side / 2, point.z + normal[1] * point.width * side / 2]);
}

export function generatePark(cell, config, seed, terrain, context, group = landscapeGroups([cell]).get(cell.id)) {
  const random = randomSequence(seed);
  const elevation = (x, z) => context.sample(x, z, cell.y);
  const finishes = [], structures = [], steps = [], features = [];
  const points = promenade(cell, group.axis);
  const sides = points.map((point, i) => edgePoints(point, across(points, i)));
  const walkPlan = sides.length ? planRing([...sides.map(pair => pair[0]), ...sides.map(pair => pair[1]).reverse()]) : [];
  const walks = walkPlan.length ? intersect(cell.paths, [walkPlan]) : [];
  const pavements = walks.flatMap(ringsOf), courts = [];
  let journeyEvent, pond, play;
  if (config.journeyLandscape === 'pond') {
    pond = parkPond(cell, points, pavements, elevation, context);
    if (pond) {
      journeyEvent = pond.stop;
      const opening = [planRing(pond.bank)];
      addFinish('pondBank', difference(opening, [planRing(pond.water)]));
      addFinish('pond', [{ outer: planRing(pond.water), holes: [] }]);
      structures.push({ ...landscapeSurface([pond.bank, pond.water], (x, z) => Math.max(pond.level - .035, elevation(x, z) + .06),
        'pondBank', 1), renderRole: 'planting' });
      structures.push({ ...landscapeSurface([pond.water], () => pond.level, 'pond', 1), renderRole: 'water' });
      for (const [x, z] of pond.bank.filter(() => random() < .28)) {
        features.push({ kind: 'shrub', x, z, radius: .28 + random() * .38, turn: random() * Math.PI });
      }
    }
  } else if (config.journeyLandscape === 'reading') {
    const seat = points.slice(2, -2).flatMap((point, i) => {
      const [nx, nz] = across(points, i + 2);
      return [-1, 1].map(side => {
        const heading = Math.atan2(-nz * side, -nx * side);
        const x = point.x + nx * side * (point.width / 2 + 1.35);
        const z = point.z + nz * side * (point.width / 2 + 1.35);
        return { x, z, heading, clear: circle(x, z, 2.05).every(p => cell.inCell(...p)) };
      });
    }).filter(point => point.clear).sort((a, b) => Math.hypot(a.x - cell.center.x, a.z - cell.center.z)
      - Math.hypot(b.x - cell.center.x, b.z - cell.center.z))[0];
    if (seat) {
      const { x, z, heading } = seat;
      courts.push(...difference([planRing(organicLoop(x, z, 2.05, 1.15, heading))], pavements));
      features.push({ kind: 'bench', x, z, radius: .81, turn: heading + Math.PI / 2 });
      journeyEvent = { x, z, y: elevation(x, z), heading, setting: 'reading-bench' };
    }
  } else if (config.journeyLandscape === 'playground') {
    const radius = 4.5;
    const candidates = [cell.center, ...points].flatMap(point => [
      point,
      ...[-5, 5].map(offset => ({
        x: point.x - Math.sin(group.axis.turn) * offset,
        z: point.z + Math.cos(group.axis.turn) * offset,
      })),
    ]).flatMap(({ x, z }) => {
      const ring = circle(x, z, radius, 24);
      const heights = ring.map(([px, pz]) => elevation(px, pz));
      const y = Math.max(elevation(x, z), ...heights) + .06;
      const clear = ring.every(([px, pz]) => cell.inCell(px, pz) && context.decksAt(px, pz)
        .every(deck => deck.y <= y || deck.bottom >= y + 2.6));
      const relief = y - Math.min(...heights);
      if (!clear || relief > .64) return [];
      return [{ x, z, y, ring, score: relief * 16 + Math.hypot(x - cell.center.x, z - cell.center.z) }];
    });
    play = candidates.sort((a, b) => a.score - b.score)[0];
    if (play) {
      const heading = group.axis.turn;
      journeyEvent = { x: play.x, y: play.y, z: play.z, heading, setting: 'park-playground' };
      addFinish('playground', [{ outer: planRing(play.ring), holes: [] }]);
      structures.push({ ...landscapeSurface([play.ring], () => play.y, 'playground'), renderRole: 'paving' });
    }
  }
  for (let i = 2; i < points.length - 2; i += 6) {
    const point = points[i], normal = across(points, i), side = i % 4 ? -1 : 1;
    const x = point.x + normal[0] * (point.width / 2 + .65) * side;
    const z = point.z + normal[1] * (point.width / 2 + .65) * side;
    if (pond && Math.hypot(x - pond.x, z - pond.z) < pond.radius + 3.5) continue;
    if (journeyEvent && !pond && Math.hypot(x - journeyEvent.x, z - journeyEvent.z) < (play ? 6 : 3.9)) continue;
    const reach = cell.area > 500 ? 2.55 : 1.9;
    const inset = intersect(cell.paths, [planRing(circle(x, z, reach))]);
    if (!inset.some(part => areaOf(part) >= 5)) continue;
    const pocket = difference(inset.flatMap(ringsOf), pavements);
    if (!pocket.length) continue;
    courts.push(...pocket);
    addFurniture({ kind: 'bench', x: x + normal[0] * .82 * side, z: z + normal[1] * .82 * side, radius: .93, turn: group.axis.turn });
    if (reach > 2) addFurniture({ kind: 'table', x: x + normal[0] * .46 * side + normal[1] * 1.1,
      z: z + normal[1] * .46 * side - normal[0] * 1.1, radius: .57, turn: group.axis.turn });
  }
  const planted = difference(intersect(cell.paths, offset(group.boundary, -.38)).flatMap(ringsOf),
    [...pavements, ...courts.flatMap(ringsOf), ...(pond ? [planRing(pond.bank)] : []), ...(play ? [planRing(play.ring)] : [])]);
  const edging = [], beds = [];
  for (const part of planted) {
    if (areaOf(part) < 6) continue;
    const outline = ringsOf(part);
    const interior = intersect(outline, offset(offset(outline, -.61), .27));
    if (!interior.length) continue;
    const inner = interior.flatMap(ringsOf);
    edging.push(...difference(outline, inner));
    beds.push(...interior);
  }
  const walk = points.map(point => ({ ...point, y: elevation(point.x, point.z) + .04 }));
  addFinish('paving', walks);
  addFinish('court', courts);
  addFinish('planting', beds);
  addFinish('frame', edging);
  for (const { rings } of finishes.filter(part => part.kind === 'frame')) {
    structures.push(landscapeSurface(rings, (x, z) => elevation(x, z) + .13, 'frame', 2.5));
  }
  const stepEdges = new Map();
  for (let i = 0; i < walk.length - 1; i++) {
    const a = walk[i], b = walk[i + 1], rise = Math.abs(b.y - a.y), length = Math.hypot(b.x - a.x, b.z - a.z);
    if (rise < .27 || rise / length < .14) continue;
    const count = Math.min(Math.floor(length / .29), Math.ceil(rise / .17), 9);
    if (count < 2) continue;
    for (let step = 0; step < count; step++) {
      const [left, right] = [step / count, (step + 1) / count].map(t => sides[i].map(([x, z], j) =>
        [x + (sides[i + 1][j][0] - x) * t, z + (sides[i + 1][j][1] - z) * t]));
      const strip = intersect(pavements, [planRing([left[0], right[0], right[1], left[1]])]);
      const y = a.y + (b.y - a.y) * (step + .5) / count + .07;
      for (const part of strip) {
        if (areaOf(part) <= .00001) continue;
        const rings = ringsOf(part).map(worldRing);
        steps.push(landscapeSurface(rings, () => y, 'step'));
        finishes.push({ kind: 'step', rings });
        for (const ring of rings) for (const [index, a] of ring.entries()) {
          const b = ring[(index + 1) % ring.length];
          const key = [a.join(','), b.join(',')].sort().join('/');
          const edge = stepEdges.get(key);
          if (edge) edge.levels.push(y);
          else stepEdges.set(key, { a, b, levels: [y] });
        }
      }
    }
  }
  const risers = { kind: 'step', positions: [], indices: [] };
  for (const { a, b, levels } of stepEdges.values()) {
    const top = Math.max(...levels);
    const [floorA, floorB] = levels.length > 1 ? [Math.min(...levels), Math.min(...levels)]
      : [a, b].map(([x, z]) => Math.min(top, elevation(x, z) - .21));
    if (top - Math.min(floorA, floorB) < .001) continue;
    const offset = risers.positions.length / 3;
    risers.positions.push(a[0], floorA, a[1], b[0], floorB, b[1], b[0], top, b[1], a[0], top, a[1]);
    risers.indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
  }
  if (risers.indices.length) structures.push(risers);
  const plantedPaths = beds.flatMap(ringsOf);
  // Keep a continuous surface beneath cut edges and underpasses in the imported terrain.
  const cover = landscapeSurface(cell.rings, (x, z) => elevation(x, z) - .19, 'parkGround', 1.8);
  cover.renderRole = 'parkGround';
  cover.noShadow = true;
  structures.push(cover);
  const planters = pond || play ? { structures: [], features: [], finishes: [] } : retainingPlanters(cell, context, elevation, pavements, seed);
  structures.push(...planters.structures);
  features.push(...planters.features);
  finishes.push(...planters.finishes);
  const treeSpacing = 9 - config.parkDensity * .038;
  const [left, near, right, far] = cell.box;
  const grove = () => ({ x:left+random()*(right-left), z:near+random()*(far-near) });
  const clusters = Array.from({length:12},grove).filter(({x,z})=>contains(plantedPaths,[x,z])).slice(0,5);
  const trees = [];
  const count = Math.ceil(beds.reduce((sum, bed)=>sum+areaOf(bed),0)/treeSpacing**2);
  for (let attempt=0; attempt<count*34 && trees.length<count; attempt++) {
    const anchor = clusters.length && attempt%3 !== 0 ? clusters[attempt%clusters.length] : null;
    const angle = random()*2*Math.PI, distance = Math.sqrt(random())*treeSpacing*1.55;
    const {x,z} = anchor ? { x:anchor.x+Math.cos(angle)*distance, z:anchor.z+Math.sin(angle)*distance } : grove();
    const radius = 1.35+.81*random();
    if (trees.some(other=>Math.hypot(other.x-x,other.z-z) < other.radius+radius+treeSpacing*.26)) continue;
    if (!circle(x,z,radius).every(point=>contains(plantedPaths,point))) continue;
    const base = elevation(x,z);
    if (context.decksAt(x,z).some(deck=>deck.bottom < base+radius*2.9 && deck.y > base)) continue;
    trees.push({ kind:'tree', x,z,radius,turn:angle });
  }
  features.push(...trees);
  return { id: cell.id, cell, group: group.key, joined: group.count > 1, surface: terrain.surface, journeyEvent,
    contours: reliefContours(terrain, elevation), elevation, features, finishes, structures, steps,
    walk: walk.filter(point => cell.inCell(point.x, point.z)) };

  function addFinish(kind, parts) {
    for (const part of parts) finishes.push({ kind, rings: ringsOf(part).map(worldRing) });
  }
  function addFurniture(item) {
    if (parkFeatureRing(item).every(point => contains(courts.flatMap(ringsOf), point))) features.push(item);
  }
}

function parkPond(cell, walk, pavements, elevation, context) {
  function pondAt(x, z, radius, heading, turn) {
    const bank = organicLoop(x, z, radius + .85, 1.32, turn, .23);
    if (!bank.every(p => cell.inCell(...p)) || intersect([planRing(bank)], pavements).length) return null;
    const water = organicLoop(x, z, radius, 1.29, turn, .23);
    const heights = [[x, z], ...water].map(p => elevation(...p));
    const level = Math.max(...heights) + .07, relief = level - Math.min(...heights);
    const reach = radius + .9;
    const sx = x - Math.cos(heading) * reach, sz = z - Math.sin(heading) * reach;
    const sy = elevation(sx, sz) + .08;
    const obstructed = (x, y, z) => context.decksAt(x, z).some(deck => deck.y > y && deck.bottom < y + 2.1);
    if (!cell.inCell(sx, sz) || obstructed(x, level, z) || obstructed(sx, sy, sz)) return null;
    return { x, z, radius, bank, water, level, relief,
      score: relief * 12 + Math.hypot(x - cell.center.x, z - cell.center.z) - radius,
      stop: { x: sx, y: sy, z: sz, heading, setting: 'park-pond', water: { reach, rise: level - sy, radius } } };
  }
  const options = [];
  for (const [i, point] of walk.entries()) {
    if (i < 2 || i >= walk.length - 2) continue;
    const [nx, nz] = across(walk, i);
    for (const radius of [5.6, 4.1]) for (const side of [-1, 1]) {
      const heading = Math.atan2(nz * side, nx * side);
      const reach = point.width / 2 + radius + 1.35;
      const option = pondAt(point.x + nx * side * reach, point.z + nz * side * reach, radius, heading, heading + Math.PI / 2);
      if (option) options.push(option);
    }
  }
  options.sort((a, b) => a.score - b.score);
  const original = options[0];
  if (!original) return null;
  const targetX = original.x + 7;
  const right = options.filter(option => option.x > original.x + 2);
  for (let dx = -4; dx <= 3; dx++) for (let dz = -8; dz <= 8; dz++) {
    const x = targetX + dx, z = original.z + dz;
    const run = p => Math.hypot(p.x - x, p.z - z);
    const near = walk.reduce((best, point) => run(point) < run(best) ? point : best, walk[0]);
    const heading = Math.atan2(z - near.z, x - near.x);
    if (run(near) > original.radius + 5) continue;
    const candidate = pondAt(x, z, original.radius, heading, original.stop.heading + Math.PI / 2);
    if (candidate && candidate.relief <= original.relief + .65) right.push(candidate);
  }
  const preference = option => 1.8 * Math.abs(option.x - targetX) + .52 * Math.abs(option.z - original.z)
    + .17 * (option.score - original.score);
  const fartherRight = right.filter(option => option.x >= targetX - 2);
  return (fartherRight.length ? fartherRight : right).sort((a, b) => preference(a) - preference(b))[0] ?? original;
}

function retainingPlanters(cell, context, elevation, walk, seed) {
  const wall = { kind: 'planterWall', renderRole: 'planterWall', positions: [], indices: [] };
  const soil = { kind: 'planterSoil', renderRole: 'planterSoil', positions: [], indices: [] };
  const finishes = [], features = [];
  const random = randomSequence(seed ^ 0x7de35a);
  const ring = cell.rings[0];
  const orientation = Math.sign(Clipper.Clipper.Area(planRing(ring)));
  for (const [i, a] of ring.entries()) {
    const b = ring[(i+1)%ring.length], length = Math.hypot(b[0]-a[0],b[1]-a[1]);
    if (length < 2.8) continue;
    const dx = (b[0]-a[0])/length, dz = (b[1]-a[1])/length;
    const normal = [-dz*orientation, dx*orientation];
    const point = (s,t) => [a[0]+dx*s+normal[0]*t,a[1]+dz*s+normal[1]*t];
    const count = Math.max(1, Math.round(length / 2.62));
    const profile = distance => {
      const foot = elevation(...point(distance,.46));
      const bank = Math.max(...[-.35,-.85,-1.5].map(t => elevation(...point(distance,t))));
      const decks = [-.32,-.85,-1.5].flatMap(t => context.decksAt(...point(distance,t)));
      const high = Math.max(bank, ...decks.map(deck => deck.y));
      return { foot, bank, high };
    };
    const deckCeiling = (distance, inset, width, min) => Math.min(Infinity,...[0,.5,1].flatMap(t =>
      context.decksAt(...point(distance,inset+width*t)).filter(deck => deck.y > min+.20).map(deck => deck.bottom-.08)));
    function station(distance) {
      const { foot, high } = profile(distance);
      // Follow the inside edge of the deck in short runs where its actual curve crosses the parcel chord.
      let inset = .025;
      for (let probe=.035; probe<=1.5; probe+=.12) {
        if (deckCeiling(distance,probe,0,foot+.25) >= high-.07) break;
        inset = probe+.17;
      }
      const low = elevation(...point(distance,inset+.42))-.22;
      const top = Math.min(high-.08,deckCeiling(distance,inset,.34,low));
      return { distance,inset,low,top };
    }
    const between = (a,b,t) => a+(b-a)*t;
    for (let j=0; j<count; j++) {
      const start = j * length / count, end = (j+1) * length / count, middle = (start+end)/2;
      const { foot, bank, high } = profile(middle);
      if (bank-foot < 1.05 || high-foot < 1.65) continue;
      const samples = Math.ceil((end-start)/.39);
      const edge = Array.from({length:samples+1},(_,i)=>station(between(start,end,i/samples)));
      const along = (p,t) => point(p.distance,p.inset+t);
      const outline = (line,back,front) => [...line.map(p=>along(p,back)), ...line.map(p=>along(p,front)).reverse()];
      if (edge.some(p=>p.top-p.low<.43)) continue;
      for (const [index,a] of edge.slice(0,-1).entries()) {
        const b=edge[index+1];
        const top = Math.min(a.top,b.top,deckCeiling((a.distance+b.distance)/2,(a.inset+b.inset)/2,.34,Math.min(a.low,b.low)));
        if (top <= Math.max(a.low,b.low)+.08) continue;
        prism(wall,outline([a,b],0,.34),[a.low,b.low],[top,top]);
      }
      finishes.push({ kind:'planterWall', rings:[outline(edge,0,.34)] });
      const pots = Array.from({length:samples+1},(_,i)=>station(between(start+.095,end-.095,i/samples)));
      const pot = outline(pots,.28,.86);
      if (!pot.every(p => cell.inCell(...p)) || intersect([planRing(pot)], walk).some(part => areaOf(part) > .015)) continue;
      const stacks = Math.min(6, Math.max(1, Math.floor((high-foot) / 1.05)));
      for (let row=0; row<stacks; row++) {
        const fraction = (row+1)/(stacks+1);
        const rim = p => between(p.low,p.top,fraction)+.10;
        for (const [index,a] of pots.slice(0,-1).entries()) {
          const b=pots[index+1];
          const limit = deckCeiling((a.distance+b.distance)/2,(a.inset+b.inset)/2,.86,Math.min(a.low,b.low));
          const levels = [a,b].map(p=>Math.min(rim(p),limit,deckCeiling(p.distance,p.inset,.86,p.low)));
          if (Math.min(...levels) <= Math.max(a.low,b.low)+.34) continue;
          prism(wall,outline([a,b],.28,.86),levels.map(y=>y-.34),levels);
          prism(soil,outline([a,b],.33,.76),levels.map(y=>y-.017),levels.map(y=>y+.014));
        }
        for (const location of [.17, .37, .59, .82]) {
          const t = location + (random() - .5) * .065;
          const p = station(between(start,end,t));
          const [x,z] = along(p,.58 + (random() - .5) * .08);
          const ceiling = deckCeiling(p.distance,p.inset,1.22,p.low);
          const y = Math.min(rim(p),ceiling)+.018;
          if (y < p.low+.35 || ceiling-y < .22) continue;
          features.push({ kind: 'trailPlant', x, z, y, normal,
            height: Math.max(.16,Math.min(.82,ceiling-y-.31,(high-foot)/(stacks+1)*(.76+random()*.35))), drop:.34+random()*.53,
            seed: Math.floor(random()*0x100000000), flowers: random() > .26 && ceiling-y > .54 });
        }
      }
    }
  }
  return { finishes, features, structures: [wall,soil].filter(mesh=>mesh.indices.length) };

  function prism(mesh, loop, bottom, top) {
    const first = mesh.positions.length/3;
    for (const levels of [bottom,top]) for (const [i,[x,z]] of loop.entries()) mesh.positions.push(x,levels[i===0 || i===3 ? 0 : 1],z);
    mesh.indices.push(...[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7].map(i=>first+i));
  }
}

function contains(paths, [x, z]) {
  const p = { X: Math.round(x * units), Y: Math.round(z * units) };
  return paths.reduce((inside, ring) => Clipper.Clipper.PointInPolygon(p, ring) ? !inside : inside, false);
}

export function addParkObjects(parent, parks) {
  const primitives = {
    trunk: () => new THREE.CylinderGeometry(.5, .5, 1, 7),
    foliage: () => new THREE.SphereGeometry(.5, 8, 5),
    timber: () => new THREE.BoxGeometry(1, 1, 1),
    table: () => new THREE.CylinderGeometry(.5, .5, 1, 12),
    parasol: () => new THREE.CylinderGeometry(.12, .5, 1, 8),
  };
  const groups = new Map();
  const planters = [];
  for (const park of parks) {
    const play = park.journeyEvent;
    if (play?.setting !== 'park-playground') continue;
    const equipment = new THREE.Group();
    playgroundEquipment(equipment);
    equipment.position.set(play.x, play.y, play.z);
    equipment.rotation.y = -play.heading;
    equipment.scale.set(.73, 1, .73);
    equipment.userData.journeyPlayground = park.id;
    equipment.traverse(item => {
      if (item.isMesh) { item.castShadow = true; item.receiveShadow = true; }
    });
    parent.add(equipment);
  }
  function plant(shape, color, x, y, z, width, height, depth, turn = 0) {
    const key = shape + color;
    if (!groups.has(key)) groups.set(key, { shape, color, transforms: [] });
    const part = new THREE.Object3D();
    part.position.set(x, y, z);
    part.scale.set(width, height, depth);
    part.rotation.y = -turn;
    part.updateMatrix();
    groups.get(key).transforms.push(part.matrix);
  }
  for (const park of parks) for (const feature of park.features) {
    const { x, z, radius, kind, turn } = feature;
    if (kind === 'trailPlant') { planters.push(feature); continue; }
    const grade = park.elevation(x, z);
    if (kind === 'tree') {
      plant('trunk', '#625344', x, grade + radius * .72, z, .19, radius * 1.44, .19);
      plant('foliage', parkPalette.tree, x, grade + radius * 1.95, z, radius * 1.82, radius * 2.14, radius * 1.66);
    } else if (kind === 'shrub') {
      plant('foliage', parkPalette.planting, x, grade + radius * .40, z, radius * 1.9, radius * .94, radius * 1.52, turn);
    } else if (kind === 'bench') {
      plant('timber', parkPalette.frame, x, grade + .20, z, radius * 1.42, .40, .31, turn);
      plant('timber', parkPalette.bench, x, grade + .45, z, radius * 2, .10, .48, turn);
    } else if (kind === 'table') {
      plant('table', '#746a57', x, grade + .36, z, .17, .72, .17);
      plant('table', parkPalette.table, x, grade + .74, z, radius * 2, .075, radius * 2);
      for (const side of [-1, 1]) {
        const px = x + Math.cos(turn) * side * .77, pz = z + Math.sin(turn) * side * .77;
        plant('timber', parkPalette.bench, px, park.elevation(px, pz) + .23, pz, .33, .46, .33, turn);
      }
    } else if (kind === 'patioTable') {
      plant('table', '#657777', x, grade + .36, z, .17, .72, .17);
      plant('table', parkPalette.table, x, grade + .74, z, radius * 2, .075, radius * 2);
      for (let i = 0; i < 4; i++) {
        const angle = turn + i * Math.PI / 2;
        const dx = Math.cos(angle), dz = Math.sin(angle);
        const px = x + dx * .97, pz = z + dz * .97;
        const floor = park.elevation(px, pz);
        plant('timber', '#657777', px, floor + .22, pz, .34, .44, .34, angle);
        plant('timber', parkPalette.bench, px, floor + .45, pz, .50, .09, .50, angle);
        plant('timber', parkPalette.bench, px + dx * .22, floor + .68, pz + dz * .22, .08, .41, .50, angle);
      }
      if (feature.shade) {
        plant('trunk', '#657777', x, grade + 1.32, z, .095, 2.64, .095);
        plant('parasol', '#e6c99c', x, grade + 2.63, z, 3.2, .46, 3.2, turn);
      }
    }
  }
  for (const { shape, color, transforms } of groups.values()) {
    const mesh = new THREE.InstancedMesh(primitives[shape](), new THREE.MeshLambertMaterial({ color, flatShading: true }), transforms.length);
    transforms.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
    mesh.userData = { studyGeometry: true, studyMaterial: true, renderRole: shape === 'foliage' ? 'planting' : 'detail' };
    parent.add(mesh);
  }
  if (planters.length) addPlanterPlanting(parent, planters);
}

function addPlanterPlanting(parent, planters) {
  const up = new THREE.Vector3(0, 1, 0), front = new THREE.Vector3(0, 0, 1);
  const basis = new THREE.Matrix4();
  const geometries = {
    'Plant stems': new THREE.CylinderGeometry(.36, .5, 1, 5).translate(0, .5, 0),
    'Upright leaves': foldedLeaf(.39, .69),
    'Trailing leaves': foldedLeaf(.48, .63),
    'Tulip blooms': tulipCup(),
    'Trailing blossoms': fivePetalFlower(),
  };
  const groups = new Map(Object.keys(geometries).map(name => [name, []]));
  const stems = ['#708951', '#526c44', '#4e763e'];
  const blades = ['#6d9a55', '#8ab66c', '#4f8351', '#466c49', '#93b578'];
  const vines = ['#d1df7e', '#9fbe66', '#7c9d57', '#583f60', '#557744', '#b6d270'];
  const tulips = ['#ff7663', '#fa8e86', '#f36369', '#f5876c', '#fa9889'];
  const blossoms = ['#e49ab9', '#d66da8', '#c06b9b', '#edb0c5', '#976086'];

  for (const { x, y, z, normal, height, drop, seed, flowers } of planters) {
    const random = randomSequence(seed);
    const pick = palette => palette[Math.floor(random() * palette.length)];
    const [nx, nz] = normal;
    const outward = new THREE.Vector3(nx, 0, nz);
    const at = (across, up, out) => new THREE.Vector3(x + nz*across + nx*out, y + up, z - nx*across + nz*out);
    const root = at(0, 0, 0), stem = pick(stems);
    const stalk = at((random()-.5)*.23, height, .05 + random()*.11);
    if (flowers) {
      segment(root, stalk, .019, stem);
      const size = .20 + random()*.102;
      const rotation = new THREE.Quaternion().setFromUnitVectors(up, stalk.clone().sub(root).normalize());
      add('Tulip blooms', pick(tulips), stalk, rotation, size, size*1.35, size);
    }
    for (const side of [-1, 1, 0]) {
      const leafBase = at(side*.035, height*(.055 + random()*.34), .022);
      const tip = at(side*(.15 + random()*.17), height*(.62 + random()*.41), .10 + random()*.23);
      leaf('Upright leaves', leafBase, tip, .13 + random()*.087, pick(blades), outward, (random()-.5)*.78);
    }

    if (!drop) continue;
    // Start each vine inside the soil and ease it over the rim before the cascade drops.
    for (const side of [-1, 1]) {
      const length = drop*(.68 + random()*.43);
      const reach = .39 + random()*.19;
      const sweep = side*(.12 + random()*.14);
      const grow = t => at(side*.055 + sweep*t, Math.sin(Math.PI*t)*.112 - length*t*t, reach*(1-(1-t)**2));
      let previous = grow(0);
      for (let j = 1; j <= 4; j++) {
        const t = j/4, p = grow(t), sign = (j % 2 ? -1 : 1)*side;
        segment(previous, p, .012, stem);
        const end = at(side*.055 + sweep*t + sign*(.09 + random()*.10), p.y-y-.105-random()*.13, reach*(1-(1-t)**2)+.05);
        leaf('Trailing leaves', p, end, .155 + random()*.11, pick(vines), outward, (random()-.5)*1.2);
        if (j < 4 && random() < .38) {
          const direction = outward.clone().add(new THREE.Vector3((random()-.5)*.58, .38 + random()*.58, 0)).normalize();
          const rotation = new THREE.Quaternion().setFromUnitVectors(front, direction);
          const size = .135 + random()*.102;
          add('Trailing blossoms', pick(blossoms), p.clone().addScaledVector(outward,.055), rotation, size, size, size);
        }
        previous = p;
      }
    }
  }

  for (const [name, instances] of groups) {
    if (!instances.length) { geometries[name].dispose(); continue; }
    const geometry = geometries[name];
    const material = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide,
      flatShading: true, vertexColors: geometry.hasAttribute('color') });
    material.userData.keepStudyColor = true;
    const mesh = new THREE.InstancedMesh(geometry, material, instances.length);
    mesh.name = name;
    instances.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i,matrix);
      mesh.setColorAt(i,new THREE.Color(color));
    });
    mesh.userData = { studyGeometry: true, studyMaterial: true, renderRole: 'planting' };
    parent.add(mesh);
  }

  function add(name, color, position, rotation, x, y, z) {
    const matrix = new THREE.Matrix4().compose(position, rotation, new THREE.Vector3(x,y,z));
    groups.get(name).push({ matrix, color });
  }
  function segment(start, end, width, color) {
    const axis = end.clone().sub(start), length = axis.length();
    const rotation = new THREE.Quaternion().setFromUnitVectors(up, axis.divideScalar(length));
    add('Plant stems', color, start, rotation, width, length, width);
  }
  function leaf(shape, start, end, width, color, facing, roll) {
    const axis = end.clone().sub(start), length = axis.length();
    const y = axis.divideScalar(length), x = y.clone().cross(facing).normalize(), z = x.clone().cross(y);
    const rotation = new THREE.Quaternion().setFromRotationMatrix(basis.makeBasis(x,y,z));
    rotation.multiply(new THREE.Quaternion().setFromAxisAngle(up,roll));
    add(shape,color,start,rotation,width,length,width);
  }
}

function foldedLeaf(shoulder, taper) {
  return plantGeometry([[0,0,0],[-.50,shoulder,0],[0,.51,.21],[.50,shoulder,.02],[-.27,taper,.04],[.27,taper,.06],[0,1,.16]],
    [0,2,1,0,3,2,1,2,4,2,6,4,2,5,6,2,3,5], [.67,.72,1,.94,.81,.94,1]);
}

function tulipCup() {
  const positions = [], tones = [], indices = [], segments = 8;
  const profile = [[.25,0,.78],[.46,.24,.98],[.49,.59,1],[.38,.89,1],[.23,.83,.57],[.16,.49,.42]];
  for (const [ring,[r,y,tone]] of profile.entries()) for (let i=0; i<segments; i++) {
    const turn = i/segments*Math.PI*2;
    positions.push([Math.cos(turn)*r, y + (ring>=3 && i%2===0 ? .11 : 0), Math.sin(turn)*r]);
    tones.push(tone*(i%2 ? .91 : 1));
    if (ring === 0) continue;
    const a = (ring-1)*segments+i, b = (ring-1)*segments+(i+1)%segments;
    indices.push(a,b,a+segments,b,b+segments,a+segments);
  }
  for (const ring of [0,profile.length-1]) for (let i=1; i<segments-1; i++) {
    const a = ring*segments;
    indices.push(a,a+i+1,a+i);
  }
  return plantGeometry(positions, indices, tones);
}

function fivePetalFlower() {
  const positions = [[0,0,.13]], tones = [.71], indices = [];
  const segments = 20;
  for (let i=0; i<segments; i++) {
    const angle = i/segments*Math.PI*2, r = [.30,.49,.55,.49][i%4];
    positions.push([Math.cos(angle)*r, Math.sin(angle)*r, i%2*.032]);
    tones.push(i%4 === 2 ? 1 : .85);
    indices.push(0,i+1,(i+1)%segments+1);
  }
  return plantGeometry(positions, indices, tones);
}

function plantGeometry(points, faces, light) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(),3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(light.flatMap(tone => [tone,tone,tone]),3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}
