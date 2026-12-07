import Clipper from './vendor/clipper.mjs';
import { landscapeSurface, organicLoop, walkwayMesh } from './park-landscape.mjs';

export const casinoParcels = ['Parcel 097', 'Parcel 098', 'Parcel 099', 'Parcel 100'];
export const casinoColors = { shell: '#edd9db', edge: '#ba92a2', glass: '#63536c', lobby: '#896774',
  floor: '#cbb1b7', roof: '#e2c7d0', garden: '#718469', rail: '#8397ae' };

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
  const outline = clip(round, near, true).sort((a, b) => Clipper.Clipper.Area(b.outer) - Clipper.Clipper.Area(a.outer))[0];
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

function facade(polygon, center, rows, roofSpacing = 0) {
  const outline = fromPath(polygon.outer);
  const ring = roofSpacing ? outline.flatMap(([x, z], i) => {
    const [nextX, nextZ] = outline[(i + 1) % outline.length];
    const count = Math.max(1, Math.ceil(Math.hypot(nextX - x, nextZ - z) / (roofSpacing * .75)));
    return Array.from({ length: count }, (_, j) => [mix(x, nextX, j / count), mix(z, nextZ, j / count)]);
  }) : outline;
  const loops = rows.map(({ height, inset = 0 }) => pointAt(ring.map(([x, z]) => {
    const r = Math.hypot(x - center.x, z - center.z) || 1;
    return [x - inset * (x - center.x) / r, z - inset * (z - center.z) / r];
  }), height));
  const sides = loops.slice(1).map((loop, i) => wall(loops[i], loop, rows[i + 1].style));
  const cap = loops.at(-1).map(([x, , z]) => [x, z]);
  const roof = { ...landscapeSurface([cap], rows.at(-1).height, 'roof', roofSpacing), style: 'roof' };
  return [...sides, roof];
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
    for (const core of clip(recessed, protectedGround, true)) {
      parts.push(...prism(core, (x, z) => Math.min(soffit - .5, ground(x, z, fallback) - .13), () => soffit, 'lobby'));
    }

    const y = () => terrace;
    const base = () => soffit;
    parts.push(topSurface(plan, () => soffit - .03, 'edge'));
    parts.push(...facade(form.outline, form.center, [
      { height: base, inset: 1.85 },
      { height: () => soffit + .7, inset: .45, style: 'edge' },
      { height: () => soffit + 1.03, inset: .22, style: 'shell' },
      { height: () => soffit + 1.54, inset: 1.36, style: 'shell' },
      { height: () => terrace - .58, inset: .68, style: 'glass' },
      { height: () => terrace - .26, inset: .04, style: 'edge' },
      { height: y, style: 'shell' },
    ]));
    if (higher) {
      const crown = offset(shape, -5.3);
      const openTerrace = offset([toPath(upper.slice(0, 10).map(p => [p.x, p.z]))], 6.3, true);
      const shoulder = (x, z) => {
        const across = (x - form.box[0]) / (form.box[2] - form.box[0]);
        const back = (z - form.box[1]) / (form.box[3] - form.box[1]);
        return 4.4 + 9.4 * smooth(back) + 4.6 * Math.sin((across + .23) * Math.PI) * (.32 + .68 * back);
      };
      for (const crownPiece of clip(crown, openTerrace, true)) {
        const center = { x: form.center.x, z: form.center.z + 5 };
        parts.push(...facade(crownPiece, center, [
          { height: y },
          { height: (x, z) => terrace + shoulder(x, z) * .40, inset: 1.7, style: 'glass' },
          { height: (x, z) => terrace + shoulder(x, z) * .43, inset: 1.08, style: 'shell' },
          { height: (x, z) => terrace + shoulder(x, z) * .49, inset: .87, style: 'edge' },
          { height: (x, z) => terrace + shoulder(x, z) * .91, inset: .27, style: 'glass' },
          { height: (x, z) => terrace + shoulder(x, z), inset: 0, style: 'shell' },
        ], 8));
      }
    } else {
      const walking = offset([toPath(upper.slice(8).map(p => [p.x, p.z]))], 6.25, true);
      for (const bed of clip(offset(shape, -4.1), walking, true)) if (Clipper.Clipper.Area(bed.outer) > 11 * scale ** 2) {
        parts.push(...prism(bed, y, () => terrace + .25, 'garden'));
      }
    }
    return { plan, portals: crossing, soffit, roof: terrace };
  }

  const wings = [buildWing(large, true, largeDeck), buildWing(small, false, smallDeck)];
  const width = (t, side) => side * (2.55 + 3.4 * Math.abs(2 * t - 1) ** 2.6);
  const rim = side => upper.map((p, i) => {
    const t = i / (upper.length - 1);
    return { ...p, x: p.x + width(t, side), y: p.y + .08 };
  });
  const left = rim(-1), right = rim(1);
  const bridgePlan = [left.concat(right.slice().reverse()).map(({ x, z }) => [x, z])];
  const deckUnderside = (p, t) => [p.x, p.y - .78 - .46 * Math.sin(Math.PI * t), p.z];
  const exterior = left.concat(right.slice().reverse());
  const rimTop = exterior.map(p => [p.x, p.y, p.z]);
  const rimBottom = exterior.map(p => [p.x, p.y - .46, p.z]);
  parts.push(wall(rimBottom, rimTop, 'shell'));
  const deckMesh = { positions: [], indices: [] }, soffitMesh = { positions: [], indices: [] };
  for (const [i, p] of upper.entries()) {
    const t = i / (upper.length - 1);
    deckMesh.positions.push(...rimTop[i], p.x, p.y, p.z, right[i].x, right[i].y, right[i].z);
    soffitMesh.positions.push(...rimBottom[i], ...deckUnderside(p, t), right[i].x, right[i].y - .46, right[i].z);
    if (!i) continue;
    for (const edge of [0, 1]) {
      const a = (i - 1) * 3 + edge, b = i * 3 + edge;
      deckMesh.indices.push(a, b, a + 1, a + 1, b, b + 1);
      soffitMesh.indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  parts.push({ ...deckMesh, style: 'shell' }, { ...soffitMesh, style: 'edge' });
  // Leave the ends open at the terrace and rooftop. The rails terminate inside the envelope.
  for (const row of [left, right]) {
    const rail = row.slice(2, -2).map(p => ({ ...p, y: p.y + 1.05 }));
    parts.push({ ...walkwayMesh({ points: rail, width: .13, ground: (x, z) => {
      const nearest = row.reduce((best, point) => Math.hypot(point.x - x, point.z - z) < Math.hypot(best.x - x, best.z - z) ? point : best);
      return nearest.y;
    } }), style: 'rail' });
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
