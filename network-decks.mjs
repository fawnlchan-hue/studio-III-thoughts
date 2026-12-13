import { trianglesOf } from './plan-core.mjs';
import Clipper from './vendor/clipper.mjs';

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
  return { vertices, box, height, minY: Math.min(ay, by, cy), maxY: Math.max(ay, by, cy) };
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

// Cut terrain triangles at the actual intersection with the paving. Ground below a deck stays intact.
export function groundBelowDecks(layers) {
  const buckets = new Map(), edges = new Map();
  for (const { positions, triangles, boundary } of layers) {
    const rim = new Set();
    if (boundary) {
      for (let i = 0; i < boundary.length; i += 2) rim.add(deckEdgeKey(boundary[i], boundary[i + 1]));
    } else {
      for (let i = 0; i < triangles.length; i += 3) {
        for (const [a, b] of triangleEdges(triangles, i)) {
          const key = deckEdgeKey(a, b);
          if (!rim.delete(key)) rim.add(key);
        }
      }
    }
    for (let i = 0; i < triangles.length; i += 3) {
      const deck = facetAt(positions, triangles, i);
      if (!deck) continue;
      indexFacet(buckets, deck);
      for (const [a, b, c] of triangleEdges(triangles, i)) {
        if (!rim.delete(deckEdgeKey(a, b))) continue;
        const p = [positions[a * 3], positions[a * 3 + 2]], q = [positions[b * 3], positions[b * 3 + 2]];
        const inside = [positions[c * 3], positions[c * 3 + 2]];
        const direction = Math.sign(edgeDistance(p, q)(inside));
        const dx = q[0] - p[0], dz = q[1] - p[1], length = Math.hypot(dx, dz);
        if (length < .002) continue;
        const offset = direction * .0001 / length;
        indexFacet(edges, { p, q, deck, outward: [dz * offset, -dx * offset], box: [
          Math.min(p[0], q[0]) - .001, Math.min(p[1], q[1]) - .001,
          Math.max(p[0], q[0]) + .001, Math.max(p[1], q[1]) + .001,
        ] });
      }
    }
  }
  return (source, originalIndices, closeCuts = true) => {
    const positions = [], indices = [];
    const walls = { positions: [], indices: [] };
    for (let i = 0; i < originalIndices.length; i += 3) {
      const facet = facetAt(source, originalIndices, i);
      if (!facet) {
        const start = positions.length / 3;
        for (let j = 0; j < 3; j++) {
          const offset = originalIndices[i + j] * 3;
          positions.push(source[offset], source[offset + 1], source[offset + 2]);
        }
        indices.push(start, start + 1, start + 2);
        continue;
      }
      let pieces = [facet.vertices];
      for (const deck of overlappingFacets(buckets, facet.box)) {
        if (facet.maxY < deck.minY - contactTolerance) continue;
        const abovePaving = clipFacet(deck.vertices, point => facet.height(point) - deck.height(point) + contactTolerance);
        if (footprintArea(abovePaving) <= minimumPavingArea) continue;
        pieces = pieces.flatMap(piece => subtractFootprint(piece, abovePaving));
        if (!pieces.length) break;
      }
      for (const piece of pieces) {
        const start = positions.length / 3;
        for (const point of piece) positions.push(point[0], facet.height(point), point[1]);
        for (let j = 1; j < piece.length - 1; j++) indices.push(start, start + j + 1, start + j);
      }
      if (closeCuts && pieces.length) for (const edge of overlappingFacets(edges, facet.box)) {
        appendCutWall(walls, edge, facet, pieces);
      }
    }
    return { positions, indices, walls };
  };
}

const deckEdgeKey = (a, b) => Math.min(a, b) + ':' + Math.max(a, b);

function triangleEdges(indices, start) {
  const a = indices[start], b = indices[start + 1], c = indices[start + 2];
  return [[a, b, c], [b, c, a], [c, a, b]];
}

