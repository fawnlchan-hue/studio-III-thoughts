import { ShapeUtils, Vector2 } from 'three';
// Manifold 3.5.5, vendored with its WASM module for static hosting.
import loadManifold from './vendor/manifold.mjs';
import { printPodiumPostSurface } from './tectonics.mjs';

let enginePromise;
export function printSolidEngine() {
  return enginePromise ??= loadManifold().then(engine => {
    engine.setup();
    return engine;
  }).catch(error => {
    enginePromise = undefined;
    throw error;
  });
}

// Use the cap's actual boundary so short or collinear ring edges cannot leave open walls.
function roofPrism(rings, offset, bottom, heightAt) {
  const profiles = rings.map(ring => ring.map(point =>
    Object.assign(new Vector2(point.x - offset[0], point.z - offset[2]), { roofY: heightAt(point) })));
  const floor = ShapeUtils.triangulateShape(profiles[0], profiles.slice(1));
  const points = profiles.flat(), count = points.length;
  const vertices = points.flatMap(({ x, y }) => [x, bottom, y])
    .concat(points.flatMap(({ x, y, roofY }) => [x, Math.max(bottom + .00002, roofY), y]));
  const indices = [], edges = new Map();
  for (const [a, b, c] of floor) {
    indices.push(a, b, c, a + count, c + count, b + count);
    for (const [i, j] of [[a, b], [b, c], [c, a]]) {
      if (!edges.delete(j + ':' + i)) edges.set(i + ':' + j, [i, j]);
    }
  }
  for (const [a, b] of edges.values()) indices.push(a, b + count, b, a, a + count, b + count);
  return { vertices, indices };
}

