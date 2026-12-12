import * as THREE from 'three';
import Clipper from './vendor/clipper.mjs';
import { landscapeSurface, reliefContours } from './park-landscape.mjs';

export const parkPalette = {
  grass: '#9ca97b', planting: '#71865d', tree: '#526d51', relief: '#677d55',
  paving: '#d4d1c4', frame: '#e2dfd4', court: '#c6bdab', step: '#b6b3a7', bench: '#8c694b', table: '#8c694b',
  parkGround: '#93aa78', planterWall: '#bdb7a5', planterSoil: '#5e6650',
};
export const parkLabels = { relief: 'Landform contour', planting: 'Manicured planting', tree: 'Tree',
  paving: 'Terraced walk', frame: 'Concrete edging', court: 'Seating court', step: 'Stair tread', bench: 'Bench', table: 'Table' };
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
  for (let i = 2; i < points.length - 2; i += 6) {
    const point = points[i], normal = across(points, i), side = i % 4 ? -1 : 1;
    const x = point.x + normal[0] * (point.width / 2 + .65) * side;
    const z = point.z + normal[1] * (point.width / 2 + .65) * side;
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
  const planted = difference(intersect(cell.paths, offset(group.boundary, -.38)).flatMap(ringsOf), [...pavements, ...courts.flatMap(ringsOf)]);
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
        if (areaOf(part) < .12) continue;
        const rings = ringsOf(part).map(worldRing);
        steps.push(landscapeSurface(rings, () => y, 'step'));
        finishes.push({ kind: 'step', rings });
      }
      if (step > 0 && left.every(([x, z]) => cell.inCell(x, z))) structures.push(riser(left, y - (b.y - a.y) / count, y));
    }
  }
  const plantedPaths = beds.flatMap(ringsOf);
  // Keep a continuous surface beneath cut edges and underpasses in the imported terrain.
  const cover = landscapeSurface(cell.rings, (x, z) => elevation(x, z) - .19, 'parkGround', 1.8);
  cover.renderRole = 'parkGround';
  cover.noShadow = true;
  structures.push(cover);
  const planters = retainingPlanters(cell, context, elevation, pavements);
  structures.push(...planters.structures);
  features.push(...planters.features);
  finishes.push(...planters.finishes);
  const treeSpacing = 9 - config.parkDensity * .038;
  const localBounds = cell.rings[0].map(group.axis.local);
  const us = localBounds.map(p => p[0]), vs = localBounds.map(p => p[1]);
  for (let u = Math.ceil(Math.min(...us) / treeSpacing) * treeSpacing; u < Math.max(...us); u += treeSpacing) {
    for (let v = Math.ceil(Math.min(...vs) / treeSpacing) * treeSpacing; v < Math.max(...vs); v += treeSpacing) {
      const [x, z] = group.axis.world(u + (random() - .5) * 1.4, v + (random() - .5) * 1.4);
      const radius = 1.5 + .55 * random();
      if (!circle(x, z, radius).every(point => contains(plantedPaths, point))) continue;
      const base = elevation(x, z);
      if (context.decksAt(x, z).some(deck => deck.bottom < base + radius * 2.9 && deck.y > base)) continue;
      features.push({ kind: 'tree', x, z, radius, turn: 0 });
    }
  }
  return { id: cell.id, cell, group: group.key, joined: group.count > 1, surface: terrain.surface,
    contours: reliefContours(terrain, elevation), elevation, features, finishes, structures, steps,
    walk: walk.filter(point => cell.inCell(point.x, point.z)) };

  function addFinish(kind, parts) {
    for (const part of parts) finishes.push({ kind, rings: ringsOf(part).map(worldRing) });
  }
  function addFurniture(item) {
    if (parkFeatureRing(item).every(point => contains(courts.flatMap(ringsOf), point))) features.push(item);
  }
}