function appendCutWall(walls, { p, q, deck, outward }, ground, pieces) {
  if (ground.maxY < deck.minY + contactTolerance) return;
  const shifted = ([x,z]) => [x + outward[0], z + outward[1]];
  const start = shifted(p), end = shifted(q);
  // Keep a wall only where the land outside the deck remains after all overlapping paths are cut.
  for (const piece of pieces) {
    let lo = 0, hi = 1;
    const limit = (a, b) => {
      if (a < 0 && b < 0) hi = -1;
      else if (a < 0) lo = Math.max(lo, a / (a - b));
      else if (b < 0) hi = Math.min(hi, a / (a - b));
    };
    const rise = point => ground.height(point) - deck.height(point) - contactTolerance;
    limit(rise(p), rise(q));
    for (let i = 0; i < piece.length && hi > lo; i++) {
      const side = edgeDistance(piece[i], piece[(i + 1) % piece.length]);
      limit(side(start), side(end));
    }
    if (hi - lo < 1e-6) continue;
    const at = t => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const a = at(lo), b = at(hi);
    const index = walls.positions.length / 3;
    for (const point of [a, b]) walls.positions.push(point[0], ground.height(point), point[1], point[0], deck.height(point) - .025, point[1]);
    walls.indices.push(index, index + 1, index + 2, index + 2, index + 1, index + 3);
  }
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

const planClearance = .8;
const aboveFacet = (upper, point, elevation) => upper.height(point) - elevation - planClearance;

function coverIntervals(a, b, decks, ignoreLayer) {
  const [x, y, z] = a;
  // A trace can coincide with the shared edge of two upper facets.
  const pad = 1e-7;
  const box = [Math.min(x, b[0]) - pad, Math.min(z, b[2]) - pad, Math.max(x, b[0]) + pad, Math.max(z, b[2]) + pad];
  const intervals = [];
  for (const upper of overlappingFacets(decks, box)) {
    if (upper.layer === ignoreLayer || upper.maxY < Math.min(y, b[1]) + planClearance) continue;
    let start = 0, end = 1;
    const limit = (left, right) => {
      if (left < 0 && right < 0) { start = 1; end = 0; }
      else if (left < 0) start = Math.max(start, left / (left - right));
      else if (right < 0) end = Math.min(end, left / (left - right));
    };
    limit(aboveFacet(upper, [x, z], y), aboveFacet(upper, [b[0], b[2]], b[1]));
    for (let edge = 0; edge < 3 && end > start; edge++) {
      const distance = edgeDistance(upper.vertices[edge], upper.vertices[(edge + 1) % 3]);
      limit(distance([x, z]), distance([b[0], b[2]]));
    }
    if (end - start > 1e-6) intervals.push([start, end]);
  }
  const merged = [];
  for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
    const previous = merged.at(-1);
    if (previous && start <= previous[1] + 1e-6) previous[1] = Math.max(previous[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

const edgeSegment = (a, b, interval) => interval.map(t => [a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t]);

const drawingScale = 100;
const planPointKey = point => point.map(value => Math.round(value * drawingScale) / drawingScale).join(',');

function joinedLines(segments) {
  const edges = new Map(), joins = new Map();
  for (const segment of segments) {
    const [a, b] = segment.map(planPointKey);
    const key = a < b ? a + '/' + b : b + '/' + a;
    if (a === b || edges.has(key)) continue;
    edges.set(key, [a, b]);
    for (const point of [a, b]) {
      if (!joins.has(point)) joins.set(point, []);
      joins.get(point).push(key);
    }
  }
  const lines = [];
  function trace(point, key) {
    const line = [point];
    while (edges.has(key)) {
      point = edges.get(key).find(end => end !== point);
      edges.delete(key);
      line.push(point);
      const adjacent = joins.get(point);
      if (adjacent.length !== 2) break;
      key = adjacent.find(edge => edges.has(edge));
    }
    if (line.length > 1) lines.push('M' + line.join('L'));
  }
  for (const [point, incident] of joins) if (incident.length !== 2) for (const key of incident) trace(point, key);
  for (const [key, [point]] of edges) trace(point, key);
  return lines.join('');
}

// Use the actual surface heights at an overlap so even paths of the same tier can pass over one another.
export function networkPlan(layers) {
  const surface = new Map();
  const facets = layers.map(({ positions, triangles, key }) => {
    const faces = [];
    for (let i = 0; i < triangles.length; i += 3) {
      const facet = facetAt(positions, triangles, i);
      if (!facet) continue;
      facet.layer = key;
      indexFacet(surface, facet);
      faces.push(facet);
    }
    return faces;
  });
  function trace(points, ignoreLayer) {
    const exposed = [], covered = [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      let start = 0;
      for (const interval of coverIntervals(a, b, surface, ignoreLayer)) {
        if (interval[0] > start) exposed.push(edgeSegment(a, b, [start, interval[0]]));
        covered.push(edgeSegment(a, b, interval));
        start = interval[1];
      }
      if (start < 1) exposed.push(edgeSegment(a, b, [start, 1]));
    }
    return { visible: joinedLines(exposed), hidden: joinedLines(covered) };
  }
  function decksAbove(x, y, z) {
    const point = [x, z], pad = 1e-7;
    const found = new Map();
    for (const facet of overlappingFacets(surface, [x - pad, z - pad, x + pad, z + pad])) {
      if (facet.maxY < y + planClearance) continue;
      const height = facet.height(point);
      if (height < y + planClearance || height >= (found.get(facet.layer) ?? Infinity)) continue;
      if (facet.vertices.every((v, i) => edgeDistance(v, facet.vertices[(i + 1) % 3])(point) >= -pad)) found.set(facet.layer, height);
    }
    return [...found].map(([tier, y]) => ({ tier, y }));
  }
  const projected = layers.map(({ positions, boundary, key, tier, outline, authored, centerline }, index) => {
    const occluded = [], hidden = [];
    for (const facet of facets[index]) {
      for (const upper of overlappingFacets(surface, facet.box)) {
        if (upper.layer === key || upper.maxY < facet.minY + planClearance) continue;
        const mask = clipToFootprint(clipFacet(facet.vertices, point => aboveFacet(upper, point, facet.height(point))), upper.vertices);
        if (footprintArea(mask) <= minimumPavingArea) continue;
        const path = mask.map(([x, z]) => ({ X: Math.round(x * drawingScale), Y: Math.round(z * drawingScale) }));
        if (Clipper.Clipper.Area(path) > .5) occluded.push(path);
      }
    }
    if (!centerline) for (let i = 0; i < boundary.length; i += 2) {
      const a = positions.slice(boundary[i] * 3, boundary[i] * 3 + 3);
      const b = positions.slice(boundary[i + 1] * 3, boundary[i + 1] * 3 + 3);
      for (const interval of coverIntervals(a, b, surface)) hidden.push(edgeSegment(a, b, interval));
    }
    const op = new Clipper.Clipper(), rings = new Clipper.Paths();
    if (occluded.length) {
      op.AddPaths(occluded, Clipper.PolyType.ptSubject, true);
      op.Execute(Clipper.ClipType.ctUnion, rings, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    }
    const mask = rings.map(ring => 'M' + ring.map(({ X, Y }) => X / drawingScale + ',' + Y / drawingScale).join('L') + 'Z').join('');
    return { key, tier, authored, outline, mask, underpasses: centerline ? trace(centerline, key).hidden : joinedLines(hidden) };
  });
  return { layers: projected, trace, decksAbove };
}

// The plan paths contain straight, closed rings. Cut the masked regions out for vector printing.
export function printableNetworkOutline(outline, mask) {
  const rings = data => data.split('Z').filter(Boolean).map(ring => ring.slice(1).split('L').map(pair => {
    const [x, z] = pair.split(',').map(Number);
    return { X: Math.round(x * drawingScale), Y: Math.round(z * drawingScale) };
  }));
  const clipper = new Clipper.Clipper(), result = new Clipper.Paths();
  clipper.AddPaths(rings(outline), Clipper.PolyType.ptSubject, true);
  clipper.AddPaths(rings(mask), Clipper.PolyType.ptClip, true);
  clipper.Execute(Clipper.ClipType.ctDifference, result, Clipper.PolyFillType.pftEvenOdd, Clipper.PolyFillType.pftEvenOdd);
  return result.map(ring => 'M' + ring.map(({ X, Y }) => X / drawingScale + ',' + Y / drawingScale).join('L') + 'Z').join('');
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