function stlSurface(components, origin, precision, factor, bounds) {
  const vertices = new Map(), faces = new Map();
  for (const component of components) {
    const { vertProperties, numProp, triVerts } = component.getMesh();
    const keys = Array.from({ length: vertProperties.length / numProp }, (_, index) => {
      const coords = origin.map((offset, axis) => {
        const world = offset + vertProperties[index * numProp + axis];
        const [low, high] = bounds[axis];
        return Math.min(high, Math.max(low, Math.round(world / precision) * precision));
      });
      const key = coords.join(',');
      vertices.set(key, coords);
      return key;
    });
    for (let i = 0; i < triVerts.length; i += 3) {
      const triangle = [keys[triVerts[i]], keys[triVerts[i + 1]], keys[triVerts[i + 2]]];
      if (new Set(triangle).size < 3) continue;
      const ordered = triangle.slice().sort();
      const key = ordered.join('/');
      const start = triangle.indexOf(ordered[0]);
      const forward = triangle[(start + 1) % 3] === ordered[1];
      const previous = faces.get(key);
      if (!previous) faces.set(key, { triangle, forward });
      else if (previous.forward !== forward) faces.delete(key);
    }
  }
  const triangles = [...faces.values()].map(({ triangle }) => triangle);
  let left = Infinity, south = -Infinity;
  for (const [x, , z] of vertices.values()) {
    left = Math.min(left, x);
    south = Math.max(south, z);
  }
  const onBed = new Map([...vertices].map(([key, [x, y, z]]) =>
    [key, [Math.fround((x - left) * factor), Math.fround(y * factor), Math.fround((south - z) * factor)]]));
  const vector = (a, b) => onBed.get(b).map((value, axis) => value - onBed.get(a)[axis]);
  const degenerate = ([a, b, c]) => !Math.hypot(...cross(vector(a, b), vector(a, c)));
  const orientedEdges = new Map();
  const indexEdges = (index, change) => {
    const triangle = triangles[index];
    for (const [i, a] of triangle.entries()) {
      const key = a + '/' + triangle[(i + 1) % 3];
      if (change) orientedEdges.set(key, index);
      else if (orientedEdges.get(key) === index) orientedEdges.delete(key);
    }
  };
  triangles.forEach((_, index) => indexEdges(index, true));
  // The STL's float coordinates can collapse a thin triangle onto an edge. Split the
  // neighbouring face at its middle vertex so removing the triangle leaves no T-junction.
  for (const [index, triangle] of triangles.entries()) {
    if (!degenerate(triangle)) continue;
    const sides = triangle.map((a, i) => Math.hypot(...vector(a, triangle[(i + 1) % 3])));
    const longest = sides.indexOf(Math.max(...sides));
    const a = triangle[(longest + 1) % 3], b = triangle[(longest + 2) % 3], c = triangle[longest];
    const adjacent = orientedEdges.get(a + '/' + c);
    if (adjacent === undefined) return undefined;
    const d = triangles[adjacent].find(key => key !== a && key !== c);
    const first = [a, b, d], second = [b, c, d];
    if (!d || degenerate(first) || degenerate(second)) return undefined;
    indexEdges(index, false);
    indexEdges(adjacent, false);
    triangles[index] = first;
    triangles[adjacent] = second;
    indexEdges(index, true);
    indexEdges(adjacent, true);
  }
  const edges = new Map();
  const mesh = triangles.map(triangle => {
    for (const [i, a] of triangle.entries()) {
      const b = triangle[(i + 1) % 3], forward = a < b;
      const key = forward ? a + '/' + b : b + '/' + a;
      const edge = edges.get(key) ?? { a, b, count: 0, direction: 0 };
      edge.count++;
      edge.direction += forward ? 1 : -1;
      edges.set(key, edge);
    }
    return triangle.map(key => vertices.get(key));
  });
  const gaps = [...edges.values()].filter(edge => edge.count !== 2 || edge.direction);
  return { triangles: mesh, gaps, vertices };
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = vector => {
  const length = Math.hypot(...vector);
  return vector.map(value => value / length);
};

export function detailedParcelTriangles({ Manifold, Mesh, CrossSection, ManifoldError }, parcel, crop, settings, rooted = false) {
  const raisedBodies = new Set();
  const bodies = parcel.forms.flatMap(form => {
    const shapes = form.terraceBands?.map(band => band.shape) ?? [form];
    if (form.podium === 'lifted') for (const shape of shapes) raisedBodies.add(shape);
    return shapes;
  });
  const shapes = [...bodies, ...parcel.podiums];
  if (!shapes.length) return [];
  const ringsOf = shape => [shape.polygon, ...shape.holes];
  const points = [...shapes.flatMap(shape => shape.polygon), ...(parcel.printBase ?? []).flat(2)];
  const origin = [points[0].x, Math.min(...shapes.map(shape => shape.y)), points[0].z];
  const [x, z, width, depth] = crop;
  if (points.every(point => point.x < x) || points.every(point => point.x > x + width)
    || points.every(point => point.z < z) || points.every(point => point.z > z + depth)) return [];
  const mm = settings.scale / 1000;
  const baseDepth = parcel.printBase?.length ? settings.base * mm : 0;
  const owned = [];
  const keep = solid => { owned.push(solid); return solid; };
  function makeSolid({ vertices, indices }) {
    if (!indices.length) return undefined;
    const solid = keep(new Manifold(new Mesh({
      numProp: 3, vertProperties: Float32Array.from(vertices), triVerts: Uint32Array.from(indices),
    })));
    if (solid.status() !== 'NoError') throw new PrintSolidError(solid.status());
    return solid;
  }
  function extrude(rings, bottom, top, inset = 0) {
    const paths = rings.map(ring => ring.map(point => [point.x - origin[0], origin[2] - point.z]));
    const original = keep(new CrossSection(paths, 'EvenOdd'));
    const profile = inset ? keep(original.offset(-inset, 'Round', 2, 32)) : original;
    if (profile.isEmpty()) return undefined;
    const upright = keep(profile.extrude(top - bottom));
    const aligned = keep(upright.rotate([-90, 0, 0]));
    return keep(aligned.translate([0, bottom, 0]));
  }
  try {
    const pieces = [];
    const add = solid => { if (solid && !solid.isEmpty()) pieces.push(solid); };
    for (const rings of parcel.printBase ?? []) add(extrude(rings, -baseDepth, 0));
    for (const shape of shapes) {
      const elevation = shape.y - origin[1];
      const lowest = shape.band ? Math.min(...shape.polygon.map(point => point.base ?? 0)) : 0;
      const toBed = rooted && !shape.band && !raisedBodies.has(shape);
      const bottom = Math.max(0, toBed ? 0 : elevation + lowest);
      const top = elevation + shape.height;
      if (top <= bottom) continue;
      const rings = ringsOf(shape);
      if (shape.lifted && !shape.band && top - bottom > 1.4 * mm) {
        // An inset beneath the podium lip keeps its height legible in a monochrome model.
        const lip = .32 * mm;
        const waist = extrude(rings, bottom, top - lip, .45 * mm);
        if (waist) {
          add(waist);
          add(extrude(rings, top - lip, top));
          continue;
        }
      }
      const heightAt = point => elevation + (point.roof ?? shape.height);
      if (!shape.roofPatches?.length && rings.every(ring => ring.every(point => Math.abs(heightAt(point) - top) < .00001))) {
        add(extrude(rings, bottom, top));
      } else for (const patch of shape.roofPatches ?? [rings]) {
        add(makeSolid(roofPrism(patch, origin, bottom, heightAt)));
      }
    }
    for (const { paths, top, depth: thickness } of parcel.slabs ?? []) {
      if (thickness < mm * .18 || top <= origin[1]) continue;
      const rings = paths.map(ring => ring.map(({ X, Y }) => ({ x: X / 1000, z: Y / 1000 })));
      add(extrude(rings, Math.max(0, top - thickness - origin[1]), top - origin[1]));
    }
    for (const post of parcel.posts ?? []) {
      const y = Math.max(0, post.y - origin[1]), top = post.top - origin[1];
      if (top - y < .0002) continue;
      const { positions, indices } = printPodiumPostSurface([{ ...post, x: post.x - origin[0], z: post.z - origin[2], y, top }], settings.scale);
      add(makeSolid({ vertices: positions, indices }));
    }
    if (!pieces.length) return [];
    const union = keep(Manifold.union(pieces));
    const bounds = union.boundingBox();
    let solid = union;
    let trim;
    if (bounds.min[0] < x - origin[0] || bounds.min[2] < z - origin[2]
      || bounds.max[0] > x + width - origin[0] || bounds.max[2] > z + depth - origin[2]) {
      const box = keep(Manifold.cube([width, bounds.max[1] + baseDepth + 2, depth]));
      trim = keep(box.translate([x - origin[0], -baseDepth - 1, z - origin[2]]));
      solid = keep(union.intersect(trim));
    }
    function surfaceOf(body, tolerance) {
      const original = keep(body.asOriginal());
      const clean = keep(original.setTolerance(tolerance * mm));
      const components = clean.decompose().map(keep).filter(part => part.volume() > (.20 * mm) ** 3);
      const onBed = components.filter(part => part.boundingBox().min[1] + baseDepth < .0001);
      if (!rooted && onBed.length !== components.length) return undefined;
      const printOrigin = [origin[0], baseDepth, origin[2]];
      return stlSurface(onBed, printOrigin, Math.max(.0001, .001 * mm), 1 / mm, [[x, x + width], [0, Infinity], [z, z + depth]]);
    }
    for (const tolerance of [.02, .055]) {
      const surface = surfaceOf(solid, tolerance);
      if (!surface) continue;
      if (!surface.gaps.length) return surface.triangles;
      if (surface.gaps.some(edge => edge.count !== 4 || edge.direction) || surface.gaps.length > 36) continue;
      // Stitch edge-only contacts with a sub-millimetre solid so both sides slice as one part.
      const bridges = surface.gaps.map(({ a, b }) => {
        const from = surface.vertices.get(a).map((value, axis) => value - (axis === 1 ? baseDepth : origin[axis]));
        const to = surface.vertices.get(b).map((value, axis) => value - (axis === 1 ? baseDepth : origin[axis]));
        const vector = to.map((value, axis) => value - from[axis]), forward = unit(vector);
        const right = unit(cross(Math.abs(forward[1]) > .8 ? [1, 0, 0] : [0, 1, 0], forward));
        const up = cross(forward, right), center = from.map((value, axis) => (value + to[axis]) / 2);
        const size = .16 * mm, pin = keep(Manifold.cube([size, size, Math.hypot(...vector) + size], true));
        return keep(pin.transform([...right, 0, ...up, 0, ...forward, 0, ...center, 1]));
      });
      let joined = keep(Manifold.union([solid, ...bridges]));
      if (trim) joined = keep(joined.intersect(trim));
      const repaired = surfaceOf(joined, tolerance);
      if (repaired && !repaired.gaps.length) return repaired.triangles;
    }
    return undefined;
  } catch (error) {
    if (error instanceof PrintSolidError || ManifoldError && error instanceof ManifoldError) return undefined;
    throw error;
  } finally {
    for (const solid of owned.reverse()) solid.delete();
  }
}

class PrintSolidError extends Error {}
