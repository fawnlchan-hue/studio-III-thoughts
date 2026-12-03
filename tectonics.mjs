import * as THREE from 'three';

export const podiumKinds = { solid: 'Solid base', columns: 'Open column podium', diagrid: 'Open diagrid podium', passage: 'Through passage' };
export const screenKinds = { none: 'No screen', shade: 'Shade fins', perforated: 'Perforated panels', view: 'Viewing gaps' };

const cube = [
  [-.5,-.5,-.5], [.5,-.5,-.5], [.5,-.5,.5], [-.5,-.5,.5],
  [-.5,.5,-.5], [.5,.5,-.5], [.5,.5,.5], [-.5,.5,.5],
];
const faces = [0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,1,5,6,1,6,2,2,6,7,2,7,3,3,7,4,3,4,0];

function contains(ring, { x, z }) {
  return ring.reduce((inside, a, i) => {
    const b = ring[(i + 1) % ring.length];
    return (a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x ? !inside : inside;
  }, false);
}

export function tectonicMesh(form, sample, pathIsClear) {
  const { polygon, holes = [], y, ground = y, screen = 'none', podium = 'solid', openness = 55 } = form;
  const mesh = { positions: [], indices: [] };
  if (screen === 'none' && podium === 'solid') return mesh;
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

  if (podium === 'columns' || podium === 'diagrid') {
    const supports = [];
    const inside = point => contains(polygon, point) && !holes.some(hole => contains(hole, point));
    const clear = (a, b) => [0, .33, .66, 1].every(t => inside({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t})
      && pathIsClear(a.x+(b.x-a.x)*t, a.z+(b.z-a.z)*t));
    const pole = .46;
    for (const edge of edges.slice().sort((a, b) => b.length - a.length)) {
      for (const t of edge.length > 12 ? [.25, .75] : [.5]) {
        const a = edge.point(t, -.65);
        if (supports.some(b => Math.hypot(a.x-b.x,a.z-b.z) < 3.5)) continue;
        const b = podium === 'diagrid' ? edge.point(t + (t < .5 ? 1 : -1) * Math.min(.17, 2.7 / edge.length), -.65) : a;
        if (!clear(a, b)) continue;
        const base = sample(a.x, a.z, ground);
        if (y <= base + .1) continue;
        const direction = new THREE.Vector3(b.x-a.x, y-base, b.z-a.z);
        const length = direction.length();
        const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0), direction.normalize());
        box((a.x + b.x) / 2, (base + y) / 2, (a.z + b.z) / 2, pole, length, pole, rotation);
        supports.push(a);
      }
      if (supports.length >= 8) break;
    }
  }

  if (screen !== 'none') {
    const score = edge => {
      return edge.length + ([2, 5, 9].some(offset => {
        const p = edge.point(.5, offset);
        return !pathIsClear(p.x, p.z);
      }) ? 25 : 0);
    };
    const edge = edges.slice().sort((a, b) => score(b) - score(a))[0];
    if (!edge) return mesh;
    const bays = Math.max(3, Math.min(12, Math.round(edge.length / 1.65)));
    const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), edge.turn);
    for (let i=0; i<bays; i++) {
      const at = (i + .5) / bays;
      if (screen === 'view' && Math.abs(at - .5) <= openness / 250) continue;
      const p = edge.point(at, .05);
      const half = (1 - openness / 100) / (2 * bays);
      if ([edge.point(at - half, .05), p, edge.point(at + half, .05)].some(point => !pathIsClear(point.x, point.z))) continue;
      const onUpperForm = podium === 'solid' || podium === 'passage';
      const base = onUpperForm ? y + .2 : sample(p.x, p.z, ground) + .2;
      const height = onUpperForm ? Math.min(4.8, form.height * .65) : y - base;
      const width = edge.length / bays * (1 - openness / 100);
      if (screen === 'perforated') {
        box(p.x, base + height * .16, p.z, width, height * .32, .16, rotation);
        box(p.x, base + height * .83, p.z, width, height * .34, .16, rotation);
      } else box(p.x, base + height * .5, p.z, width, height, screen === 'shade' ? .48 : .20, rotation);
    }
  }
  return mesh;
}
