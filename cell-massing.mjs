import Clipper from './vendor/clipper.mjs';
import { minMassingHeight, minMassingWidth } from './plan-core.mjs';

const scale = 1000;
const path = ring => ring.map(([x, z]) => ({ X: Math.round(x * scale), Y: Math.round(z * scale) }));
const ringsOf = polygon => [polygon.outer, ...polygon.holes];
const areaOf = paths => Math.abs(paths.reduce((area, ring) => area + Clipper.Clipper.Area(ring), 0)) / scale ** 2;
const xy = p => ({ x: p.X / scale, z: p.Y / scale });
const toPath = ring => path(ring.map(point => [point.x, point.z]));

function boolean(subject, clip, type) {
  const op = new Clipper.Clipper();
  op.StrictlySimple = true;
  op.AddPaths(subject, Clipper.PolyType.ptSubject, true);
  if (clip.length) op.AddPaths(clip, Clipper.PolyType.ptClip, true);
  const result = new Clipper.PolyTree();
  op.Execute(type, result, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return Clipper.JS.PolyTreeToExPolygons(result);
}

const intersection = (subject, clip) => boolean(subject, clip, Clipper.ClipType.ctIntersection);
const difference = (subject, clip) => boolean(subject, clip, Clipper.ClipType.ctDifference);

function offset(paths, amount) {
  if (Math.abs(amount) < .001) return paths;
  const op = new Clipper.ClipperOffset(2, .02 * scale);
  op.AddPaths(paths, Clipper.JoinType.jtRound, Clipper.EndType.etClosedPolygon);
  const result = new Clipper.Paths();
  op.Execute(result, amount * scale);
  return result;
}

function soften(paths, radius) {
  const area = areaOf(paths);
  if (!area) return [];
  // Round convex tips. Reduce the fillet for narrow cells rather than erasing their smallest branches.
  for (let r = radius; r >= .08; r *= .55) {
    const core = offset(paths, -r);
    if (areaOf(core) < area * .18) continue;
    const rounded = intersection(offset(core, r), paths).flatMap(ringsOf);
    if (areaOf(rounded) >= area * .7) return rounded;
  }
  return paths;
}

export function projectedFootprint(triangles) {
  const paths = [];
  for (const triangle of triangles) {
    const ring = path(triangle);
    const area = Clipper.Clipper.Area(ring);
    if (!area) continue;
    if (area < 0) ring.reverse();
    paths.push(ring);
  }
  const outline = boolean(paths, [], Clipper.ClipType.ctUnion).flatMap(ringsOf);
  return Clipper.Clipper.CleanPolygons(outline, .025 * scale).filter(ring => ring.length >= 3)
    .map(ring => ring.map(xy));
}

function podiumSlabs(outline, limits, courtyards, top, config, sample, frontage = null) {
  const { x, z, grade, color, podiumHeight, podiumTiers, podiumSpread } = config;
  const slabs = [];
  const height = podiumHeight / podiumTiers;
  for (let tier = 0; tier < podiumTiers; tier++) {
    const spread = podiumSpread * (1 - tier / podiumTiers);
    const expanded = tier === 0 && frontage ? frontage : offset(outline, spread);
    const bounded = limits ? intersection(expanded, limits).flatMap(ringsOf) : expanded;
    const contours = difference(bounded, courtyards);
    const level = top - (podiumTiers - tier) * height;
    for (const part of contours) {
      if (areaOf(ringsOf(part)) < .04) continue;
      const [polygon, ...holes] = ringsOf(part).map(ring => ring.map(xy));
      let y = level;
      if (tier === 0) {
        for (const ring of [polygon, ...holes]) for (const [index, a] of ring.entries()) {
          const b = ring[(index + 1) % ring.length];
          const steps = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 3);
          for (let i = 0; i < steps; i++) {
            y = Math.min(y, sample(a.x + (b.x - a.x) * i / steps, a.z + (b.z - a.z) * i / steps, grade) - .08);
          }
        }
      }
      const slabHeight = level + height - y;
      for (const ring of [polygon, ...holes]) for (const point of ring) point.roof = slabHeight;
      slabs.push({ x, y, z, polygon, holes, height: slabHeight, color, faceted: true, tier });
    }
  }
  return slabs;
}

export function layeredPodium(rings, top, config, sample) {
  const outline = rings.map(toPath);
  const courtyards = boolean(outline, [], Clipper.ClipType.ctUnion).flatMap(part => part.holes);
  return podiumSlabs(outline, null, courtyards, top, config, sample);
}

export function buildCells(partition) {
  return new Map(partition.cells.map(source => {
    const { rings } = source;
    const paths = rings.map(path);
    const xs = rings[0].map(coord => coord[0]), zs = rings[0].map(coord => coord[1]);
    const box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    return [source.id, { ...source, paths, box, center: { x: source.center[0], z: source.center[1] },
      inCell(x, z) {
        if (x < box[0] || x > box[2] || z < box[1] || z > box[3]) return false;
        const point = { X: Math.round(x * scale), Y: Math.round(z * scale) };
        return Clipper.Clipper.PointInPolygon(point, paths[0]) !== 0
          && !paths.slice(1).some(ring => Clipper.Clipper.PointInPolygon(point, ring) === 1);
      },
    }];
  }));
}

