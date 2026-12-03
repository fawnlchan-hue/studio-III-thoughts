import * as THREE from 'three';
import { landscapeSurface, organicLoop, shapePark, trailDistance, walkwayMesh } from './park-landscape.mjs';

export const parkThemes = { mixed: 'Mixed park', family: 'Play & picnic', garden: 'Garden & water', active: 'Recreation' };
const priorities = {
  mixed: ['playground', 'fountain', 'picnic', 'flowers', 'plaza', 'lawn'],
  family: ['playground', 'picnic', 'lawn', 'playground', 'flowers', 'plaza'],
  garden: ['fountain', 'flowers', 'plaza', 'flowers', 'picnic', 'lawn'],
  active: ['lawn', 'playground', 'plaza', 'lawn', 'picnic', 'fountain'],
};
const sizes = { playground: 4.3, fountain: 2.8, picnic: 2.6, flowers: 1.7, plaza: 3.3, lawn: 5.2, tree: 1.8, bench: 1.3 };
export const parkPalette = {
  grass: '#a6bb7c', lawn: '#c3d88b', playground: '#d7a36d', fountain: '#77bdd0', picnic: '#b58a66',
  flowers: '#c58fa5', plaza: '#ddc1a0', tree: '#5d885b', bench: '#705248', mound: '#8fa96c',
  walk: '#eee4cb', underpass: '#e4ccaa', pool: '#70aabd',
};
export const parkLabels = { walk: 'Park walk', underpass: 'Underpass', mound: 'Planted rise', pool: 'Water court',
  lawn: 'Lawn', playground: 'Playground', fountain: 'Fountain', picnic: 'Picnic table', flowers: 'Flower bed', plaza: 'Plaza', tree: 'Tree', bench: 'Bench' };
export const parkDefaults = { parkFlow: 66, parkRelief: 1.8, parkWater: 32, parkLinks: 'passages' };

export const parkPlanSymbols = {
  playground: 'M-.56 -.26H.56M-.34 -.23V.33m-.12 0h.24m.24-.56V.33m-.12 0h.24',
  fountain: 'M-.5 0a.5 .5 0 1 0 1 0 .5 .5 0 1 0-1 0M0 -.16v.32m-.16-.16h.32',
  picnic: 'M-.54-.42h1.08m-1.08.84h1.08M-.49-.23h.98v.46h-.98Z',
  flowers: 'M-.45.12a.17.17 0 1 0 .34 0 .17.17 0 1 0-.34 0M.12.12a.17.17 0 1 0 .34 0 .17.17 0 1 0-.34 0M-.17-.25a.17.17 0 1 0 .34 0 .17.17 0 1 0-.34 0',
  plaza: 'M0-.37.34 0 0 .37-.34 0Z',
  tree: 'M-.38 0a.38.38 0 1 0 .76 0 .38.38 0 1 0-.76 0',
  bench: 'M-.72 0H.72',
};

