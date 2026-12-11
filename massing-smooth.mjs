import * as THREE from 'three';

const average = points => {
  const result = new THREE.Vector3();
  for (const point of points) result.add(point);
  return result.multiplyScalar(1 / points.length);
};
const edgeKey = (a, b) => a < b ? a + ':' + b : b + ':' + a;
const weldTolerance = .0025;

function edgeTable(faces) {
  const edges = new Map();
  faces.forEach((face, index) => {
    for (let i = 0; i < face.length; i++) {
      const a = face[i], b = face[(i + 1) % face.length];
      const key = edgeKey(a, b);
      if (!edges.has(key)) edges.set(key, { a, b, faces: [] });
      edges.get(key).faces.push(index);
    }
  });
  return edges;
}

export function subdivideCatmullClark({ points, faces, fixed = new Set() }) {
  const facePoints = faces.map(face => average(face.map(index => points[index])));
  const edges = edgeTable(faces);
  const adjacent = points.map(() => []);
  const nextFixed = new Set(fixed);
  let edgeIndex = points.length;
  for (const edge of edges.values()) {
    const { a, b } = edge;
    edge.index = edgeIndex++;
    edge.midpoint = average([points[a], points[b]]);
    edge.fixed = fixed.has(a) && fixed.has(b);
    if (edge.fixed) nextFixed.add(edge.index);
    adjacent[a].push(edge);
    adjacent[b].push(edge);
  }
  const nextPoints = points.map((point, index) => {
    const connected = adjacent[index];
    if (fixed.has(index) || !connected.length) return point;
    const boundary = connected.filter(edge => edge.faces.length !== 2);
    if (boundary.length) {
      if (boundary.length !== 2) return point;
      const neighbors = boundary.map(edge => points[edge.a === index ? edge.b : edge.a]);
      return average([point, point, point, point, point, point, ...neighbors]);
    }
    const incident = new Set(connected.flatMap(edge => edge.faces));
    const n = connected.length;
    const facesMean = average([...incident].map(face => facePoints[face]));
    const edgesMean = average(connected.map(edge => edge.midpoint));
    return facesMean.addScaledVector(edgesMean, 2).addScaledVector(point, n - 3).multiplyScalar(1 / n);
  });
  for (const edge of edges.values()) {
    const point = edge.fixed || edge.faces.length !== 2 ? edge.midpoint
      : average([points[edge.a], points[edge.b], ...edge.faces.map(index => facePoints[index])]);
    nextPoints.push(point);
  }
  const faceStart = nextPoints.length;
  nextPoints.push(...facePoints);
  const quads = faces.flatMap((face, index) => {
    if (face.every(point => fixed.has(point))) nextFixed.add(faceStart + index);
    return face.map((a, i) => {
      const b = face[(i + 1) % face.length], previous = face[(i + face.length - 1) % face.length];
      return [a, edges.get(edgeKey(a, b)).index, faceStart + index, edges.get(edgeKey(previous, a)).index];
    });
  });
  return { points: nextPoints, faces: quads, fixed: nextFixed };
}

function stitchEdges(points, faces) {
  const edges = edgeTable(faces);
  const boundary = new Set([...edges.values()].filter(edge => edge.faces.length === 1).flatMap(({ a, b }) => [a, b]));
  const ray = new THREE.Vector3(), offset = new THREE.Vector3();
  return faces.map(face => face.flatMap((a, i) => {
    const b = face[(i + 1) % face.length];
    if (edges.get(edgeKey(a, b)).faces.length !== 1) return [a];
    ray.subVectors(points[b], points[a]);
    const length = ray.length();
    if (length <= .002) return [a];
    ray.divideScalar(length);
    const splits = [];
    // A clipped roof facet can end partway along an adjoining wall or roof edge.
    for (const index of boundary) {
      if (face.includes(index)) continue;
      offset.subVectors(points[index], points[a]);
      const along = offset.dot(ray);
      if (along > .001 && along < length - .001 && offset.addScaledVector(ray, -along).lengthSq() <= .002 ** 2) {
        splits.push({ index, along });
      }
    }
    return [a, ...splits.sort((left, right) => left.along - right.along).map(({ index }) => index)];
  }));
}

