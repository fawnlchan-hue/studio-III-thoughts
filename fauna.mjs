import * as THREE from 'three';
import { terrainSampler } from './plan-core.mjs';

const fur = {
  mammoth: ['#95654b', '#c89869'],
  bison: ['#442525', '#93583f'],
  elk: ['#a26640', '#c38c60'],
};
const gear = new Map();
const sphere = new THREE.SphereGeometry(1, 12, 9);
const limb = new THREE.CylinderGeometry(.65, 1, 1, 8);
const axis = new THREE.Vector3(0, 1, 0);

function material(color) {
  if (!gear.has(color)) gear.set(color, new THREE.MeshLambertMaterial({ color, flatShading: true }));
  return gear.get(color);
}

function ellipsoid(parent, position, dimensions, color, angle = 0) {
  const part = new THREE.Mesh(sphere, material(color));
  part.position.set(...position);
  part.scale.set(...dimensions);
  part.rotation.z = angle;
  parent.add(part);
  return part;
}

function rod(parent, from, to, radius, color) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
  const part = new THREE.Mesh(limb, material(color));
  part.position.copy(a).lerp(b, .5);
  part.quaternion.setFromUnitVectors(axis, b.clone().sub(a).normalize());
  part.scale.set(radius, a.distanceTo(b), radius);
  parent.add(part);
}

function antler(parent, side) {
  const color = '#ded1a9';
  const root = [2.16, 3.19, side * .29], joint = [1.91, 3.74, side * .58], crown = [1.16, 4.42, side * 1.09];
  rod(parent, root, joint, .13, color);
  rod(parent, joint, crown, .105, color);
  for (const [a, b] of [
    [[1.78, 3.9, side * .68], [1.92, 4.49, side * .96]],
    [[1.54, 4.11, side * .85], [1.45, 4.72, side * 1.03]],
    [[1.3, 4.27, side * 1.01], [.89, 4.51, side * 1.33]],
  ]) rod(parent, a, b, .072, color);
}

function creature(kind) {
  const body = new THREE.Group();
  const [dark, light] = fur[kind];
  const mammoth = kind === 'mammoth';
  const bison = kind === 'bison';
  const girth = mammoth ? 1.18 : bison ? .93 : .67;
  const ribY = mammoth ? 2.42 : bison ? 2.04 : 1.9;
  ellipsoid(body, [-.32, ribY, 0], [mammoth ? 1.85 : 1.52, girth, girth], light, -.09);
  ellipsoid(body, [.7, ribY + .48, 0], [mammoth ? 1.07 : .76, mammoth ? 1 : .73, girth], dark, .13);
  const muzzle = kind === 'elk' ? [2.25, 2.88, 0] : [1.97, bison ? 2.07 : 2.8, 0];
  ellipsoid(body, [1.25, ribY + .17, 0], [.96, .54, girth * .6], dark, .35);
  ellipsoid(body, muzzle, [mammoth ? .79 : .66, mammoth ? .72 : .49, mammoth ? .63 : .43], dark, -.2);
  ellipsoid(body, [muzzle[0] + .47, muzzle[1] - .17, 0], [.37, .22, .31], light);
  for (const side of [-1, 1]) {
    ellipsoid(body, [muzzle[0] + .18, muzzle[1] + .19, side * (mammoth ? .53 : .36)], [.09, .085, .045], '#211a16');
    ellipsoid(body, [muzzle[0] - .32, muzzle[1] + .24, side * .53], [mammoth ? .45 : .2, mammoth ? .62 : .25, .14], dark, -.3);
    if (mammoth) {
      const start = [2.39, 2.72, side * .37], bend = [2.92, 2.39, side * .53], end = [3.55, 2.7, side * .62];
      rod(body, start, bend, .19, '#f1deae');
      rod(body, bend, end, .13, '#f1deae');
    } else if (bison) {
      const start = [1.71, 2.42, side * .37], bend = [1.95, 2.54, side * .7], end = [2.1, 2.9, side * .77];
      rod(body, start, bend, .13, '#ede1c5');
      rod(body, bend, end, .082, '#ede1c5');
    } else antler(body, side);
  }
  if (mammoth) {
    const trunk = [[2.56, 2.63, 0], [2.75, 1.9, 0], [2.65, .98, 0], [2.32, .68, 0], [2.5, .46, 0]];
    for (let i = 1; i < trunk.length; i++) rod(body, trunk[i - 1], trunk[i], .34 - i * .039, dark);
  }
  rod(body, [-1.73, ribY + .13, 0], [-2.2, ribY - .63, 0], .095, dark);
  const legs = [];
  for (const [side, front] of [[-1, true], [1, true], [-1, false], [1, false]]) {
    const joint = new THREE.Group();
    const height = ribY - girth * .45;
    joint.position.set(front ? .95 : -1.24, height, side * girth * .58);
    ellipsoid(joint, [0, -.25, 0], [mammoth ? .36 : .23, .56, mammoth ? .33 : .23], dark);
    rod(joint, [0, -.22, 0], [.08, .15 - height, 0], mammoth ? .28 : bison ? .19 : .14, light);
    ellipsoid(joint, [.14, .13 - height, 0], [mammoth ? .29 : .23, .15, mammoth ? .23 : .18], dark);
    body.add(joint);
    legs.push(joint);
  }
  return { body, legs };
}

export function createFauna(data, tracks) {
  const group = new THREE.Group();
  group.name = 'Mega Fawna';
  const terrain = terrainSampler({ objects: data.objects.filter(object => object.group === 'terrain' || object.group === 'network')
    .map(object => ({ ...object, group: 'terrain' })) });
  const beasts = [];
  for (const [index, points] of tracks.entries()) {
    if (points.length < 3) continue;
    const distances = [0];
    for (let i = 1; i < points.length; i++) distances.push(distances.at(-1) + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const kind = ['mammoth', 'bison', 'elk'][index % 3];
    const { body, legs } = creature(kind);
    body.scale.setScalar(kind === 'mammoth' ? 1.26 : kind === 'elk' ? 1.22 : 1.14);
    group.add(body);
    beasts.push({ body, legs, points, distances, length: distances.at(-1), index });
  }

  function step(seconds, moving) {
    for (const { body, legs, points, distances, length, index } of beasts) {
      const progress = (seconds * (1.6 + index % 3 * .32) + index * 19.7 + 4) % (2 * length);
      const forward = progress < length;
      const distance = forward ? progress : 2 * length - progress;
      let i = distances.findIndex(value => value > distance);
      if (i < 1) i = distances.length - 1;
      const a = points[i - 1], b = points[i];
      const t = (distance - distances[i - 1]) / (distances[i] - distances[i - 1]);
      const x = THREE.MathUtils.lerp(a[0], b[0], t), z = THREE.MathUtils.lerp(a[1], b[1], t);
      const stride = moving ? Math.sin(seconds * 6 + index * 1.3) : 0;
      body.position.set(x, terrain(x, z, -8) + Math.abs(stride) * .11, z);
      body.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]) + (forward ? 0 : Math.PI);
      for (const [leg, joint] of legs.entries()) joint.rotation.z = stride * (leg === 0 || leg === 3 ? .27 : -.27);
    }
  }
  step(0, false);
  return { group, step };
}
