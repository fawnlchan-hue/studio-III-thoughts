import { landscapeSampler, landscapeSidewalls, landscapeSurface, passageClearance, trailDistance, walkwayMesh } from './park-landscape.mjs';
import { trianglesOf } from './plan-core.mjs';
import Clipper from './vendor/clipper.mjs';

export const gradingDefaults = { enabled: false, rise: 10, reach: 65 };
export const gradeChoices = { existing: 'Imported terrain', lower: 'Lower adjacent walkway', upper: 'Upper adjacent walkway' };
export const gradeColors = { grade: '#aaa482', retaining: '#96866f', landing: '#cfc2a7' };
const stationSize = 12;
const searchRadius = 5.5;
const unit = n => Math.max(0, Math.min(1, n));
const ease = t => t * t * (3 - 2 * t);
const separation = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function parcelTerrain(model) {
  const scale = 1000;
  const terrain = model.objects.filter(object => object.group === 'terrain').flatMap(trianglesOf).map(({ p, det }) => {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p;
    const ring = [[ax, az], [bx, bz], [cx, cz]].map(([x, z]) => ({ X: Math.round(x * scale), Y: Math.round(z * scale) }));
    const box = [Math.min(ax, bx, cx), Math.min(az, bz, cz), Math.max(ax, bx, cx), Math.max(az, bz, cz)];
    function height(x, z) {
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
      // Clipping rounds the plan coordinates to millimetres, especially noticeable at steep faces.
      const a = unit(u), b = unit(v), c = unit(1 - u - v);
      return (a * ay + b * by + c * cy) / (a + b + c);
    }
    return { ring, box, height };
  });

  function* terrainCuts(paths, [x0, z0, x1, z1]) {
    for (const { ring, box: [a, b, c, d], height } of terrain) {
      if (x0 >= c || z0 >= d || a >= x1 || b >= z1) continue;
      const clip = new Clipper.Clipper();
      clip.AddPaths(paths, Clipper.PolyType.ptSubject, true);
      clip.AddPath(ring, Clipper.PolyType.ptClip, true);
      const tree = new Clipper.PolyTree();
      clip.Execute(Clipper.ClipType.ctIntersection, tree, Clipper.PolyFillType.pftEvenOdd, Clipper.PolyFillType.pftEvenOdd);
      for (const { outer, holes } of Clipper.JS.PolyTreeToExPolygons(tree)) yield { rings: [outer, ...holes], height };
    }
  }

  function measure(cell) {
    const positions = [], indices = [];
    let low = Infinity, high = -Infinity;
    for (const { rings, height } of terrainCuts(cell.paths, cell.box)) {
      const loops = rings.map(ring => ring.map(({ X, Y }) => new Vector2(X / scale, Y / scale)));
      const faces = ShapeUtils.triangulateShape(loops[0], loops.slice(1));
      if (!faces.length) continue;
      const offset = positions.length / 3;
      for (const { x, y: z } of loops.flat()) {
        const y = height(x, z);
        low = Math.min(low, y);
        high = Math.max(high, y);
        positions.push(x, y, z);
      }
      for (const face of faces) for (const index of face) indices.push(offset + index);
    }
    return { surface: { positions, indices }, low: Number.isFinite(low) ? low : cell.y, high: Number.isFinite(high) ? high : cell.y };
  }

  measure.highest = paths => {
    if (!paths.length) return -Infinity;
    const points = paths.flat();
    const xs = points.map(p => p.X / scale), zs = points.map(p => p.Y / scale);
    const box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    let high = -Infinity;
    for (const { rings, height } of terrainCuts(paths, box)) {
      // A planar terrain facet reaches its highest point at a vertex of the clipped polygon.
      for (const { X, Y } of rings[0]) high = Math.max(high, height(X / scale, Y / scale));
    }
    return high;
  };
  return measure;
}

export function deckEdges(decks) {
  const edges = [];
  for (const { tier, positions, boundary } of decks) {
    const vertex = index => ({ x: positions[index * 3], y: positions[index * 3 + 1], z: positions[index * 3 + 2] });
    for (let i = 0; i < boundary.length; i += 2) {
      const a = vertex(boundary[i]), b = vertex(boundary[i + 1]);
      if (separation(a, b) >= .15) edges.push({ a, b, tier });
    }
  }
  return edges;
}