function randomSequence(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function disk(x, z, radius, sides = 16) {
  return Array.from({ length: sides }, (_, index) => {
    const angle = index / sides * Math.PI * 2;
    return [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius];
  });
}

export function generatePark(cell, config, seed, context) {
  const { parkTheme: theme, parkDensity: density, parkWater } = config;
  const random = randomSequence(seed);
  const park = shapePark(cell, config, random, context);
  const [x0, z0, x1, z1] = cell.box;
  const { features } = park;
  const scale = Math.max(.54, Math.min(1.4, Math.sqrt(cell.area / 650)));
  const count = Math.min(13, Math.max(1, Math.round(Math.sqrt(cell.area) * density / 280)));
  const preferred = priorities[theme] ?? priorities.mixed;
  const offset = Math.floor(random() * preferred.length);

  function add(kind) {
    if (kind === 'fountain' && (parkWater === 0 || random() * 100 > Math.min(100, parkWater * 1.35))) kind = 'flowers';
    const radius = sizes[kind] * scale * (.84 + .31 * random());
    for (let attempt = 0; attempt < 42; attempt++) {
      const x = x0 + random() * (x1 - x0), z = z0 + random() * (z1 - z0);
      if (!cell.inCell(x, z)) continue;
      const item = { kind, x, z, radius, turn: park.turn + (random() - .5) * .85 };
      const ring = parkFeatureRing(item);
      if (!ring.every(([px, pz]) => cell.inCell(px, pz)) || park.walks.some(walk =>
        ring.some(([px, pz]) => trailDistance(walk.points, px, pz) < walk.width * .62 + .30))) continue;
      if (park.pond && Math.hypot(x - park.pond.x, z - park.pond.z) < radius + park.pond.r * 1.92) continue;
      if (features.some(item => Math.hypot(x - item.x, z - item.z) < radius + item.radius + .85)) continue;
      features.push(item);
      return;
    }
  }
  for (let i = 0; i < count; i++) add(preferred[(offset + i) % preferred.length]);
  for (let i = 0; i < Math.min(9, count + 2); i++) add('tree');
  for (let i = 0; i < Math.min(5, Math.ceil(count / 2)); i++) add('bench');
  return park;
}

export function parkFeatureRing(feature) {
  const { kind, x, z, turn, radius } = feature;
  if (kind === 'bench') {
    const c = Math.cos(turn), s = Math.sin(turn);
    return [[-1, -.32], [1, -.32], [1, .32], [-1, .32]].map(([a, b]) => [x + (a * c + b * s) * radius, z + (b * c - a * s) * radius]);
  }
  if (['lawn', 'playground', 'flowers', 'plaza'].includes(kind)) return organicLoop(x, z, radius * .83, 1.48, -turn, .18);
  return disk(x, z, radius);
}

const surfaceCache = new WeakMap();

export function parkSurfaces(park) {
  if (surfaceCache.has(park)) return surfaceCache.get(park);
  const surface = (rings, kind, lift, spacing) => landscapeSurface(rings, (x, z) => park.elevation(x, z) + lift, kind, spacing);
  const surfaces = [surface(park.rings, 'grass', .10, 4.4),
    ...park.mounds.map(item => surface([item.loop], 'mound', .13, 3.0)),
    ...park.features.map(item => surface([parkFeatureRing(item)], item.kind, .16, 3.5)),
    ...park.walks.map(walk => walkwayMesh(walk)),
    ...(park.pond ? [landscapeSurface([park.pond.loop], () => park.pond.y, 'pool')] : [])];
  surfaceCache.set(park, surfaces);
  return surfaces;
}

export function addParkObjects(parent, parks) {
  const primitives = {
    box: () => new THREE.BoxGeometry(1, 1, 1),
    post: () => new THREE.CylinderGeometry(.5, .5, 1, 9),
    round: () => new THREE.SphereGeometry(.5, 9, 6),
  };
  const groups = new Map();
  for (const park of parks) for (const { x, z, radius: r, kind, turn } of park.features) {
    const grade = park.elevation(x, z) + .12;
    const c = Math.cos(turn), s = Math.sin(turn);
    const add = (shape, color, dx, dy, dz, w, h, d) => {
      const key = shape + color;
      if (!groups.has(key)) groups.set(key, { shape, color, transforms: [] });
      const transform = new THREE.Object3D();
      transform.position.set(x + dx * c + dz * s, grade + dy, z - dx * s + dz * c);
      transform.rotation.y = turn;
      transform.scale.set(w, h, d);
      transform.updateMatrix();
      groups.get(key).transforms.push(transform.matrix);
    };
    if (kind === 'tree') {
      add('post', '#796045', 0, r, 0, .28, r * 2, .28);
      add('round', '#5d885b', 0, r * 2.05, 0, r * 1.9, r * 2.1, r * 1.9);
    } else if (kind === 'fountain') {
      add('post', '#e1c5aa', 0, .23, 0, r * 1.96, .46, r * 1.96);
      add('post', '#77bdd0', 0, .49, 0, r * 1.76, .07, r * 1.76);
      add('post', '#d5f1ef', 0, r * .39, 0, .14, r * .74, .14);
    } else if (kind === 'bench' || kind === 'picnic') {
      const length = kind === 'picnic' ? r * 1.25 : r * 1.8;
      const width = kind === 'picnic' ? r * .68 : r * .54;
      const height = kind === 'picnic' ? .72 : .47;
      add('box', '#8f614c', 0, height, 0, length, .13, width);
      for (const side of [-1, 1]) add('box', '#584646', side * length * .34, height / 2, 0, .13, height, width * .75);
      if (kind === 'bench') add('box', '#8f614c', 0, .78, width / 2, length, .22, .10);
    } else if (kind === 'playground') {
      for (const side of [-1, 1]) add('post', '#9f6253', side * r * .45, r * .27, 0, .16, r * .54, .16);
      add('box', '#b66d64', 0, r * .54, 0, r * .98, .15, .18);
      add('box', '#426e81', 0, .45, 0, r * .22, .12, .42);
      add('round', '#d77b62', r * .46, r * .16, r * .38, r * .48, r * .42, r * .48);
    } else if (kind === 'flowers') {
      for (const [dx, dz] of disk(0, 0, r * .54, 5)) {
        add('round', '#678d5d', dx, .21, dz, r * .45, .4, r * .45);
        add('round', '#d798af', dx, .39, dz, r * .25, .19, r * .25);
      }
    } else if (kind === 'plaza') {
      add('post', '#cfab80', 0, .26, 0, .9, .48, .9);
      add('round', '#ac7868', 0, r * .34, 0, r * .26, r * .7, r * .26);
    }
  }
  for (const { shape, color, transforms } of groups.values()) {
    const mesh = new THREE.InstancedMesh(primitives[shape](), new THREE.MeshLambertMaterial({ color }), transforms.length);
    transforms.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
    mesh.userData = { studyGeometry: true, studyMaterial: true };
    parent.add(mesh);
  }
}
