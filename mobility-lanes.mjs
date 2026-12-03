import { trianglesOf } from './plan-core.mjs';

export const mobilityDefaults = { enabled: true, width: 3.6 };
const limit = (x, low, high) => Math.max(low, Math.min(high, x));
const smooth = t => t * t * (3 - 2 * t);
const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const length = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function faceForward(ring) {
  const area = ring.reduce((sum, [x, z], i) => {
    const [nx, nz] = ring[(i + 1) % ring.length];
    return sum + x * nz - z * nx;
  }, 0);
  return area < 0 ? ring.reverse() : ring;
}

// Clip each piece of the band to the deck triangles so it sits on the modeled surface at bends and slopes.
function deckProjector(deck) {
  const grid = 8, buckets = new Map();
  function boxes(points) {
    const x = points.map(p => p[0]), z = points.map(p => p[1]);
    const keys = [];
    for (let a = Math.floor(Math.min(...x) / grid); a <= Math.floor(Math.max(...x) / grid); a++) {
      for (let b = Math.floor(Math.min(...z) / grid); b <= Math.floor(Math.max(...z) / grid); b++) keys.push(a + ':' + b);
    }
    return keys;
  }
  const faces = trianglesOf({ ...deck, parts: [{ triangles: deck.triangles }] }).map(({ p, det }) => {
    const corners = [[p[0], p[2]], [p[3], p[5]], [p[6], p[8]]];
    const projected = det > 0 ? corners : [...corners].reverse();
    return { p, det, projected };
  });
  for (const face of faces) for (const key of boxes(face.projected)) {
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(face);
  }
  function clip(subject, triangle) {
    for (let i = 0; i < 3 && subject.length; i++) {
      const a = triangle[i], b = triangle[(i + 1) % 3];
      const result = [];
      for (let j = 0; j < subject.length; j++) {
        const p = subject[j], q = subject[(j + 1) % subject.length];
        const d = cross(a, b, p), e = cross(a, b, q);
        if (d >= 0) result.push(p);
        if ((d >= 0) !== (e >= 0)) {
          const t = d / (d - e);
          result.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
      }
      subject = result;
    }
    return subject;
  }
  return pieces => {
    const positions = [], indices = [], welded = new Map();
    function vertex({ p, det }, x, z) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = p;
      const a = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
      const b = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
      const y = a * ay + b * by + (1 - a - b) * cy + .035;
      const key = [x, y, z].map(value => Math.round(value * 10000)).join(':');
      if (!welded.has(key)) {
        welded.set(key, positions.length / 3);
        positions.push(x, y, z);
      }
      return welded.get(key);
    }
    for (const piece of pieces) for (const face of new Set(boxes(piece).flatMap(key => buckets.get(key) ?? []))) {
      const shape = clip(piece, face.projected);
      for (let i = 1; i < shape.length - 1; i++) {
        const area = cross(shape[0], shape[i], shape[i + 1]);
        if (Math.abs(area) < .00002) continue;
        const corners = area < 0 ? [shape[0], shape[i], shape[i + 1]] : [shape[0], shape[i + 1], shape[i]];
        indices.push(...corners.map(p => vertex(face, ...p)));
      }
    }
    return { positions, indices };
  };
}