export function nearbyDeckEdges(edges) {
  const buckets = new Map();
  for (const edge of edges) {
    const { a, b } = edge;
    for (let i = Math.floor((Math.min(a.x, b.x) - searchRadius) / stationSize); i <= Math.floor((Math.max(a.x, b.x) + searchRadius) / stationSize); i++) {
      for (let j = Math.floor((Math.min(a.z, b.z) - searchRadius) / stationSize); j <= Math.floor((Math.max(a.z, b.z) + searchRadius) / stationSize); j++) {
        const key = i + ':' + j;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(edge);
      }
    }
  }
  return (x, z) => buckets.get(Math.floor(x / stationSize) + ':' + Math.floor(z / stationSize)) ?? [];
}

function rimStations(cell) {
  return cell.rings[0].flatMap(([x, z], index, ring) => {
    const [bx, bz] = ring[(index + 1) % ring.length];
    const count = Math.max(1, Math.ceil(Math.hypot(bx - x, bz - z) / 4.5));
    return Array.from({ length: count }, (_, i) => ({ x: x + (bx - x) * i / count, z: z + (bz - z) * i / count }));
  });
}

function gradeAnchors(cell, context, stations, rise) {
  const found = new Map();
  for (const rim of stations) {
    const ground = context.sample(rim.x, rim.z, cell.y);
    for (const { a, b, tier } of context.edgesAt(rim.x, rim.z)) {
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = unit(((rim.x - a.x) * dx + (rim.z - a.z) * dz) / (dx * dx + dz * dz || 1));
      const deck = { x: a.x + dx * t, z: a.z + dz * t, y: a.y + (b.y - a.y) * t };
      const gap = separation(rim, deck), lift = deck.y - ground;
      if (gap > searchRadius || lift < -.16 || lift > rise || (gap > .18 && cell.inCell(deck.x, deck.z))) continue;
      if (context.blocked?.((rim.x + deck.x) / 2, (rim.z + deck.z) / 2, cell.id)) continue;
      const area = [Math.floor(rim.x / 5), Math.floor(rim.z / 5), tier, Math.round(lift)].join(':');
      if (!found.has(area) || found.get(area).gap > gap) found.set(area, { ...rim, deck, tier, gap, lift, ground });
    }
  }
  return [...found.values()];
}

export function gradeParcel(cell, config, context) {
  if (config.mode === 'existing') return null;
  const stations = rimStations(cell);
  const anchors = gradeAnchors(cell, context, stations, config.rise);
  const elevated = anchors.filter(anchor => anchor.lift > .50);
  if (!elevated.length) return null;
  const weight = config.mode === 'lower' ? -1 : config.mode === 'upper' ? 1.2 : .68;
  const ranked = anchor => anchor.lift * weight - anchor.gap * .85;
  const top = elevated.sort((a, b) => ranked(b) - ranked(a))[0];
  const farthest = stations.reduce((far, point) => separation(point, top) > separation(far, top) ? point : far, stations[0]);
  const totalRun = separation(top, farthest);
  if (totalRun < 2.5) return null;
  const base = anchors.filter(a => a.lift <= top.lift - .80 && separation(a, top) >= totalRun * .44)
    .sort((a, b) => (b.lift * -.52 - b.gap * .65 + separation(b, top) * .07)
      - (a.lift * -.52 - a.gap * .65 + separation(a, top) * .07))[0];
  const low = base ?? farthest;
  const dx = top.x - low.x, dz = top.z - low.z;
  const run = Math.hypot(dx, dz);
  const reach = config.reach / 100;
  const shoulder = Math.max(2.5, Math.sqrt(cell.area) * (.25 + reach * .60));
  const lowerRise = Math.max(0, base?.lift ?? 0);
  const landings = base ? [top, base] : [top];
  const highDeckNear = (deck, x, z) => landings.some(anchor => anchor.tier === deck.tier && separation(anchor, { x, z }) < 1.2);
  const native = (x, z) => context.sample(x, z, cell.y);

  function height(x, z) {
    const original = native(x, z);
    const ahead = ((x - low.x) * dx + (z - low.z) * dz) / (run * run);
    const climb = ease(unit((ahead - .10) / Math.max(.38, .90 - reach * .27)));
    const side = Math.abs((x - low.x) * dz - (z - low.z) * dx) / run;
    const spread = ease(unit((side - shoulder * .32) / shoulder));
    let elevation = original + (lowerRise + (top.lift - lowerRise) * climb) * (1 - spread);
    for (const deck of context.decksAt(x, z)) {
      const free = deck.bottom - original;
      if (free > .30 && !highDeckNear(deck, x, z)) elevation = Math.min(elevation, Math.max(original, deck.bottom - passageClearance - .20));
    }
    return elevation;
  }

  const surface = landscapeSurface(cell.rings, height, 'grade', Math.max(4, Math.sqrt(cell.area) / 5.5), [top, low, cell.center]);
  if (!surface.indices.length) return null;
  const sample = landscapeSampler(surface);
  const rings = cell.rings.map(ring => [...ring, ring[0]].map(([x, z]) => ({ x, z })));
  const walls = landscapeSidewalls(surface, native, (x, z) => rings.some(ring => trailDistance(ring, x, z) < .004), 'retaining');
  const entries = landings.flatMap(anchor => {
    const atRim = sample(anchor.x, anchor.z);
    if (!Number.isFinite(atRim) || Math.abs(atRim - anchor.deck.y) > Math.max(.25, anchor.gap * .24)) return [];
    const { x, z } = anchor.deck;
    const points = [{ x: anchor.x, z: anchor.z, y: atRim + .055 }, { x, z, y: anchor.deck.y + .045 }];
    if (anchor.gap < .2) return [{ ...anchor, points }];
    const xMid = (anchor.x + x) / 2, zMid = (anchor.z + z) / 2;
    const midHeight = (atRim + anchor.deck.y) / 2;
    const nearby = context.decksAt(xMid, zMid);
    if (nearby.some(deck => deck.y > midHeight + .40 && deck.bottom - midHeight < passageClearance)) return [];
    const overWalk = nearby.some(deck => deck.y < midHeight - .30);
    const mesh = walkwayMesh({ points, width: Math.min(2.25, Math.max(1.2, Math.sqrt(cell.area) * .08)), ground: overWalk ? null : native, flare: 0 }, 'landing');
    return [{ ...anchor, points, mesh }];
  });
  const bounds = surface.positions.filter((_, index) => index % 3 === 1);
  return { surface, walls, landings, entries, sample, low: Math.min(...bounds), high: Math.max(...bounds) };
}

