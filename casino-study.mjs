import Clipper from './vendor/clipper.mjs';
import { landscapeSurface, organicLoop } from './park-landscape.mjs';

export const casinoParcels = ['Parcel 097', 'Parcel 098', 'Parcel 099', 'Parcel 100'];
export const casinoColors = { shell: '#f3e5dd', edge: '#c5a49a', glass: '#b18491', lobby: '#a27483', mullion: '#765866',
  floor: '#c8aea0', roof: '#e8d7d0', garden: '#748967', rail: '#dbc8bf' };

const scale = 1000;
const toPath = ring => ring.map(([x, z]) => ({ X: Math.round(x * scale), Y: Math.round(z * scale) }));
const fromPath = ring => ring.map(({ X, Y }) => [X / scale, Y / scale]);
const ringsOf = ({ outer, holes }) => [outer, ...holes];
const bounds = points => points.reduce(([x0, z0, x1, z1], [x, z]) =>
  [Math.min(x0, x), Math.min(z0, z), Math.max(x1, x), Math.max(z1, z)], [Infinity, Infinity, -Infinity, -Infinity]);
const smooth = t => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
const sameBounds = (a, b) => a[0] < b[2] && a[1] < b[3] && a[2] > b[0] && a[3] > b[1];

function clip(subject, mask, difference = false) {
  if (!subject.length || !mask.length && !difference) return [];
  const op = new Clipper.Clipper();
  op.AddPaths(subject, Clipper.PolyType.ptSubject, true);
  if (mask.length) op.AddPaths(mask, Clipper.PolyType.ptClip, true);
  const tree = new Clipper.PolyTree();
  op.Execute(difference ? Clipper.ClipType.ctDifference : Clipper.ClipType.ctIntersection, tree,
    Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return Clipper.JS.PolyTreeToExPolygons(tree);
}

function offset(paths, distance, open = false) {
  const op = new Clipper.ClipperOffset(2, .16 * scale);
  op.AddPaths(paths, Clipper.JoinType.jtRound, open ? Clipper.EndType.etOpenRound : Clipper.EndType.etClosedPolygon);
  const result = [];
  op.Execute(result, distance * scale);
  return result;
}

function hull(points) {
  const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const edge = list => {
    const row = [];
    for (const p of list) {
      while (row.length > 1) {
        const [a, b] = row.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break;
        row.pop();
      }
      row.push(p);
    }
    return row.slice(0, -1);
  };
  return edge(sorted).concat(edge(sorted.reverse()));
}

function wing(site, otherCells) {
  const outer = hull(site.flatMap(cell => cell.rings[0]));
  const [x0, z0, x1, z1] = bounds(outer);
  const near = otherCells.filter(cell => sameBounds(cell.box, [x0, z0, x1, z1])).flatMap(cell => offset(cell.paths, 1.1));
  const round = offset(offset([toPath(outer)], -5.5), 4.5);
  const envelope = clip(round, near, true).flatMap(ringsOf);
  const softened = offset(offset(envelope, -2.4), 2.32);
  const outline = clip(softened, envelope).sort((a, b) => Clipper.Clipper.Area(b.outer) - Clipper.Clipper.Area(a.outer))[0];
  if (!outline) return null;
  return { outline, box: bounds(fromPath(outline.outer)), center: {
    x: site.reduce((x, cell) => x + cell.center.x / site.length, 0),
    z: site.reduce((z, cell) => z + cell.center.z / site.length, 0),
  } };
}

function wall(lower, upper, style) {
  const positions = [], indices = [];
  for (const [i, a] of lower.entries()) {
    const j = (i + 1) % lower.length, index = positions.length / 3;
    positions.push(...a, ...lower[j], ...upper[j], ...upper[i]);
    indices.push(index, index + 1, index + 2, index, index + 2, index + 3);
  }
  return { style, positions, indices };
}

const pointAt = (ring, height) => ring.map(([x, z]) => [x, height(x, z), z]);
const topSurface = (rings, height, style) => ({ ...landscapeSurface(rings, height, style), style });

function prism(polygon, bottom, top, style) {
  const rings = ringsOf(polygon).map(fromPath);
  return [
    ...rings.map(ring => wall(pointAt(ring, bottom), pointAt(ring, top), style)),
    topSurface(rings, top, style), topSurface(rings, bottom, style),
  ];
}

function facadeStations(ring, spacing = 2.5) {
  const runs = ring.map(([x, z], i) => Math.hypot(ring[(i + 1) % ring.length][0] - x, ring[(i + 1) % ring.length][1] - z));
  const perimeter = runs.reduce((sum, run) => sum + run, 0);
  const count = Math.max(12, Math.ceil(perimeter / spacing));
  let edge = 0, start = 0;
  return Array.from({ length: count }, (_, i) => {
    const distance = perimeter * i / count;
    while (edge < runs.length - 1 && start + runs[edge] < distance) start += runs[edge++];
    const [x, z] = ring[edge], [a, b] = ring[(edge + 1) % ring.length];
    const t = (distance - start) / (runs[edge] || 1);
    return [mix(x, a, t), mix(z, b, t)];
  });
}

function skin(lower, upper, style) {
  const count = lower.length;
  const indices = [];
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    indices.push(i, j, j + count, i, j + count, i + count);
  }
  return { style, positions: lower.concat(upper).flat(), indices, flatShading: false };
}

