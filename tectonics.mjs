import * as THREE from 'three';

export const podiumKinds = { solid: 'Plain base', frontage: 'Street frontage', layered: 'Layered podium', passage: 'Through passage' };
export const screenKinds = { none: 'No screen', shade: 'Shade fins', perforated: 'Perforated panels', view: 'Viewing gaps' };

const cube = [
  [-.5,-.5,-.5], [.5,-.5,-.5], [.5,-.5,.5], [-.5,-.5,.5],
  [-.5,.5,-.5], [.5,.5,-.5], [.5,.5,.5], [-.5,.5,.5],
];
const faces = [0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,1,5,6,1,6,2,2,6,7,2,7,3,3,7,4,3,4,0];

export function tectonicMesh(form, pathIsClear) {
  const { polygon, y, screen = 'none', openness = 55 } = form;
  const mesh = { positions: [], indices: [] };
  if (screen === 'none') return mesh;
  const orientation = Math.sign(polygon.reduce((area, point, index) => {
    const next = polygon[(index + 1) % polygon.length];
    return area + point.x * next.z - next.x * point.z;
  }, 0));
  const edges = polygon.map((a, index) => {
    const b = polygon[(index + 1) % polygon.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = orientation * (b.z - a.z) / length, nz = -orientation * (b.x - a.x) / length;
    return { length, turn: -Math.atan2(b.z - a.z, b.x - a.x), point: (t, offset = 0) =>
      ({ x: a.x + (b.x - a.x) * t + nx * offset, z: a.z + (b.z - a.z) * t + nz * offset }) };
  }).filter(edge => edge.length >= 2.5);

  function box(x, y, z, width, height, depth, rotation) {
    if (height <= .1) return;
    const offset = mesh.positions.length / 3;
    for (const [a, b, c] of cube) {
      const vertex = new THREE.Vector3(a * width, b * height, c * depth).applyQuaternion(rotation);
      mesh.positions.push(x + vertex.x, y + vertex.y, z + vertex.z);
    }
    mesh.indices.push(...faces.map(index => index + offset));
  }

  const score = edge => edge.length + ([2, 5, 9].some(offset => {
    const p = edge.point(.5, offset);
    return !pathIsClear(p.x, p.z);
  }) ? 25 : 0);
  const edge = edges.slice().sort((a, b) => score(b) - score(a))[0];
  if (!edge) return mesh;
  const bays = Math.max(3, Math.min(12, Math.round(edge.length / 1.65)));
  const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), edge.turn);
  const base = y + .2;
  const height = Math.min(4.8, form.height * .65);
  const width = edge.length / bays * (1 - openness / 100);
  for (let i = 0; i < bays; i++) {
    const at = (i + .5) / bays;
    if (screen === 'view' && Math.abs(at - .5) <= openness / 250) continue;
    const p = edge.point(at, .05);
    const half = (1 - openness / 100) / (2 * bays);
    if ([edge.point(at - half, .05), p, edge.point(at + half, .05)].some(point => !pathIsClear(point.x, point.z))) continue;
    if (screen === 'perforated') {
      box(p.x, base + height * .16, p.z, width, height * .32, .16, rotation);
      box(p.x, base + height * .83, p.z, width, height * .34, .16, rotation);
    } else box(p.x, base + height * .5, p.z, width, height, screen === 'shade' ? .48 : .20, rotation);
  }
  return mesh;
}
