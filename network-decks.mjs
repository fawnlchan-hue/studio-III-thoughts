import { trianglesOf } from './plan-core.mjs';

const groundTile = 16;
const contactTolerance = .04;

function projectedFacet([ax, ay, az, bx, by, bz, cx, cy, cz]) {
  const dx = bx - ax, dz = bz - az, ex = cx - ax, ez = cz - az;
  const area = dx * ez - dz * ex;
  if (Math.abs(area) < 1e-6) return null;
  const riseX = ((by - ay) * ez - (cy - ay) * dz) / area;
  const riseZ = (dx * (cy - ay) - ex * (by - ay)) / area;
  const height = ([x, z]) => ay + riseX * (x - ax) + riseZ * (z - az);
  const vertices = area > 0 ? [[ax, az], [bx, bz], [cx, cz]] : [[ax, az], [cx, cz], [bx, bz]];
  const box = [Math.min(ax, bx, cx), Math.min(az, bz, cz), Math.max(ax, bx, cx), Math.max(az, bz, cz)];
  return { vertices, box, height };
}

function* groundTiles(box) {
  const [west, north, east, south] = box.map(value => Math.floor(value / groundTile));
  for (let x = west; x <= east; x++) for (let z = north; z <= south; z++) yield `${x},${z}`;
}

function clipFacet(ring, distance) {
  const clipped = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const start = distance(a), end = distance(b);
    if (start >= 0) clipped.push(a);
    if (start * end < 0) {
      const t = start / (start - end);
      clipped.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return clipped;
}

export function deckGroundMask(terrainObjects) {
  const buckets = new Map();
  for (const object of terrainObjects) for (const { p } of trianglesOf(object)) {
    const facet = projectedFacet(p);
    if (!facet) continue;
    for (const key of groundTiles(facet.box)) {
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(facet);
    }
  }

  return layer => {
    const positions = [], indices = [];
    for (let i = 0; i < layer.triangles.length; i += 3) {
      const deck = projectedFacet(layer.triangles.slice(i, i + 3).flatMap(index => layer.positions.slice(index * 3, index * 3 + 3)));
      if (!deck) continue;
      const ground = new Set();
      for (const key of groundTiles(deck.box)) for (const facet of buckets.get(key) ?? []) ground.add(facet);
      const [west, north, east, south] = deck.box;
      for (const facet of ground) {
        const [a, b, c, d] = facet.box;
        if (east <= a || south <= b || west >= c || north >= d) continue;
        // Remove ground only where its surface reaches the top of the deck. Leave the ground under spans intact.
        let cut = clipFacet(deck.vertices, point => facet.height(point) - deck.height(point) + contactTolerance);
        for (let edge = 0; edge < 3 && cut.length >= 3; edge++) {
          const [x, z] = facet.vertices[edge];
          const [endX, endZ] = facet.vertices[(edge + 1) % 3];
          cut = clipFacet(cut, ([u, v]) => (endX - x) * (v - z) - (endZ - z) * (u - x));
        }
        if (cut.length < 3) continue;
        const offset = positions.length / 3;
        for (const [x, z] of cut) positions.push(x, deck.height([x, z]), z);
        for (let j = 1; j < cut.length - 1; j++) indices.push(offset, offset + j, offset + j + 1);
      }
    }
    return { positions, indices };
  };
}

export function thickenDeck(layer, thickness) {
  const positions = layer.positions.slice(), indices = layer.triangles.slice();
  const topSize = indices.length;
  if (thickness <= 0) return { positions, indices, topSize };

  const count = positions.length / 3;
  const point = index => layer.positions.slice(index * 3, index * 3 + 3);
  function lower(index) {
    const [x, y, z] = point(index);
    return [x, y - thickness, z];
  }
  for (let i = 0; i < count; i++) positions.push(...lower(i));
  for (let i = 0; i < topSize; i += 3) {
    const [a, b, c] = layer.triangles.slice(i, i + 3);
    indices.push(c + count, b + count, a + count);
  }
  for (let i = 0; i < layer.boundary.length; i += 2) {
    const [a, b] = layer.boundary.slice(i, i + 2);
    const offset = positions.length / 3;
    // Separate side vertices keep the surface normals from rolling over the edges.
    positions.push(...point(a), ...point(b), ...lower(a), ...lower(b));
    indices.push(offset, offset + 2, offset + 1, offset + 1, offset + 2, offset + 3);
  }
  return { positions, indices, topSize };
}
