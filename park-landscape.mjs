import * as THREE from 'three';

export const passageClearance = 2.5;
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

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

export function reliefContours({ surface: { positions, indices }, low, high }, elevation) {
  const interval = 2;
  const lines = [];
  for (let level = (Math.floor(low / interval) + 1) * interval; level < high; level += interval) {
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
      if (ends.length !== 2) continue;
      const [[x1, z1], [x2, z2]] = ends;
      if (Math.abs(elevation((x1 + x2) / 2, (z1 + z2) / 2) - level) < .05) lines.push(ends);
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