export function cutGradingZone(zone, masks) {
  const [x0, z0, x1, z1] = zone.box;
  const nearby = masks.filter(({ box: [a, b, c, d] }) => a < x1 && c > x0 && b < z1 && d > z0);
  if (!nearby.length) return [zone];
  const scale = 1000;
  const clip = new Clipper.Clipper();
  clip.AddPaths(zone.paths, Clipper.PolyType.ptSubject, true);
  const paths = nearby.map(({ ring }) => ring.map(([x, z]) => ({ X: Math.round(x * scale), Y: Math.round(z * scale) })));
  for (const path of paths) if (Clipper.Clipper.Area(path) < 0) path.reverse();
  clip.AddPaths(paths, Clipper.PolyType.ptClip, true);
  const result = new Clipper.PolyTree();
  clip.Execute(Clipper.ClipType.ctDifference, result, Clipper.PolyFillType.pftEvenOdd, Clipper.PolyFillType.pftNonZero);
  return Clipper.JS.PolyTreeToExPolygons(result).flatMap(polygon => {
    const raw = [polygon.outer, ...polygon.holes];
    const area = raw.reduce((sum, ring) => sum + Clipper.Clipper.Area(ring), 0) / (scale ** 2);
    if (area < 1) return [];
    const rings = raw.map(ring => ring.map(({ X, Y }) => [X / scale, Y / scale]));
    const inCell = (x, z) => {
      const point = { X: Math.round(x * scale), Y: Math.round(z * scale) };
      return Clipper.Clipper.PointInPolygon(point, raw[0]) !== 0
        && !raw.slice(1).some(ring => Clipper.Clipper.PointInPolygon(point, ring) === 1);
    };
    return [{ ...zone, rings, paths: raw, area, inCell }];
  });
}

export function combinedGrade(parts) {
  if (parts.length <= 1) return parts[0];
  function combine(kind) {
    const positions = [], indices = [];
    for (const part of parts) {
      const mesh = kind === 'grade' ? part.surface : part.walls;
      const offset = positions.length / 3;
      for (const point of mesh.positions) positions.push(point);
      for (const index of mesh.indices) indices.push(index + offset);
    }
    return { kind, positions, indices };
  }
  return {
    surface: combine('grade'), walls: combine('retaining'), entries: parts.flatMap(part => part.entries),
    low: Math.min(...parts.map(part => part.low)), high: Math.max(...parts.map(part => part.high)),
    sample(x, z) {
      for (const part of parts) {
        const value = part.sample(x, z);
        if (value !== undefined) return value;
      }
      return undefined;
    },
  };
}
import { ShapeUtils, Vector2 } from 'three';