function bandRows(sections, from, to, width, deckHeight) {
  const travel = [0];
  for (let i = 1; i < sections.length; i++) travel.push(travel.at(-1) + length(sections[i - 1], sections[i]));
  const fullLength = travel.at(-1);
  const approach = Math.min(12, fullLength * .38);
  const crossJunction = from[2] > 1 && to[2] > 1 && fullLength < 25;
  const rows = sections.map(([x, z, nx, nz, left, right], i) => {
    const span = left + right;
    const margin = Math.min(.40, span * .10);
    const half = Math.min(width / 2, span * .235);
    const junction = Math.min(from[2] > 1 ? travel[i] : Infinity, to[2] > 1 ? fullLength - travel[i] : Infinity);
    const side = smooth(limit(junction / (approach || 1), 0, 1));
    const desired = Math.max(0, left - half - margin);
    const offset = crossJunction ? Math.min(desired, Math.max(0, (fullLength - 5) * .34)) : desired;
    return { x, z, nx, nz, left, right, half, offset: offset * side };
  });
  // Hold the lane to one side along a branch while letting it ease into each shared junction.
  for (let i = 1; i < rows.length; i++) rows[i].offset = Math.min(rows[i].offset, rows[i - 1].offset + (travel[i] - travel[i - 1]) * .94);
  for (let i = rows.length - 2; i >= 0; i--) rows[i].offset = Math.min(rows[i].offset, rows[i + 1].offset + (travel[i + 1] - travel[i]) * .94);
  const center = row => [row.x + row.nx * row.offset, row.z + row.nz * row.offset];
  for (let pass = 0; pass < 6; pass++) {
    let repaired = false;
    for (let i = 1; i < rows.length; i++) {
      const a = center(rows[i - 1]), b = center(rows[i]);
      const count = Math.max(2, Math.ceil(length(a, b) / .55));
      for (let j = 0; j <= count; j++) {
        const t = j / count;
        if (Number.isFinite(deckHeight(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))) continue;
        for (const row of [rows[i - 1], rows[i]]) row.offset *= .45;
        repaired = true;
        break;
      }
    }
    if (!repaired) break;
  }
  return rows.map((row, i) => {
    const { nx, nz, left, right, half, offset } = row;
    const point = i === 0 && from[2] > 1 ? from.slice(0, 2) : i === rows.length - 1 && to[2] > 1 ? to.slice(0, 2) : center(row);
    const band = Math.min(half, Math.max(.035, Math.min(left - offset, right + offset) - .045));
    return { point, left: [point[0] + nx * band, point[1] + nz * band], right: [point[0] - nx * band, point[1] - nz * band] };
  });
}

function ridingRoutes(branches, deckHeight) {
  const atNode = new Map();
  for (const branch of branches) for (const node of [branch.from, branch.to]) {
    if (!atNode.has(node)) atNode.set(node, []);
    atNode.get(node).push(branch);
  }
  return branches.flatMap((first, index) => {
    const taken = new Set([first]);
    const line = first.points.slice();
    let node = first.to, travelled = first.length;
    while (travelled < 135) {
      const next = atNode.get(node).filter(branch => !taken.has(branch));
      if (!next.length) break;
      const branch = next[(index + taken.size) % next.length];
      const forward = branch.from === node;
      line.push(...(forward ? branch.points : branch.points.slice().reverse()).slice(1));
      node = forward ? branch.to : branch.from;
      travelled += branch.length;
      taken.add(branch);
    }
    const points = line.map(([x, z]) => [x, z, deckHeight(x, z) + .039]);
    return travelled > 22 && points.every(p => Number.isFinite(p[2])) ? [{ points, closed: false }] : [];
  });
}

export function buildMobilityLanes(data, width, deckHeight, deck) {
  const rings = [], pieces = [], branches = [];
  for (const [from, to, sections] of data.branches) {
    const rows = bandRows(sections, data.nodes[from], data.nodes[to], width, deckHeight);
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i];
      const quad = [a.left, a.right, b.right, b.left];
      const turns = quad.map((p, j) => cross(p, quad[(j + 1) % 4], quad[(j + 2) % 4]));
      if (turns.every(v => v >= 0) || turns.every(v => v <= 0)) pieces.push(quad);
      else pieces.push([a.left, a.right, b.left], [b.left, a.right, b.right]);
    }
    const points = rows.map(row => row.point);
    branches.push({ from, to, points, length: points.reduce((total, p, i) => total + (i ? length(points[i - 1], p) : 0), 0) });
    rings.push(faceForward([...rows.map(row => row.left), ...rows.map(row => row.right).reverse()]));
  }
  for (const [x, z, degree, clearance] of data.nodes) if (degree > 1) {
    const radius = Math.min(width / 2, clearance * .83);
    const ring = Array.from({ length: 10 }, (_, i) => {
      const angle = i * Math.PI / 5;
      return [x + radius * Math.cos(angle), z + radius * Math.sin(angle)];
    });
    rings.push(ring);
    pieces.push(ring);
  }
  let surface, tracks;
  return { rings, branches,
    get surface() { return surface ??= deckProjector(deck)(pieces); },
    get ridingTracks() { return tracks ??= ridingRoutes(branches, deckHeight); },
  };
}
