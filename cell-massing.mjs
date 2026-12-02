import Clipper from './vendor/clipper.mjs';

const scale = 1000;
const path = ring => ring.map(([x, z]) => ({ X: Math.round(x * scale), Y: Math.round(z * scale) }));
const ringsOf = polygon => [polygon.outer, ...polygon.holes];
const areaOf = paths => Math.abs(paths.reduce((area, ring) => area + Clipper.Clipper.Area(ring), 0)) / scale ** 2;
const xy = p => ({ x: p.X / scale, z: p.Y / scale });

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

function masks(config, basis, uMin, uMax, vMin, vMax, rand) {
  const span = uMax - uMin, depth = vMax - vMin;
  const n = Math.min(config.density, Math.max(1, Math.floor(Math.max(span, depth) / 4)));
  const radius = Math.hypot(Math.max(Math.abs(uMin), Math.abs(uMax)), Math.max(Math.abs(vMin), Math.abs(vMax))) * 1.3 + 5;
  const diversity = config.diversity / 100;
  const bend = config.bend / 100;
  const angles = Array.from({ length: n + 1 }, (_, i) => (i + (i && i < n ? (rand() - .5) * diversity * .7 : 0)) / n);
  if (config.split === 'fan' && n === 1) return [];
  if (config.split === 'fan') {
    return angles.slice(1).map((end, i) => {
      const ring = [basis.world(0, 0)];
      for (let step = 0; step <= 20; step++) {
        const angle = (angles[i] + (end - angles[i]) * step / 20) * Math.PI * 2;
        ring.push(basis.world(Math.cos(angle) * radius, Math.sin(angle) * radius));
      }
      return path(ring);
    });
  }
  if (config.split === 'continuous') return [];
  const cuts = angles.map(fraction => uMin + span * fraction);
  const output = [];
  const rows = config.split === 'bands' ? 1 : 2;
  const vPad = depth + 3, uPad = span + 3;
  const seam = u => {
    const p = Math.min(1, Math.max(0, (u - uMin) / span));
    return (vMin + vMax) / 2 + depth * bend * .20 * Math.sin(p * Math.PI * 2);
  };
  function cut(u) {
    return Array.from({ length: 21 }, (_, i) => {
      const t = i / 20;
      return basis.world(u + Math.sin(t * Math.PI * 2) * bend * Math.min(span, depth) * .26, vMin - vPad + (depth + 2 * vPad) * t);
    });
  }
  for (let row = 0; row < rows; row++) {
    const rowCuts = cuts.map((u, i) => {
      if (i === 0) return u - uPad;
      if (i === n) return u + uPad;
      return row && config.split === 'staggered' ? Math.min(u + span / n * .33, cuts[i + 1] - span / n * .12) : u;
    });
    const curves = rowCuts.map(cut);
    for (let i = 0; i < n; i++) {
      const band = path([...curves[i], ...curves[i + 1].slice().reverse()]);
      if (rows === 1) {
        output.push(band);
        continue;
      }
      const seamPoints = Array.from({ length: 50 }, (_, j) => {
        const u = uMin - uPad + (span + 2 * uPad) * j / 49;
        return basis.world(u, seam(u));
      });
      const outside = row === 0 ? vMin - vPad : vMax + vPad;
      const half = path([...seamPoints, basis.world(uMax + uPad, outside), basis.world(uMin - uPad, outside)]);
      for (const piece of intersection([band], [half])) output.push(piece.outer);
    }
  }
  return output;
}