function ribbonStrip(a, b, style) {
  const indices = [], count = a.length;
  for (let i = 1; i < count; i++) indices.push(i - 1, i, i - 1 + count, i, i + count, i - 1 + count);
  return { style, positions: a.concat(b).flat(), indices, flatShading: false };
}

function windowFrames(lower, upper, normal) {
  const positions = [], indices = [];
  for (let i = 0; i < lower.length; i += 2) {
    const j = (i + 1) % lower.length;
    const run = Math.hypot(lower[j][0] - lower[i][0], lower[j][2] - lower[i][2]);
    const t = Math.min(.12, .085 / Math.max(.15, run));
    const [nx, nz] = normal[i];
    const at = (line, s) => [mix(line[i][0], line[j][0], s) - nx * .03,
      mix(line[i][1], line[j][1], s), mix(line[i][2], line[j][2], s) - nz * .03];
    const first = positions.length / 3;
    positions.push(...at(lower, .16), ...at(lower, .16 + t), ...at(upper, .16 + t), ...at(upper, .16));
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  return { style: 'mullion', positions, indices };
}

function sculptedFacade(polygon, base, crown, { phase, waist, tall = false, glass = 'glass', groundLevel = false }) {
  const parts = [];
  for (const boundary of ringsOf(polygon)) {
    const ring = facadeStations(fromPath(boundary));
    const inward = ring.map((_, i) => {
      const a = ring.at(i - 1), b = ring[(i + 1) % ring.length];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(a[1] - b[1]) / length, (b[0] - a[0]) / length];
    });
    const ribbon = i => {
      const theta = i / ring.length * 2 * Math.PI + phase;
      const centre = .47 + .25 * Math.sin(theta) + .057 * Math.sin(2 * theta + .8);
      const lift = .09 + .115 * (1 + Math.cos(theta + .72)) / 2;
      return [Math.max(.18, centre - lift), Math.min(.79, centre + lift)];
    };
    const rows = [
      [() => 0, 1.35, 'shell'], [() => .09, .25, 'edge'], [() => .125, .37, 'shell'],
      [i => ribbon(i)[0], waist, glass], [i => ribbon(i)[0] + .025, .26, 'edge'],
      [i => ribbon(i)[1] - .018, .12, 'shell'], [i => ribbon(i)[1], .42, 'shell'],
      [() => .90, waist * .7, glass], [() => .96, .13, 'shell'], [() => 1, 0, 'shell'],
    ];
    const loops = rows.map(([level, inset]) => ring.map(([x, z], i) => {
      const [nx, nz] = inward[i];
      const setback = inset * (1 + .15 * Math.cos(i / ring.length * Math.PI * 2 + phase));
      const xx = x + nx * setback, zz = z + nz * setback;
      return [xx, mix(base(xx, zz), crown(xx, zz), level(i)), zz];
    }));
    const [first] = loops;
    const bottom = pointAt(ring, base);
    parts.push(skin(bottom, first, 'edge'));
    for (let i = 1; i < rows.length; i++) {
      const style = rows[i][2];
      parts.push(skin(loops[i - 1], loops[i], style));
      if (style === glass) parts.push(windowFrames(loops[i - 1], loops[i], inward));
    }
  }
  const rings = ringsOf(polygon).map(path => facadeStations(fromPath(path)));
  if (groundLevel) parts.push(topSurface(rings, base, 'lobby'));
  const roof = landscapeSurface(rings, crown, 'roof', tall ? 5 : 0);
  return [...parts, { ...roof, style: 'roof' }];
}