function capFaces(loops, points, upper) {
  const rings = loops.map(loop => loop.map(index => new THREE.Vector2(points[index].x, points[index].z)));
  const ring = rings[0];
  const outline = loops[0];
  const winding = THREE.ShapeUtils.isClockWise(ring) ? -1 : 1;
  const convex = ring.every((a, i) => {
    const b = ring[(i + 1) % ring.length], c = ring[(i + 2) % ring.length];
    return winding * ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) >= -1e-7;
  });
  const level = outline.every(index => Math.abs(points[index].y - points[outline[0]].y) < .001);
  if (loops.length === 1 && convex && (upper || level)) {
    return [(winding < 0) === upper ? outline : outline.slice().reverse()];
  }
  const indices = loops.flat();
  return THREE.ShapeUtils.triangulateShape(ring, rings.slice(1))
    .map(([a, b, c]) => upper ? [indices[c], indices[b], indices[a]] : [indices[a], indices[b], indices[c]]);
}

export function smoothMassingGeometry({ polygon, holes, x, z, roofPatches, wallRings }) {
  const points = [], fixed = new Set(), buckets = new Map();
  function indexAt(point, y) {
    const localX = point.x - x, localZ = point.z - z;
    const column = Math.floor(localX / weldTolerance), row = Math.floor(localZ / weldTolerance);
    // Independently clipped roof faces can differ by a millimetre at a shared corner.
    for (let c = column - 1; c <= column + 1; c++) for (let r = row - 1; r <= row + 1; r++) {
      for (const index of buckets.get(c + ':' + r) ?? []) {
        const existing = points[index];
        if ((existing.x - localX) ** 2 + (existing.y - y) ** 2 + (existing.z - localZ) ** 2 <= weldTolerance ** 2) return index;
      }
    }
    const key = column + ':' + row;
    if (!buckets.has(key)) buckets.set(key, []);
    const index = points.length;
    buckets.get(key).push(index);
    points.push(new THREE.Vector3(localX, y, localZ));
    return index;
  }
  const rings = wallRings ?? [polygon, ...holes];
  const base = rings.map(ring => ring.map(point => indexAt(point, point.base ?? 0)));
  for (const index of base.flat()) fixed.add(index);
  const roof = rings.map(ring => ring.map(point => indexAt(point, point.roof)));
  // A wall ring beneath the roof keeps tall forms from losing their full upper storey.
  const shoulders = rings.map(ring => ring.map(point => indexAt(point, THREE.MathUtils.lerp(point.base ?? 0, point.roof, .88))));
  const roofFaces = roofPatches
    ? roofPatches.flatMap(patch => capFaces(patch.map(ring => ring.map(point => indexAt(point, point.roof))), points, true))
    : capFaces(roof, points, true);
  const floorFaces = capFaces(base, points, false);
  if (!roofFaces.length || !floorFaces.length) return null;
  const walls = base.flatMap((lower, index) => {
    const middle = shoulders[index], upper = roof[index];
    return lower.flatMap((a, i) => {
      const j = (i + 1) % lower.length;
      return [[a, middle[i], middle[j], lower[j]], [middle[i], upper[i], upper[j], middle[j]]];
    });
  });
  const faces = [...floorFaces, ...roofFaces, ...walls].map(face => [...new Set(face)]).filter(face => face.length >= 3);
  const cage = { points, faces: stitchEdges(points, faces), fixed };
  const smooth = subdivideCatmullClark(subdivideCatmullClark(cage));
  const positions = [], uv = [];
  for (const point of smooth.points) {
    positions.push(point.x, point.y, point.z);
    uv.push((point.x + x + point.y * .46) / 6, (point.z + z + point.y * .31) / 6);
  }
  const triangles = smooth.faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]);
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}