export function generateMassing(cell, config, sample, palette) {
  const result = { masses: [], envelope: [], availableArea: 0, builtArea: 0 };
  if (!config) return result;
  const rand = randomSequence(config.seed >>> 0);
  // Keep a small precision margin where the rounded ends of a setback meet.
  const outer = offset(cell.paths, -config.setback - .04);
  result.availableArea = areaOf(outer);
  if (result.availableArea < 3) return result;

  const span = Math.min(cell.box[2] - cell.box[0], cell.box[3] - cell.box[1]);
  const fillInset = (1 - config.occupancy / 100) * Math.min(span / 2, Math.sqrt(result.availableArea) / 2);
  let parents = soften(offset(outer, -fillInset), config.roundness);
  if (config.envelope === 'courtyard' || config.courtyards === 'cell' || config.courtyards === 'both') {
    const inner = offset(parents, -config.courtDepth);
    if (areaOf(inner) >= 4) parents = difference(parents, inner).flatMap(ringsOf);
  }
  result.envelope = parents.map(ring => ring.map(xy));
  if (!parents.length) return result;

  const basis = axes(cell.paths[0], cell.center, config.turn);
  const projected = parents.flat().map(point => basis.local(xy(point)));
  const uMin = Math.min(...projected.map(pair => pair[0])), uMax = Math.max(...projected.map(pair => pair[0]));
  const vMin = Math.min(...projected.map(pair => pair[1])), vMax = Math.max(...projected.map(pair => pair[1]));
  if (Math.min(uMax - uMin, vMax - vMin) < .1) return result;
  const layout = config.envelope === 'clusters' && config.split === 'continuous' ? { ...config, split: 'staggered' } : config;
  const splitMasks = masks(layout, basis, uMin, uMax, vMin, vMax, rand);
  const clipped = splitMasks.length ? splitMasks.flatMap(mask => intersection(parents, [mask]))
    : boolean(parents, [], Clipper.ClipType.ctUnion);
  const seam = config.seam * (config.envelope === 'clusters' ? 1.65 : 1);
  const softenSeam = config.pieceRoundness ?? config.roundness * .65;
  const final = [];
  for (const piece of clipped) {
    const raw = ringsOf(piece);
    const spaced = splitMasks.length ? offset(raw, -seam / 2) : raw;
    const rounded = splitMasks.length ? soften(spaced, softenSeam) : spaced;
    const cleaned = Clipper.Clipper.CleanPolygons(rounded, .025 * scale);
    if (config.courtyards === 'modules' || config.courtyards === 'both') {
      const inner = soften(offset(cleaned, -config.moduleCourtDepth), config.roundness * .45);
      // Open courtyards only in modules with enough contiguous interior for a usable opening.
      if (areaOf(inner) >= 4) {
        final.push(...difference(cleaned, inner));
        continue;
      }
    }
    final.push(...boolean(cleaned, [], Clipper.ClipType.ctUnion));
  }

  const progress = point => Math.min(1, Math.max(0, (basis.local(point)[0] - uMin) / (uMax - uMin)));
  const profileAt = t => config.depthProfile === 'crest' ? .71 + .46 * Math.sin(Math.PI * t)
    : config.depthProfile === 'terrace' ? .66 + .68 * t : 1;
  for (const polygon of final) {
    const area = areaOf(ringsOf(polygon));
    if (area < 2) continue;
    const loops = ringsOf(polygon).map(ring => ring.map(xy));
    const outline = loops[0];
    const x = outline.reduce((sum, p) => sum + p.x, 0) / outline.length;
    const z = outline.reduce((sum, p) => sum + p.z, 0) / outline.length;
    const profile = profileAt(progress({ x, z }));
    const variation = (rand() * 2 - 1) * config.heightVariation / 100;
    const nominal = config.height * (1 - (config.riverReduction ?? 0));
    const height = Math.max(2, nominal * profile * (1 + variation));
    const grade = Math.max(...outline.map(point => sample(point.x, point.z, cell.y)));
    for (const loop of loops) for (const point of loop) {
      point.roof = Math.max(2, height + nominal * (profileAt(progress(point)) - profile) * config.roofFlow / 100);
    }
    result.builtArea += area;
    result.masses.push({ x, z, y: grade, height: Math.max(...outline.map(point => point.roof)), polygon: outline, holes: loops.slice(1), color: palette[config.use][1] });
  }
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

export const mergeDefaults = { width: 9, clearance: 4.5, roofDepth: 3, landing: 3 };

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
    const y = Math.max(...ground) + config.clearance;
    const roofY = form => form.y + Math.min(...form.polygon.map(point => point.roof));
    if (y + config.roofDepth > Math.min(roofY(a.form), roofY(b.form)) + .1) continue;
    const doesLand = (form, x, z) => contains(outerRing(form.polygon), x, z)
      && !form.holes.some(hole => contains(outerRing(hole), x, z));
    const aInset = { x: a.x - dx * config.landing, z: a.z - dz * config.landing };
    const bInset = { x: b.x + dx * config.landing, z: b.z + dz * config.landing };
    if (!doesLand(a.form, aInset.x, aInset.z) || !doesLand(b.form, bInset.x, bInset.z)) continue;

    const theta = Math.atan2(dz, dx);
    const radius = config.width / 2;
    const polygon = [];
    for (const [point, start] of [[bInset, theta - Math.PI / 2], [aInset, theta + Math.PI / 2]]) {
      for (let index = 0; index <= 12; index++) {
        const angle = start + Math.PI * index / 12;
        polygon.push({ x: point.x + Math.cos(angle) * radius, z: point.z + Math.sin(angle) * radius,
          roof: config.roofDepth });
      }
    }
    return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y, polygon, holes: [], distance, color: a.form.color };
  }
  return { error: encounteredPath
    ? 'The span needs room to land and roofs above the passage. Try lower clearance, less overlap, or taller forms.'
    : 'Choose two nearby cells on opposite sides of a mapped path.' };
}
