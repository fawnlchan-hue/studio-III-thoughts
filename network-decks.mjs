import { trianglesOf } from './plan-core.mjs';

const groundTile = 16;
const contactTolerance = .04;
const minimumPavingArea = .00001;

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

function indexFacet(buckets, facet) {
  for (const key of groundTiles(facet.box)) {
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(facet);
  }
}

function* overlappingFacets(buckets, box) {
  const nearby = new Set();
  for (const key of groundTiles(box)) for (const facet of buckets.get(key) ?? []) nearby.add(facet);
  const [west, north, east, south] = box;
  for (const facet of nearby) {
    const [a, b, c, d] = facet.box;
    if (east > a && south > b && west < c && north < d) yield facet;
  }
}

const edgeDistance = ([x, z], [endX, endZ]) => ([u, v]) => (endX - x) * (v - z) - (endZ - z) * (u - x);

function clipToFootprint(ring, vertices) {
  for (let edge = 0; edge < vertices.length && ring.length >= 3; edge++) {
    ring = clipFacet(ring, edgeDistance(vertices[edge], vertices[(edge + 1) % vertices.length]));
  }
  return ring;
}

function facetAt(positions, indices, start) {
  const a = indices[start] * 3, b = indices[start + 1] * 3, c = indices[start + 2] * 3;
  return projectedFacet([positions[a], positions[a + 1], positions[a + 2],
    positions[b], positions[b + 1], positions[b + 2], positions[c], positions[c + 1], positions[c + 2]]);
}

export function deckGroundMask(terrainObjects) {
  const buckets = new Map();
  for (const object of terrainObjects) for (const { p } of trianglesOf(object)) {
    const facet = projectedFacet(p);
    if (facet) indexFacet(buckets, facet);
  }

  return layer => {
    const positions = [], indices = [];
    for (let i = 0; i < layer.triangles.length; i += 3) {
      const deck = facetAt(layer.positions, layer.triangles, i);
      if (!deck) continue;
      for (const facet of overlappingFacets(buckets, deck.box)) {
        // Remove ground only where its surface reaches the top of the deck. Leave the ground under spans intact.
        const cut = clipToFootprint(clipFacet(deck.vertices, point => facet.height(point) - deck.height(point) + contactTolerance), facet.vertices);
        if (cut.length < 3) continue;
        const offset = positions.length / 3;
        for (const [x, z] of cut) positions.push(x, deck.height([x, z]), z);
        for (let j = 1; j < cut.length - 1; j++) indices.push(offset, offset + j, offset + j + 1);
      }
    }
    return { positions, indices };
  };
}

function footprintArea(ring) {
  if (ring.length < 3) return 0;
  const [x, z] = ring[0];
  let twiceArea = 0;
  for (let i = 1; i < ring.length - 1; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[i + 1];
    twiceArea += (ax - x) * (bz - z) - (az - z) * (bx - x);
  }
  return twiceArea / 2;
}

function subtractFootprint(ring, mask) {
  let inside = ring;
  const outside = [];
  for (let i = 0; i < mask.length; i++) {
    const a = mask[i], b = mask[(i + 1) % mask.length];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-8) continue;
    const distance = edgeDistance(a, b);
    const beyond = clipFacet(inside, point => -distance(point));
    if (footprintArea(beyond) > minimumPavingArea) outside.push(beyond);
    inside = clipFacet(inside, distance);
    if (footprintArea(inside) <= 1e-8) return [ring];
  }
  return outside;
}

export function podiumWalkClipper(decks) {
  const mapped = new Map();
  function indexMesh(buckets, mesh) {
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const facet = facetAt(mesh.positions, mesh.indices, i);
      if (facet) indexFacet(buckets, facet);
    }
  }
  for (const deck of decks) indexMesh(mapped, deck);

  return (traced = []) => {
    const custom = new Map(), passages = new Map();
    for (const strip of traced) indexMesh(custom, strip);
    return mesh => {
      const positions = Array.from(mesh.positions), indices = [];
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const walk = facetAt(mesh.positions, mesh.indices, i);
        if (!walk) continue;
        const masks = [...contacts(walk, mapped, .35, 1.15), ...contacts(walk, custom, .35, 1.15), ...contacts(walk, passages, .3, .3)];
        if (!masks.length) {
          indices.push(...mesh.indices.slice(i, i + 3));
          continue;
        }
        let rings = [walk.vertices];
        for (const mask of masks) {
          rings = rings.flatMap(ring => subtractFootprint(ring, mask));
          if (!rings.length) break;
        }
        for (const ring of rings) {
          const start = positions.length / 3;
          for (const [x, z] of ring) positions.push(x, walk.height([x, z]), z);
          for (let j = 1; j < ring.length - 1; j++) {
            if (edgeDistance(ring[0], ring[j])(ring[j + 1]) > 2 * minimumPavingArea) indices.push(start, start + j + 1, start + j);
          }
        }
      }
      const trimmed = { ...mesh, positions, indices };
      indexMesh(passages, trimmed);
      return trimmed;
    };
  };
}

function* contacts(walk, network, below, above) {
  for (const deck of overlappingFacets(network, walk.box)) {
    const rise = point => walk.height(point) - deck.height(point);
    // The deck owns the paving at a junction. Vertically separated paths can still cross.
    let ring = clipFacet(walk.vertices, point => rise(point) + below);
    ring = clipFacet(ring, point => above - rise(point));
    ring = clipToFootprint(ring, deck.vertices);
    if (footprintArea(ring) > minimumPavingArea) yield ring;
  }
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
