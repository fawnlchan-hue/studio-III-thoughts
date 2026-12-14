import { Box3, Matrix4, Vector3 } from 'three';

function clipPolygon(polygon, axis, limit, direction) {
  const result = [];
  for (const [index, a] of polygon.entries()) {
    const b = polygon[(index + 1) % polygon.length];
    const start = (a[axis] - limit) * direction;
    const end = (b[axis] - limit) * direction;
    if (start >= 0) result.push(a);
    if (start * end < 0) {
      const t = start / (start - end);
      result.push(a.map((value, i) => i === axis ? limit : value + t * (b[i] - value)));
    }
  }
  return result;
}

// Export the model surfaces in their site coordinates with a vertical crop through every level.
export async function regionObj(crop, sourceObjects, study, yieldToBrowser) {
  const [west, north, width, depth] = crop;
  const east = west + width, south = north + depth;
  const planes = [[0, west, 1], [0, east, -1], [2, north, 1], [2, south, -1]];
  const mask = (x, z) => (x < west ? 1 : x > east ? 2 : 0) | (z < north ? 4 : z > south ? 8 : 0);
  const overlap = ({ min, max }) => max.x >= west && min.x <= east && max.z >= north && min.z <= south;
  const chunks = ['# West Village | Studio III\n# Units: meters. Up: Y. Coordinates: original site.\n',
    '# XZ crop: ' + crop.join(' ') + '\n'];
  const point = new Vector3(), normal = new Vector3(), across = new Vector3();
  let nextVertex = 1, objectNumber = 1;
  let start = performance.now();

  async function writeMesh(positions, indices, name, mirrored = false) {
    const pointCount = positions.length / 3;
    const codes = new Uint8Array(pointCount);
    let common = 15;
    for (let i = 0; i < pointCount; i++) {
      codes[i] = mask(positions[i * 3], positions[i * 3 + 2]);
      common &= codes[i];
    }
    if (common) return;
    const vertices = new Map(), faces = [];
    const vertex = i => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    function vertexIndex(p) {
      const key = p.map(value => value.toFixed(6)).join(' ');
      if (!vertices.has(key)) vertices.set(key, nextVertex++);
      return vertices.get(key);
    }
    const count = indices?.length ?? pointCount;
    for (let i = 0; i + 2 < count; i += 3) {
      if (i % 12288 === 0 && performance.now() - start > 16) {
        await yieldToBrowser();
        start = performance.now();
      }
      const a = indices?.[i] ?? i, b = indices?.[i + 1] ?? i + 1, c = indices?.[i + 2] ?? i + 2;
      if (codes[a] & codes[b] & codes[c]) continue;
      let polygon = [vertex(a), vertex(mirrored ? c : b), vertex(mirrored ? b : c)];
      if (codes[a] | codes[b] | codes[c]) {
        for (const [axis, limit, direction] of planes) {
          polygon = clipPolygon(polygon, axis, limit, direction);
          if (polygon.length < 3) break;
        }
      }
      for (let j = 2; j < polygon.length; j++) {
        const origin = polygon[0], p = polygon[j - 1], q = polygon[j];
        normal.set(p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]);
        across.set(q[0] - origin[0], q[1] - origin[1], q[2] - origin[2]);
        if (normal.cross(across).lengthSq() <= 1e-16) continue;
        const first = vertexIndex(origin), second = vertexIndex(p), third = vertexIndex(q);
        if (first !== second && second !== third && first !== third) faces.push('f ' + first + ' ' + second + ' ' + third + '\n');
      }
    }
    if (!faces.length) {
      nextVertex -= vertices.size;
      return;
    }
    const label = name.replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || 'Mesh';
    chunks.push('o ' + label + '_' + objectNumber++ + '\n');
    chunks.push([...vertices.keys()].map(key => 'v ' + key + '\n').join(''), faces.join(''));
  }

  for (const object of sourceObjects) {
    await writeMesh(object.positions, object.parts.flatMap(part => part.triangles), object.group + '_' + object.path);
  }

  study.updateMatrixWorld(true);
  const meshes = [];
  study.traverseVisible(mesh => {
    if (mesh.isMesh && mesh.geometry.attributes.position) meshes.push(mesh);
  });
  const box = new Box3(), instance = new Matrix4(), world = new Matrix4();
  for (const mesh of meshes) {
    const { geometry } = mesh;
    const vertices = geometry.attributes.position;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const count = mesh.isInstancedMesh ? mesh.count : 1;
    for (let i = 0; i < count; i++) {
      world.copy(mesh.matrixWorld);
      if (mesh.isInstancedMesh) {
        mesh.getMatrixAt(i, instance);
        world.multiply(instance);
      }
      if (!overlap(box.copy(geometry.boundingBox).applyMatrix4(world))) continue;
      const positions = new Float64Array(vertices.count * 3);
      for (let j = 0; j < vertices.count; j++) {
        point.fromBufferAttribute(vertices, j).applyMatrix4(world).toArray(positions, j * 3);
      }
      const name = mesh.name || mesh.userData.renderRole || 'Study';
      await writeMesh(positions, geometry.index?.array, name, world.determinant() < 0);
    }
  }
  return chunks.length > 2 ? new Blob(chunks, { type: 'text/plain' }) : null;
}