export function buildCasinoStudy(cells, partition, ground, deck) {
  const site = casinoParcels.map(label => [...cells.values()].find(cell => cell.label === label));
  if (site.some(cell => !cell)) return null;
  const neighbors = [...cells.values()].filter(cell => !site.includes(cell));
  const large = wing(site.slice(0, 2), neighbors), small = wing(site.slice(2), neighbors);
  if (!large || !small) return null;
  const inside = (x, z, wing) => Clipper.Clipper.PointInPolygon({ X: Math.round(x * scale), Y: Math.round(z * scale) }, wing.outline.outer) !== 0;
  const fallback = Math.max(...site.map(cell => cell.y));
  const axis = (t, side = 0) => ({ x: mix(large.center.x - 5.5, small.center.x + 5, t) + Math.sin(t * Math.PI) * 1.8 + side,
    z: mix(large.center.z - 11, small.center.z + 6, t) });
  const centerline = Array.from({ length: 21 }, (_, i) => axis(i / 20));
  const mapped = [];
  for (const [i, p] of centerline.entries()) {
    if (i < 4 || i > centerline.length - 5) continue;
    const y = deck(p.x, p.z);
    if (Number.isFinite(y)) mapped.push({ ...p, y, i });
  }
  if (!mapped.length) return null;
  const junction = mapped.reduce((best, p) => p.y > best.y ? p : best);
  const lowerY = Math.max(junction.y + .04, ...centerline.map(({ x, z }) => ground(x, z, fallback) + .17));
  const largeDeck = lowerY + 9.0, smallDeck = lowerY + 10.2;
  const upper = centerline.map((p, i) => {
    const t = i / (centerline.length - 1);
    return { ...p, y: mix(largeDeck, smallDeck, smooth(t)) + .11 * Math.sin(Math.PI * t) };
  });
  const lower = centerline.map(p => ({ ...p, y: lowerY }));
  const passage = offset([toPath(lower.map(p => [p.x, p.z]))], 3.45, true);
  const entrance = lower.at(-1);
  const lobby = toPath(organicLoop(entrance.x, entrance.z + 1.3, 4.3, 1.16, .4, .08));
  const lobbyClear = offset([lobby], 1.05);
  const parts = [];

  function buildWing(form, higher, terrace) {
    const shape = [form.outline.outer];
    const plan = ringsOf(form.outline).map(fromPath);
    const network = Object.entries(partition.paths).flatMap(([role, pieces]) =>
      pieces.filter(rings => sameBounds(bounds(rings[0]), form.box)).map(rings => ({ role, rings })));
    const crossing = network.flatMap(({ role, rings }) => clip(shape, rings.map(toPath)).map(p => ({ role, rings: ringsOf(p).map(fromPath) })));
    const deckHeights = crossing.flatMap(({ rings }) => rings.flat()).map(([x, z]) => deck(x, z)).filter(Number.isFinite);
    for (let z = form.box[1]; z < form.box[3]; z += 1.5) for (let x = form.box[0]; x < form.box[2]; x += 1.5) {
      if (!inside(x, z, form)) continue;
      const elevation = deck(x, z);
      if (Number.isFinite(elevation)) deckHeights.push(elevation);
    }
    const soffit = Math.max(lowerY, ...deckHeights) + 4.25;
    const protectedGround = network.flatMap(({ rings }) => offset(rings.map(toPath), .28)).concat(passage, higher ? [] : lobbyClear);
    const recessed = offset(shape, -1.85);
    for (const [i, core] of clip(recessed, protectedGround, true).entries()) {
      const area = Clipper.Clipper.Area(core.outer) / scale ** 2;
      if (area < 8) continue;
      const existingGround = (x, z) => Math.min(soffit - .5, ground(x, z, fallback) - .13);
      const waist = area > 140 ? 1.4 : .58;
      parts.push(...sculptedFacade(core, existingGround, () => soffit + .025,
        { phase: (higher ? 2.1 : .5) + i * .57, waist, glass: 'lobby', groundLevel: true }));
    }

    const y = () => terrace;
    parts.push(topSurface(plan.map(ring => facadeStations(ring)), () => soffit, 'edge'));
    parts.push(...sculptedFacade(form.outline, () => soffit, y, { phase: higher ? .35 : 3.2, waist: higher ? 2.5 : 1.9 }));
    const details = [];
    if (higher) {
      const crown = offset(shape, -4.9);
      const openTerrace = offset([toPath(upper.slice(0, 10).map(p => [p.x, p.z]))], 7.35, true);
      const shoulder = (x, z) => {
        const across = (x - form.box[0]) / (form.box[2] - form.box[0]);
        const back = (z - form.box[1]) / (form.box[3] - form.box[1]);
        return 7.7 + 4.8 * smooth(back) + 4.2 * Math.sin((across + .16) * Math.PI) * (.6 + .4 * back);
      };
      const openCrown = clip(crown, openTerrace, true).flatMap(ringsOf);
      const shell = offset(offset(openCrown, -1.85), 1.82);
      for (const crownPiece of clip(shell, openCrown)) {
        parts.push(...sculptedFacade(crownPiece, y, (x, z) => terrace + shoulder(x, z), { phase: 2.3, waist: 2.4, tall: true }));
        details.push({ kind: 'roof', rings: ringsOf(crownPiece).map(fromPath) });
      }
    } else {
      const arrival = upper.at(-1);
      const plaza = toPath(organicLoop(arrival.x, arrival.z - 3.8, 8.5, 1.27, .2));
      const walking = offset([toPath(upper.slice(8).map(p => [p.x, p.z]))], 6.9, true).concat([plaza]);
      const gardens = clip(offset(shape, -5.2), walking, true).flatMap(ringsOf);
      for (const bed of clip(offset(offset(gardens, -1.25), 1.2), gardens)) if (Clipper.Clipper.Area(bed.outer) > 22 * scale ** 2) {
        const planter = prism(bed, () => terrace + .025, () => terrace + .38, 'garden');
        planter.at(-2).roofPlanting = true;
        parts.push(...planter);
        details.push({ kind: 'garden', rings: ringsOf(bed).map(fromPath) });
      }
      const canopyCenter = { x: arrival.x - 7.8, z: arrival.z - 4.8 };
      const awning = toPath(organicLoop(canopyCenter.x, canopyCenter.z, 2.75, 1.55, -.3));
      const canopy = clip([awning], offset(shape, -3));
      if (canopy.length === 1 && Clipper.Clipper.Area(canopy[0].outer) > 23 * scale ** 2) {
        const rim = fromPath(canopy[0].outer);
        const stalk = (radius, height) => rim.map(([x, z]) => {
          const dx = x - canopyCenter.x, dz = z - canopyCenter.z, length = Math.hypot(dx, dz) || 1;
          return [canopyCenter.x + dx / length * radius, terrace + height, canopyCenter.z + dz / length * radius];
        });
        const awningHeight = (x, z) => terrace + 3.42 + .15 * Math.sin((x - canopyCenter.x) * .4);
        parts.push(skin(stalk(.24, 0), stalk(.33, 2.48), 'shell'), skin(stalk(.33, 2.48), stalk(1.52, 3.23), 'shell'));
        parts.push(...prism(canopy[0], (x, z) => awningHeight(x, z) - .19, awningHeight, 'shell'));
      }
    }
    return { plan, details, portals: crossing, soffit, roof: terrace };
  }

  const wings = [buildWing(large, true, largeDeck), buildWing(small, false, smallDeck)];
  const bridgeRow = (side, section) => upper.map((p, i) => {
    const a = upper[Math.max(0, i - 1)], b = upper[Math.min(upper.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz) || 1;
    const t = i / (upper.length - 1);
    const flare = Math.abs(2 * t - 1) ** 2;
    const [width, rise] = section(t, flare);
    return [p.x - side * dz / length * width, p.y + rise, p.z + side * dx / length * width];
  });
  const walkingSection = (_, flare) => [2.72 + .58 * flare, .025];
  const shellSection = (t, flare) => [3.68 + 6.15 * flare, .055 + Math.sin(Math.PI * t) * (.24 + 2.9 * flare)];
  const undersideSection = (t, flare) => [3.68 + 6.15 * flare, shellSection(t, flare)[1] - .55 - 1.35 * flare];
  const [innerLeft, innerRight] = [-1, 1].map(side => bridgeRow(side, walkingSection));
  const [left, right] = [-1, 1].map(side => bridgeRow(side, shellSection));
  const [bellyLeft, bellyRight] = [-1, 1].map(side => bridgeRow(side, undersideSection));
  const bridgePlan = [left.concat(right.slice().reverse()).map(([x, , z]) => [x, z])];
  parts.push(ribbonStrip(innerLeft, innerRight, 'roof'), ribbonStrip(left, innerLeft, 'shell'), ribbonStrip(innerRight, right, 'shell'),
    ribbonStrip(bellyLeft, left, 'shell'), ribbonStrip(right, bellyRight, 'shell'), ribbonStrip(bellyRight, bellyLeft, 'edge'));
  for (const rail of [left, right]) {
    parts.push(ribbonStrip(rail, rail.map(([x, y, z], i) => [x, y + smooth(Math.min(1, i / 4, (rail.length - 1 - i) / 4)), z]), 'rail'));
  }
  // Where the mapped deck reaches this level, it already supplies the passage floor.
  const flushNetwork = Object.values(partition.paths).flat().filter(rings => sameBounds(bounds(rings[0]), bounds(bridgePlan[0])))
    .filter(rings => rings[0].some(([x, z]) => Math.abs((deck(x, z) ?? -1e6) - lowerY) < .2));
  const walkway = offset([toPath(lower.map(p => [p.x, p.z]))], 2.25, true).concat([lobby]);
  for (const polygon of clip(walkway, flushNetwork.flatMap(rings => rings.map(toPath)), true)) {
    parts.push(...prism(polygon, () => lowerY - .33, () => lowerY, 'floor'));
  }
  return {
    cells: site.map(cell => cell.id), wings, parts, upper, lower, bridgePlan,
    approach: [{ x: junction.x, y: junction.y, z: junction.z }, ...lower.slice(junction.i + 1)],
    box: [Math.min(large.box[0], small.box[0]), Math.min(large.box[1], small.box[1]),
      Math.max(large.box[2], small.box[2]), Math.max(large.box[3], small.box[3])],
  };
}