function retainingPlanters(cell, context, elevation, walk) {
  const wall = { kind: 'planterWall', renderRole: 'planterWall', positions: [], indices: [] };
  const soil = { kind: 'planterSoil', renderRole: 'planterSoil', positions: [], indices: [] };
  const finishes = [], features = [];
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
    for (let j=0; j<count; j++) {
      const start = j * length / count, end = (j+1) * length / count, middle = (start+end)/2;
      const { foot, bank, high } = profile(middle);
      if (bank-foot < 1.05 || high-foot < 1.65) continue;
      const ends = [profile(start+.04),profile(end-.04)];
      const levels = ends.map(p => [p.foot-.25,Math.max(p.foot+.75,Math.min(p.high,high+1)) - .055]);
      const panel = [point(start,.015),point(end,.015),point(end,.34),point(start,.34)];
      prism(wall,panel,levels.map(p=>p[0]),levels.map(p=>p[1]));
      finishes.push({ kind:'planterWall', rings:[panel] });
      const pot = [point(start+.095,.28),point(end-.095,.28),point(end-.095,.91),point(start+.095,.91)];
      if (!pot.every(p => cell.inCell(...p)) || intersect([planRing(pot)], walk).some(part => areaOf(part) > .015)) continue;
      const stacks = Math.min(6, Math.max(1, Math.floor((high-foot) / 1.05)));
      for (let row=0; row<stacks; row++) {
        const fraction = (row+1)/(stacks+1);
        const rim = levels.map(([low,top]) => low + (top-low)*fraction + .10);
        prism(wall,pot,rim.map(y=>y-.34),rim);
        const bed = [point(start+.17,.33),point(end-.17,.33),point(end-.17,.80),point(start+.17,.80)];
        prism(soil,bed,rim.map(y=>y-.02),rim.map(y=>y+.014));
        for (const [k,t] of [.17,.37,.59,.82].entries()) {
          const [x,z] = point(start+(end-start)*t,.81 + .025*(k%2));
          features.push({ kind:'trailPlant', x,z,y:rim[0]+(rim[1]-rim[0])*t+.11, turn:Math.atan2(dz,dx),
            radius:.24 + .07*((i+j+k+row)%3), drop:.40 + .15*((i*2+j+k+row)%4), flowers:(j+row+k)%4===0 });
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

function riser([[x0, z0], [x1, z1]], floor, ceiling) {
  return { kind: 'step', positions: [x0, floor, z0, x1, floor, z1, x1, ceiling, z1, x0, ceiling, z0], indices: [0, 1, 2, 0, 2, 3] };
}

export function addParkObjects(parent, parks) {
  const primitives = {
    trunk: () => new THREE.CylinderGeometry(.5, .5, 1, 7),
    foliage: () => new THREE.SphereGeometry(.5, 8, 5),
    timber: () => new THREE.BoxGeometry(1, 1, 1),
    table: () => new THREE.CylinderGeometry(.5, .5, 1, 12),
  };
  const groups = new Map();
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
  for (const park of parks) for (const { x, z, radius, kind, turn, y, drop, flowers } of park.features) {
    const grade = park.elevation(x, z);
    if (kind === 'tree') {
      plant('trunk', '#625344', x, grade + radius * .72, z, .19, radius * 1.44, .19);
      plant('foliage', parkPalette.tree, x, grade + radius * 1.95, z, radius * 1.82, radius * 2.14, radius * 1.66);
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
    } else if (kind === 'trailPlant') {
      plant('foliage', '#68894a', x, y + .07, z, radius * 2.45, radius * 1.12, radius * 1.65, turn);
      plant('foliage', '#5d824d', x, y - drop * .36, z, radius * 1.3, drop * 1.28, radius * 1.4, turn);
      if (flowers) plant('foliage', '#be8f98', x + .06, y + .19, z - .05, .14, .12, .14);
    }
  }
  for (const { shape, color, transforms } of groups.values()) {
    const mesh = new THREE.InstancedMesh(primitives[shape](), new THREE.MeshLambertMaterial({ color, flatShading: true }), transforms.length);
    transforms.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
    mesh.userData = { studyGeometry: true, studyMaterial: true, renderRole: shape === 'foliage' ? 'planting' : 'detail' };
    parent.add(mesh);
  }
}