function randomSequence(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

function axes(outline, center, turn) {
  let xx = 0, zz = 0, xz = 0;
  // Weight by boundary length so triangulation and dense turns in the source do not steer the split axis.
  for (let i = 0; i < outline.length; i++) {
    const a = xy(outline[i]), b = xy(outline[(i + 1) % outline.length]);
    const w = Math.hypot(b.x - a.x, b.z - a.z);
    const u = (a.x + b.x) / 2 - center.x, v = (a.z + b.z) / 2 - center.z;
    xx += w * u * u;
    zz += w * v * v;
    xz += w * u * v;
  }
  const angle = Math.atan2(2 * xz, xx - zz) / 2 + turn * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  return {
    local: ({ x, z }) => [c * (x - center.x) + s * (z - center.z), -s * (x - center.x) + c * (z - center.z)],
    world: (u, v) => [center.x + c * u - s * v, center.z + s * u + c * v],
  };
}

function localBounds(paths, basis) {
  return paths.flat().reduce(([u0, u1, v0, v1], point) => {
    const [u, v] = basis.local(xy(point));
    return [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
  }, [Infinity, -Infinity, Infinity, -Infinity]);
}

function hasModuleSpace(paths, width) {
  return areaOf(paths) >= width ** 2 && areaOf(offset(paths, -width / 2)) > .05;
}

function locateCut(lo, hi, area, cut, precision = .025) {
  for (let i = 0; i < 11 && hi - lo > precision; i++) {
    const mid = (lo + hi) / 2;
    if (cut(mid) < area) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function balancedPieces(parents, basis, config, seam, rand) {
  const swap = { local: point => basis.local(point).reverse(), world: (u, v) => basis.world(v, u) };
  const minimum = (config.minModuleWidth + seam) ** 2;
  return boolean(parents, [], Clipper.ClipType.ctUnion).flatMap(piece => {
    const count = Math.min(config.density, Math.floor(areaOf(ringsOf(piece)) / minimum));
    return divide(piece, count);
  });

  function divide(piece, count) {
    if (count < 2) return [piece];
    const rings = ringsOf(piece);
    const area = areaOf(rings);
    const first = Math.floor(count / 2);
    const share = (first + (rand() - .5) * config.diversity / 250) / count;
    const [u0, u1, v0, v1] = localBounds(rings, basis);
    const directions = u1 - u0 >= v1 - v0 ? [basis, swap] : [swap, basis];
    for (const direction of directions) {
      const [lo, hi, start, end] = localBounds(rings, direction);
      const margin = Math.max(hi - lo, end - start) + 2;
      const deflect = Math.min(end - start, (hi - lo) / count) * config.bend / 100 * .3;
      const clip = u => {
        const seam = config.detail === 'faceted' ? [[u - deflect, start - 1], [u + deflect, end + 1]]
          : [[u, start - 1], [u + deflect, (start + end) / 2], [u, end + 1]];
        return path([[lo - margin, start - 1], ...seam, [lo - margin, end + 1]].map(([x, z]) => direction.world(x, z)));
      };
      const u = locateCut(lo - Math.abs(deflect), hi + Math.abs(deflect), area * share,
        value => areaOf(intersection(rings, [clip(value)]).flatMap(ringsOf)));
      const cutter = clip(u);
      const a = intersection(rings, [cutter]), b = difference(rings, [cutter]);
      // A cut across a concave tip can create islands. Try the other direction before accepting a smaller split count.
      if (a.length !== 1 || b.length !== 1) continue;
      if ([a[0], b[0]].some(part => !hasModuleSpace(ringsOf(part), config.minModuleWidth))) continue;
      return [...divide(a[0], first), ...divide(b[0], count - first)];
    }
    return [piece];
  }
}

function masks(parents, config, basis, uMin, uMax, vMin, vMax, gap, rand) {
  if (config.split === 'continuous') return [];
  const span = uMax - uMin, depth = vMax - vMin;
  const area = areaOf(parents);
  const minimum = (config.minModuleWidth + gap) ** 2;
  const limit = Math.min(config.density, Math.max(1, Math.floor(area / minimum)));
  const countFor = (available, request = limit) => Math.min(request, Math.max(1, Math.floor(available / minimum)));
  if (limit < 2) return [];
  const radius = Math.hypot(Math.max(Math.abs(uMin), Math.abs(uMax)), Math.max(Math.abs(vMin), Math.abs(vMax))) * 1.3 + 5;
  const diversity = config.diversity / 100;
  const bend = config.bend / 100;
  const fractions = n => Array.from({ length: n - 1 }, (_, i) => (i + 1 + (rand() - .5) * diversity * .55) / n);
  if (config.split === 'fan') {
    const n = countFor(area);
    if (n === 1) return [];
    const sector = (start, end) => {
      const ring = [basis.world(0, 0)];
      const steps = Math.max(2, Math.ceil((end - start) * 24));
      for (let step = 0; step <= steps; step++) {
        const angle = (start + (end - start) * step / steps) * Math.PI * 2;
        ring.push(basis.world(Math.cos(angle) * radius, Math.sin(angle) * radius));
      }
      return path(ring);
    };
    const angles = [0, ...fractions(n).map(fraction => locateCut(0, 1, area * fraction,
      angle => areaOf(intersection(parents, [sector(0, angle)]).flatMap(ringsOf)), .0008)), 1];
    return angles.slice(1).map((end, i) => sector(angles[i], end));
  }
  const output = [];
  const rows = config.split === 'bands' || area < minimum * 3 || depth < (config.minModuleWidth + gap) * 2 ? 1 : 2;
  const vPad = depth + 3, uPad = span + 3;
  function cut(u) {
    const steps = config.detail === 'faceted' ? 8 : 20;
    return Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      return basis.world(u + Math.sin(t * Math.PI * 2) * bend * Math.min(span, depth) * .26, vMin - vPad + (depth + 2 * vPad) * t);
    });
  }
  const left = cut(uMin - uPad);
  const right = cut(uMax + uPad);
  const drift = Math.abs(bend) * Math.min(span, depth) * .26;
  const half = (center, outside) => {
    const steps = config.detail === 'faceted' ? 16 : 48;
    const curve = Array.from({ length: steps + 1 }, (_, j) => {
      const u = uMin - uPad + (span + 2 * uPad) * j / steps;
      const t = Math.min(1, Math.max(0, (u - uMin) / span));
      return basis.world(u, center + depth * bend * .20 * Math.sin(t * Math.PI * 2));
    });
    return path([...curve, basis.world(uMax + uPad, outside), basis.world(uMin - uPad, outside)]);
  };
  const cross = rows === 2 ? locateCut(vMin - depth * .2, vMax + depth * .2, area / 2,
    value => areaOf(intersection(parents, [half(value, vMin - vPad)]).flatMap(ringsOf))) : 0;
  for (let row = 0; row < rows; row++) {
    let rowMask, rowRings = parents;
    if (rows === 2) {
      rowMask = half(cross, row === 0 ? vMin - vPad : vMax + vPad);
      rowRings = intersection(parents, [rowMask]).flatMap(ringsOf);
    }
    const rowArea = areaOf(rowRings);
    if (rowArea < 2) continue;
    const n = countFor(rowArea, rows === 1 ? limit : Math.floor((limit + row) / 2));
    const stagger = row && config.split === 'staggered' ? .16 / n : 0;
    const curves = [left, ...fractions(n).map(fraction => {
      const u = locateCut(uMin - drift, uMax + drift, (fraction + stagger) * rowArea, value =>
        areaOf(intersection(rowRings, [path([...left, ...cut(value).reverse()])]).flatMap(ringsOf)));
      return cut(u);
    }), right];
    for (let i = 0; i < n; i++) {
      const band = path([...curves[i], ...curves[i + 1].slice().reverse()]);
      if (rowMask) output.push(...intersection([band], [rowMask]).map(piece => piece.outer));
      else output.push(band);
    }
  }
  return output;
}

function simplifyRing(ring, tolerance) {
  const start = ring[0];
  let opposite = 1, distance = 0;
  for (let i = 1; i < ring.length; i++) {
    const d = (ring[i].X - start.X) ** 2 + (ring[i].Y - start.Y) ** 2;
    if (d > distance) { distance = d; opposite = i; }
  }
  const vertices = [...ring, start];
  const reduced = [start];
  simplify(0, opposite);
  simplify(opposite, ring.length);
  reduced.pop();
  return reduced.length >= 3 ? reduced : ring;

  function simplify(first, last) {
    const a = vertices[first], b = vertices[last];
    const dx = b.X - a.X, dy = b.Y - a.Y, length = dx ** 2 + dy ** 2;
    let max = tolerance ** 2, index = first;
    for (let i = first + 1; i < last; i++) {
      const { X, Y } = vertices[i];
      const t = Math.max(0, Math.min(1, ((X - a.X) * dx + (Y - a.Y) * dy) / (length || 1)));
      const error = (X - a.X - dx * t) ** 2 + (Y - a.Y - dy * t) ** 2;
      if (error > max) { max = error; index = i; }
    }
    if (index > first) {
      simplify(first, index);
      simplify(index, last);
    } else reduced.push(b);
  }
}

const turnAt = (a, b, c) => (b.X - a.X) * (c.Y - b.Y) - (b.Y - a.Y) * (c.X - b.X);

function convexWidthAtLeast(ring, width) {
  return ring.every((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const dx = b.X - a.X, dy = b.Y - a.Y;
    return Math.max(...ring.map(p => Math.abs(dx * (p.Y - a.Y) - dy * (p.X - a.X)))) >= width * scale * Math.hypot(dx, dy);
  });
}

function fitsMassingWidth(polygon, width) {
  if (hasModuleSpace(ringsOf(polygon), width)) return true;
  if (polygon.holes.length) return false;
  const ring = polygon.outer;
  const direction = Math.sign(Clipper.Clipper.Area(ring));
  return ring.every((a, i) => direction * turnAt(a, ring[(i + 1) % ring.length], ring[(i + 2) % ring.length]) >= 0)
    && convexWidthAtLeast(ring, width);
}

function fitBlock(outline, area, width) {
  const direction = Math.sign(Clipper.Clipper.Area(outline));
  const convex = points => points.every((point, i) => direction * turnAt(point, points[(i + 1) % points.length], points[(i + 2) % points.length]) > 1);
  if (outline.length <= 4 && convex(outline)) return convexWidthAtLeast(outline, width) ? { outer: outline, holes: [] } : null;

  let tolerance = Math.max(.09, Math.sqrt(area) * .019) * scale;
  let points = outline;
  for (let i = 0; i < 10 && points.length > 20; i++) {
    points = simplifyRing(outline, tolerance);
    tolerance *= 1.4;
  }
  if (points.length > 20) points = Array.from({ length: 20 }, (_, i) => points[Math.floor(i * points.length / 20)]);
  const valid = points.map((a, i) => points.map((b, j) => i !== j && [.25, .5, .75].every(t =>
    Clipper.Clipper.PointInPolygon({ X: a.X + (b.X - a.X) * t, Y: a.Y + (b.Y - a.Y) * t }, outline) !== 0)));
  const candidates = [];
  function rank(indices) {
    if (!indices.every((i, j) => valid[i][indices[(j + 1) % indices.length]])) return;
    const ring = indices.map(i => points[i]);
    if (!convex(ring)) return;
    const size = areaOf([ring]);
    if (size < 2 || (width && !convexWidthAtLeast(ring, width))) return;
    const shortest = Math.min(...ring.map((p, i) => Math.hypot(p.X - ring[(i + 1) % ring.length].X, p.Y - ring[(i + 1) % ring.length].Y) / scale));
    const shape = Math.min(1, shortest / (Math.sqrt(size) * .19));
    candidates.push({ ring, score: size * (.90 + .10 * shape) * (ring.length === 4 ? 1 : .95) });
  }
  for (let a = 0; a < points.length - 2; a++) for (let b = a + 1; b < points.length - 1; b++) {
    for (let c = b + 1; c < points.length; c++) {
      rank([a, b, c]);
      for (let d = c + 1; d < points.length; d++) rank([a, b, c, d]);
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const fit = candidates.find(({ ring }) => areaOf(difference([ring], [outline]).flatMap(ringsOf)) <= .001);
  return fit ? { outer: fit.ring, holes: [] } : null;
}

function blockFootprints(piece, basis, gap, width = 0, depth = 0) {
  const rings = ringsOf(piece);
  const area = areaOf(rings);
  if (area < 2) return [];
  const fit = piece.holes.length ? null : fitBlock(piece.outer, area, width);
  const fittedArea = fit ? areaOf([fit.outer]) : 0;
  if (fit && (fittedArea >= area * .68 || depth >= 2 || area < 14)) return [fit];
  if (depth >= 6) return fit ? [fit] : [];

  const [u0, u1, v0, v1] = localBounds(rings, basis);
  const hole = piece.holes.at(0);
  const [a, b, c, d] = hole ? localBounds([hole], basis) : [u0, u1, v0, v1];
  const u = (a + b) / 2, v = (c + d) / 2;
  const candidates = u1 - u0 >= v1 - v0 ? ['u', 'v'] : ['v', 'u'];
  for (const axis of candidates) {
    const cutter = path([[u0 - 1, v0 - 1], [axis === 'u' ? u : u1 + 1, v0 - 1],
      [axis === 'u' ? u : u1 + 1, axis === 'v' ? v : v1 + 1], [u0 - 1, axis === 'v' ? v : v1 + 1]]
      .map(([x, z]) => basis.world(x, z)));
    const halves = [intersection(rings, [cutter]), difference(rings, [cutter])];
    if (halves.some(side => areaOf(side.flatMap(ringsOf)) < Math.max(2, width ** 2))) continue;
    const blocks = halves.flat().flatMap(part => {
      const separated = gap > .01 ? offset(ringsOf(part), -gap / 2) : ringsOf(part);
      return boolean(separated, [], Clipper.ClipType.ctUnion).flatMap(item => blockFootprints(item, basis, gap, width, depth + 1));
    });
    if (blocks.length && (!fit || areaOf(blocks.flatMap(ringsOf)) > fittedArea * 1.18)) return blocks;
  }
  return fit ? [fit] : [];
}

export function blockFaces(corners) {
  const base = Array.from({ length: corners }, (_, i) => i);
  const roof = base.map(i => i + corners).reverse();
  const walls = base.map((i) => {
    const j = (i + 1) % corners;
    return [i, i + corners, j + corners, j];
  });
  return [base, roof, ...walls];
}

function fitRoofPlane(outline, target, level, minimumHeight) {
  const count = outline.length;
  const x = outline.reduce((sum, p) => sum + p.x, 0) / count;
  const z = outline.reduce((sum, p) => sum + p.z, 0) / count;
  const roof = outline.map(target);
  const mean = roof.reduce((sum, y) => sum + y, 0) / count;
  let xx = 0, zz = 0, xz = 0, xy = 0, zy = 0;
  for (const [i, point] of outline.entries()) {
    const dx = point.x - x, dz = point.z - z, dy = roof[i] - mean;
    xx += dx * dx;
    zz += dz * dz;
    xz += dx * dz;
    xy += dx * dy;
    zy += dz * dy;
  }
  const det = xx * zz - xz * xz;
  let sx = !level && det > 1e-9 ? (zz * xy - xz * zy) / det : 0;
  let sz = !level && det > 1e-9 ? (xx * zy - xz * xy) / det : 0;
  const limiter = Math.max(1, Math.hypot(sx, sz) / 1.15);
  sx /= limiter;
  sz /= limiter;
  const slope = point => (point.x - x) * sx + (point.z - z) * sz;
  const datum = Math.max(mean, minimumHeight - Math.min(...outline.map(slope)));
  return point => datum + slope(point);
}

function roofField(config, basis, cellBounds, pieceBounds, nominal, height, minimumHeight) {
  if (config.roofStyle === 'level' || config.roofFlow === 0) return null;
  const [u0, u1, v0, v1] = cellBounds;
  const [a, b, c, d] = pieceBounds;
  const twist = (config.roofTwist ?? 25) / 100;
  const strength = nominal * config.roofFlow / 100;

  function relief(x, z) {
    const u = (x - u0) / (u1 - u0), v = (z - v0) / (v1 - v0);
    const s = (x - a) / Math.max(.1, b - a), t = (z - c) / Math.max(.1, d - c);
    const along = 2 * u - 1, across = 2 * v - 1;
    const roll = twist * along * across;
    if (config.roofStyle === 'saddle') {
      return .42 * (along ** 2 - across ** 2) + .55 * roll
        + .38 * ((s - .5) ** 2 - (t - .5) ** 2) + .28 * twist * (s - .5) * (t - .5);
    }
    const ridge = .5 + .16 * Math.sin(2 * Math.PI * u - .6) + .26 * twist * along;
    const side = v - ridge;
    if (config.roofStyle === 'canopy') {
      return .62 * Math.sin(Math.PI * u) - 1.16 * side ** 2 + .31 * roll
        + .40 * Math.sin(Math.PI * s) * Math.sin(Math.PI * t);
    }
    return .44 * Math.sin(2 * Math.PI * (u - .10) + twist * across * .9) - 1.35 * side ** 2 + .43 * roll
      + .25 * Math.sin(Math.PI * s) + .23 * Math.sin(Math.PI * (t + .34 * twist * (s - .5)));
  }

  const midpoint = relief((a + b) / 2, (c + d) / 2);
  return point => Math.max(minimumHeight, height + strength * (relief(...basis.local(point)) - midpoint));
}

function sharedBlockRoof(config, basis, bounds, nominal, datum, profileAt) {
  const [u0, u1, v0, v1] = bounds;
  const twist = (config.roofTwist ?? 25) / 100;
  const flow = config.roofStyle === 'level' ? 0 : config.roofFlow / 100;
  const spread = config.heightVariation / 100;
  const phase = randomSequence(config.seed >>> 0)() * Math.PI * 2;
  return point => {
    const [x, z] = basis.local(point);
    const u = (x - u0) / (u1 - u0), v = (z - v0) / (v1 - v0);
    const along = 2 * u - 1, across = 2 * v - 1;
    const roll = twist * along * across;
    const ridge = across - .33 * twist * Math.sin(Math.PI * along);
    const shape = config.roofStyle === 'saddle' ? .33 * (along ** 2 - across ** 2) + .39 * roll
      : config.roofStyle === 'canopy' ? .38 * Math.sin(Math.PI * u) - .30 * ridge ** 2 + .24 * roll
        : .34 * Math.sin(2 * Math.PI * (u - .10) + twist * across * .8) - .23 * ridge ** 2 + .24 * roll;
    const variation = .58 * spread * Math.sin(Math.PI * u + phase);
    return datum + nominal * (profileAt(u) + flow * shape + variation);
  };
}

// Add roof vertices within existing cap triangles. The outline and courtyard edges remain shared with the walls.
export function refineRoof(caps, outline, roofAt, limit) {
  if (!roofAt || !limit) return { points: outline, faces: caps };
  const points = outline.slice(), faces = caps.slice();
  const cross = (a, b, c) => Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
  const totalArea = caps.reduce((sum, [a, b, c]) => sum + cross(points[a], points[b], points[c]) / 2, 0);
  for (let i = 0; i < limit; i++) {
    let best;
    for (const [index, face] of faces.entries()) {
      const [a, b, c] = face.map(vertex => points[vertex]);
      const area = cross(a, b, c) / 2;
      if (area < Math.max(.15, totalArea * .012)) continue;
      const center = { x: (a.x + b.x + c.x) / 3, z: (a.z + b.z + c.z) / 3 };
      const roof = roofAt(center);
      const difference = Math.abs(roof - (a.roof + b.roof + c.roof) / 3);
      const score = difference * Math.sqrt(area);
      if (difference >= .09 && (!best || score > best.score)) best = { index, center, roof, score };
    }
    if (!best) break;
    const [a, b, c] = faces[best.index];
    const tip = points.push({ ...best.center, roof: best.roof }) - 1;
    faces.splice(best.index, 1, [a, b, tip], [b, c, tip], [c, a, tip]);
  }
  return { points, faces };
}

export function generateMassing(cell, config, sample, palette) {
  const result = { masses: [], frontages: [], podiums: [], envelope: [], availableArea: 0, builtArea: 0 };
  if (!config) return result;
  config = { ...config, minModuleWidth: Math.max(minMassingWidth, config.minModuleWidth ?? 6) };
  const rand = randomSequence(config.seed >>> 0);
  result.availableArea = areaOf(cell.paths);
  if (result.availableArea < 3) return result;

  const podium = config.podium ?? 'solid';
  const hasFrontage = podium === 'frontage';
  const hasPodium = podium === 'layered';
  const hasRaisedBase = hasFrontage || hasPodium;
  let parents = soften(cell.paths, config.roundness);
  let upperLimit;
  if (hasRaisedBase) {
    const span = Math.min(cell.box[2] - cell.box[0], cell.box[3] - cell.box[1]);
    const fillInset = (1 - config.occupancy / 100) * Math.min(span / 2, Math.sqrt(result.availableArea) / 2);
    upperLimit = offset(parents, -fillInset);
  }
  if (config.envelope === 'courtyard' || config.courtyards === 'cell' || config.courtyards === 'both') {
    const inner = offset(parents, -config.courtDepth);
    if (areaOf(inner) >= 4) parents = difference(parents, inner).flatMap(ringsOf);
  }
  result.envelope = parents.map(ring => ring.map(xy));
  if (!parents.length) return result;

  const basis = axes(cell.paths[0], cell.center, config.turn);
  const bounds = localBounds(parents, basis);
  const [uMin, uMax, vMin, vMax] = bounds;
  if (Math.min(uMax - uMin, vMax - vMin) < .1) return result;
  const layout = config.envelope === 'clusters' && config.split === 'continuous' ? { ...config, split: 'staggered' } : config;
  const seam = config.seam * (config.envelope === 'clusters' ? 1.65 : 1);
  const splitMasks = layout.split === 'balanced' ? [] : masks(parents, layout, basis, uMin, uMax, vMin, vMax, seam, rand);
  const clipped = layout.split === 'balanced' ? balancedPieces(parents, basis, config, seam, rand)
    : splitMasks.length ? splitMasks.flatMap(mask => intersection(parents, [mask])) : boolean(parents, [], Clipper.ClipType.ctUnion);
  const split = layout.split === 'balanced' ? clipped.length > 1 : splitMasks.length > 0;
  const simpler = () => config.density > 2 ? generateMassing(cell, { ...config, density: Math.floor(config.density * .7) }, sample, palette)
    : generateMassing(cell, { ...config, split: 'continuous', envelope: 'contour' }, sample, palette);
  const block = config.detail === 'faceted';
  const softenSeam = config.pieceRoundness ?? config.roundness * .65;
  const nominal = Math.max(minMassingHeight, config.height) * (1 - (config.riverReduction ?? 0));
  const frontageHeight = Math.max(minMassingHeight, Math.min(config.frontageHeight ?? minMassingHeight, nominal * .72));
  const minimumRoof = hasFrontage ? frontageHeight + .15 : minMassingHeight;
  const podiumHeight = Math.max(minMassingHeight, config.podiumHeight);
  const upperStep = Math.min(2.4, Math.max(.8, (nominal - frontageHeight) * .22));
  const color = palette[config.use][1];
  const width = split || hasModuleSpace(parents, config.minModuleWidth) ? config.minModuleWidth : minMassingWidth;
  const fit = (shapes, minimum) => block ? shapes.flatMap(shape => blockFootprints(shape, basis, Math.min(.35, seam * .18), minimum))
    : shapes.filter(shape => fitsMassingWidth(shape, minimum));
  const final = [];
  const frontage = [];
  for (const piece of clipped) {
    const raw = ringsOf(piece);
    // Space neighboring modules at their shared cuts, while holding the parcel edge.
    const neighbors = split && seam > .01 ? difference(parents, raw).flatMap(ringsOf) : [];
    const spaced = neighbors.length ? difference(raw, offset(neighbors, seam / 2)).flatMap(ringsOf) : raw;
    const rounded = split ? soften(spaced, softenSeam) : spaced;
    const cleaned = Clipper.Clipper.CleanPolygons(rounded, .025 * scale);
    let polygons = intersection(cleaned, parents);
    if (config.courtyards === 'modules' || config.courtyards === 'both') {
      const within = polygons.flatMap(ringsOf);
      const inner = soften(offset(within, -config.moduleCourtDepth), config.roundness * .45);
      // Open courtyards only in modules with enough contiguous interior for a usable opening.
      if (areaOf(inner) >= 4) polygons = difference(within, inner);
    }
    for (const polygon of polygons) {
      const rings = ringsOf(polygon);
      const area = areaOf(rings);
      if (area < 2) continue;
      const volumes = hasRaisedBase ? intersection(offset(rings, -Math.min(upperStep, Math.sqrt(area) * .1)), upperLimit) : [polygon];
      let upper = fit(volumes, width);
      if (!upper.length && hasRaisedBase) upper = fit([polygon], width);
      if (!upper.length && split) return simpler();
      if (!upper.length && width > minMassingWidth) upper = fit([polygon], minMassingWidth);
      if (width < config.minModuleWidth && !polygon.holes.length && upper.length > 1) {
        upper = [upper.reduce((largest, shape) => areaOf(ringsOf(shape)) > areaOf(ringsOf(largest)) ? shape : largest)];
      }
      if (!upper.length) continue;
      if (hasRaisedBase) frontage.push(polygon);
      final.push(...upper);
    }
  }

  const progress = point => Math.min(1, Math.max(0, (basis.local(point)[0] - uMin) / (uMax - uMin)));
  const profileAt = t => config.depthProfile === 'crest' ? .71 + .46 * Math.sin(Math.PI * t)
    : config.depthProfile === 'terrace' ? .66 + .68 * t : 1;
  const pieces = final.filter(polygon => areaOf(ringsOf(polygon)) >= 2);
  const gradeRings = hasPodium ? [...parents, ...pieces.map(piece => piece.outer)] : [];
  const podiumTop = hasPodium ? gradeRings.reduce((grade, ring) => ring.reduce((high, point) => {
    const { x, z } = xy(point);
    return Math.max(high, sample(x, z, cell.y));
  }, grade), sample(cell.center.x, cell.center.z, cell.y)) + podiumHeight : null;
  let opening, openingAxis;
  const openingShift = config.openingShift ?? 0;
  if (podium === 'passage') {
    openingAxis = axes(cell.paths[0], cell.center, config.turn + (config.openingTurn ?? 0));
    const [lo, hi] = localBounds(parents, openingAxis);
    const half = (config.openingWidth ?? 6) / 2;
    opening = path([[lo - 4, -half], [hi + 4, -half], [hi + 4, half], [lo - 4, half]]
      .map(([x, z]) => openingAxis.world(x, z + openingShift)));
  }
  if (hasFrontage) {
    for (const part of frontage) {
      const area = areaOf(ringsOf(part));
      if (area < .1) continue;
      const [polygon, ...holes] = ringsOf(part).map(ring => ring.map(xy));
      const { x, z } = cell.center;
      const y = sample(x, z, cell.y);
      for (const ring of [polygon, ...holes]) for (const point of ring) {
        const ground = sample(point.x, point.z, cell.y) - y;
        point.base = ground - .08;
        point.roof = ground + frontageHeight;
      }
      result.frontages.push({ x, y, z, polygon, holes, color });
      result.builtArea += area;
    }
  }
  const sharedRoof = block ? sharedBlockRoof(config, basis, bounds, nominal, sample(cell.center.x, cell.center.z, cell.y), profileAt) : null;
  for (const polygon of pieces) {
    const area = areaOf(ringsOf(polygon));
    const loops = ringsOf(polygon).map(ring => ring.map(xy));
    const outline = loops[0];
    const x = outline.reduce((sum, p) => sum + p.x, 0) / outline.length;
    const z = outline.reduce((sum, p) => sum + p.z, 0) / outline.length;
    const t = progress({ x, z });
    const profile = profileAt(t);
    const variation = (rand() * 2 - 1) * config.heightVariation / 100;
    const height = Math.max(minimumRoof, nominal * profile * (1 + variation));
    const grade = Math.max(...outline.map(point => sample(point.x, point.z, cell.y)));
    let roofAt = block ? fitRoofPlane(outline, point => sharedRoof(point) - grade, config.roofStyle === 'level' || config.roofFlow === 0, minimumRoof)
      : roofField(config, basis, bounds, localBounds([polygon.outer], basis), nominal, height, minimumRoof);
    const openingSides = openingAxis ? outline.map(point => openingAxis.local(point)[1] - openingShift) : [];
    const cross = opening && Math.min(...openingSides) < -.15 && Math.max(...openingSides) > .15;
    const voids = cross ? intersection(ringsOf(polygon), [opening]) : [];
    const voidArea = areaOf(voids.flatMap(ringsOf));
    const raised = voidArea > 1.4 && area - voidArea >= Math.max(4, area * .12);
    const openingHeight = raised ? Math.max(2.5, config.podiumHeight) : 0;
    const groundParts = [];
    if (raised) {
      const original = roofAt ?? (() => height);
      const shift = Math.max(-openingHeight, minimumRoof - Math.min(...loops.flat().map(original)));
      roofAt = point => block ? original(point) + shift : Math.max(minimumRoof, original(point) + shift);
      const remnants = difference(ringsOf(polygon), [opening]);
      for (const remnant of block ? remnants.flatMap(p => blockFootprints(p, basis, 0)) : remnants) {
        const supportArea = areaOf(ringsOf(remnant));
        if (supportArea < 2) continue;
        result.builtArea += supportArea;
        const [polygon, ...holes] = ringsOf(remnant).map(ring => ring.map(xy));
        const base = Math.min(...polygon.map(point => sample(point.x, point.z, grade)));
        const roof = grade + openingHeight - base;
        for (const loop of [polygon, ...holes]) for (const point of loop) point.roof = roof;
        groundParts.push({ polygon, holes, x, z, y: base, height: roof, color: palette[config.use][1], block, faceted: block });
      }
    }
    if (!hasRaisedBase && !raised) result.builtArea += area;
    for (const loop of loops) for (const point of loop) {
      point.roof = roofAt?.(point) ?? height;
      if (config.followGround && !hasPodium && !raised) point.base = sample(point.x, point.z, grade) - grade - .08;
    }
    result.masses.push({ x, z, y: podiumTop ?? grade + openingHeight, height: Math.max(roofAt?.({ x, z }) ?? height, ...loops.flat().map(point => point.roof)),
      polygon: outline, holes: loops.slice(1), roofAt, color: palette[config.use][1], faceted: block, block,
      podium: podium === 'passage' && !raised ? 'solid' : podium, screen: config.screen, openness: config.openness,
      groundParts, opening: raised ? voids.map(p => ringsOf(p).map(ring => ring.map(xy))) : [], openingHeight });
  }
  if (hasPodium && pieces.length) {
    const outline = boolean(pieces.flatMap(ringsOf), [], Clipper.ClipType.ctUnion).flatMap(ringsOf);
    const foot = boolean(frontage.flatMap(ringsOf), [], Clipper.ClipType.ctUnion).flatMap(ringsOf);
    result.podiums = podiumSlabs(outline, parents, frontage.flatMap(piece => piece.holes), podiumTop, {
      ...config, ...cell.center, podiumHeight, grade: cell.y, color,
    }, sample, foot);
    result.builtArea = areaOf(foot);
  }
  if (!result.masses.length && split) return simpler();
  return result;
}


function contains(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

export function pathOracle(partition) {
  const step = 10;
  const rows = new Map();
  const areas = Object.values(partition.paths).flat().map(rings => {
    const xs = rings[0].map(([x]) => x), zs = rings[0].map(([, z]) => z);
    const mapped = rings.map(ring => {
      const buckets = new Map();
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if (a[1] === b[1]) continue;
        for (let row = Math.floor(Math.min(a[1], b[1]) / step); row <= Math.floor(Math.max(a[1], b[1]) / step); row++) {
          if (!buckets.has(row)) buckets.set(row, []);
          buckets.get(row).push([a, b]);
        }
      }
      return buckets;
    });
    return { mapped, bounds: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
  });
  for (const area of areas) {
    for (let row = Math.floor(area.bounds[1] / step); row <= Math.floor(area.bounds[3] / step); row++) {
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row).push(area);
    }
  }
  return (x, z) => {
    const row = Math.floor(z / step);
    function within(buckets) {
      let inside = false;
      for (const [[ax, az], [bx, bz]] of buckets.get(row) ?? []) {
        if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
      }
      return inside;
    }
    return (rows.get(row) ?? []).some(({ mapped, bounds }) => x >= bounds[0] && x <= bounds[2]
      && within(mapped[0]) && !mapped.slice(1).some(within));
  };
}

export const mergeDefaults = { width: 9, clearance: 4.5, roofDepth: 3, landing: 3, surface: 'mapped' };

function frontage(forms) {
  return forms.flatMap(form => form.polygon.flatMap((point, index) => {
    const end = form.polygon[(index + 1) % form.polygon.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(end.x - point.x, end.z - point.z) / 4));
    return Array.from({ length: steps }, (_, i) => ({
      x: point.x + (end.x - point.x) * i / steps,
      z: point.z + (end.z - point.z) * i / steps,
      form,
    }));
  }));
}

const outerRing = ring => ring.map(point => [point.x, point.z]);

export function mergeAcrossPath(formsA, formsB, config, onPath, grade) {
  if (!formsA?.length || !formsB?.length) return { error: 'Populate both cells to join their forms.' };
  const from = frontage(formsA), to = frontage(formsB);
  const pairs = [];
  for (const a of from) for (const b of to) {
    const distance = Math.hypot(a.x - b.x, a.z - b.z);
    if (distance > 1 && distance < 70) pairs.push({ a, b, distance });
  }
  pairs.sort((a, b) => a.distance - b.distance);
  let encounteredPath = false;
  const roofY = ({ form, x, z }) => form.y + (form.roofAt?.({ x, z }) ?? Math.min(...form.polygon.map(point => point.roof)));
  for (const { a, b, distance } of pairs.slice(0, 260)) {
    const dx = (b.x - a.x) / distance, dz = (b.z - a.z) / distance;
    const steps = Math.max(3, Math.ceil(distance / .9));
    const ground = [];
    let crossing = 0;
    for (let i = 1; i < steps; i++) {
      const x = a.x + (b.x - a.x) * i / steps, z = a.z + (b.z - a.z) * i / steps;
      for (const side of [0, -.35, .35]) {
        const px = x - dz * side * config.width, pz = z + dx * side * config.width;
        if (onPath(px, pz)) {
          if (side === 0) crossing++;
          ground.push(grade(px, pz));
        }
      }
    }
    if (crossing < Math.max(1, Math.floor(steps * .22))) continue;
    encounteredPath = true;
    const pathY = Math.max(...ground);
    const podium = [a.form.podium, b.form.podium].some(type => type === 'layered' || type === 'passage');
    const level = (config.surface ?? 'mapped') !== 'mapped' || podium ? Math.max(a.form.y, b.form.y) : -Infinity;
    const y = Math.max(pathY + config.clearance, level);
    if (y + config.roofDepth > Math.min(roofY(a), roofY(b)) + .1) continue;
    const doesLand = (form, x, z) => contains(outerRing(form.polygon), x, z)
      && !form.holes.some(hole => contains(outerRing(hole), x, z));
    const aInset = { x: a.x - dx * config.landing, z: a.z - dz * config.landing };
    const bInset = { x: b.x + dx * config.landing, z: b.z + dz * config.landing };
    if (!doesLand(a.form, aInset.x, aInset.z) || !doesLand(b.form, bInset.x, bInset.z)) continue;
    if (y + config.roofDepth > Math.min(roofY({ ...aInset, form: a.form }), roofY({ ...bInset, form: b.form })) + .1) continue;

    const theta = Math.atan2(dz, dx);
    const radius = config.width / 2;
    const faceted = a.form.faceted && b.form.faceted;
    const block = a.form.block && b.form.block;
    let polygon;
    if (block) {
      polygon = [[aInset, -1], [bInset, -1], [bInset, 1], [aInset, 1]].map(([point, side]) =>
        ({ x: point.x - side * dz * radius, z: point.z + side * dx * radius, roof: config.roofDepth }));
    } else {
      const segments = faceted ? 5 : 12;
      polygon = [];
      for (const [point, start] of [[bInset, theta - Math.PI / 2], [aInset, theta + Math.PI / 2]]) {
        for (let index = 0; index <= segments; index++) {
          const angle = start + Math.PI * index / segments;
          polygon.push({ x: point.x + Math.cos(angle) * radius, z: point.z + Math.sin(angle) * radius, roof: config.roofDepth });
        }
      }
    }
    return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y, polygon, holes: [], distance, clearance: y - pathY, color: a.form.color, faceted, block };
  }
  return { error: encounteredPath
    ? 'The span needs room to land and roofs above the passage. Try lower clearance, less overlap, or taller forms.'
    : 'Choose two nearby cells on opposite sides of a mapped path.' };
}
