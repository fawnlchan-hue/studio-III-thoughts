import * as THREE from 'three';
import { organicLoop, reliefContours } from './park-landscape.mjs';

export const parkPalette = {
  grass: '#a6bb7c', planting: '#779857', tree: '#5d885b', relief: '#6a8755',
};
export const parkLabels = { relief: 'Landform contour', planting: 'Planting bed', tree: 'Tree' };
export const parkDefaults = { parkDensity: 60 };

function randomSequence(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function circle(x, z, radius, count = 12) {
  return Array.from({ length: count }, (_, index) => {
    const angle = index / count * Math.PI * 2;
    return [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius];
  });
}

export function parkFeatureRing({ kind, x, z, radius, turn }) {
  return kind === 'planting' ? organicLoop(x, z, radius * .77, 1.47, turn) : circle(x, z, radius);
}

export function generatePark(cell, config, seed, terrain, context) {
  const random = randomSequence(seed);
  const elevation = (x, z) => context.sample(x, z, cell.y);
  const [x0, z0, x1, z1] = cell.box;
  const features = [];
  const scale = Math.max(.54, Math.min(1.4, Math.sqrt(cell.area / 650)));
  const count = Math.min(13, Math.max(1, Math.round(Math.sqrt(cell.area) * config.parkDensity / 280)));

  function add(kind, size) {
    const radius = size * scale * (.8 + .4 * random());
    for (let attempt = 0; attempt < 36; attempt++) {
      const x = x0 + random() * (x1 - x0), z = z0 + random() * (z1 - z0);
      if (!cell.inCell(x, z) || features.some(item => Math.hypot(x - item.x, z - item.z) < radius + item.radius + .7)) continue;
      const item = { kind, x, z, radius, turn: random() * Math.PI };
      const ring = parkFeatureRing(item);
      if (!ring.every(([px, pz]) => cell.inCell(px, pz))) continue;
      const height = kind === 'tree' ? radius * 3.15 : .9;
      if ([[x, z], ...ring].some(([px, pz]) => {
        const base = elevation(px, pz);
        return context.decksAt(px, pz).some(deck => deck.y > base && deck.bottom < base + height + .3);
      })) continue;
      features.push(item);
      return;
    }
  }

  for (let i = 0; i < count; i++) {
    const bed = i % 3 === 0;
    add(bed ? 'planting' : 'tree', bed ? 2.6 : 1.6);
  }
  return { id: cell.id, cell, surface: terrain.surface, contours: reliefContours(terrain, elevation), elevation, features };
}

export function addParkObjects(parent, parks) {
  const primitives = {
    trunk: () => new THREE.CylinderGeometry(.5, .5, 1, 7),
    foliage: () => new THREE.SphereGeometry(.5, 8, 5),
  };
  const groups = new Map();
  function plant(shape, color, x, y, z, width, height, depth) {
    const key = shape + color;
    if (!groups.has(key)) groups.set(key, { shape, color, transforms: [] });
    const part = new THREE.Object3D();
    part.position.set(x, y, z);
    part.scale.set(width, height, depth);
    part.updateMatrix();
    groups.get(key).transforms.push(part.matrix);
  }
  for (const park of parks) for (const { x, z, radius, kind } of park.features) {
    if (kind === 'tree') {
      const grade = park.elevation(x, z);
      plant('trunk', '#796045', x, grade + radius, z, .25, radius * 2, .25);
      plant('foliage', parkPalette.tree, x, grade + radius * 2.02, z, radius * 1.88, radius * 2.05, radius * 1.88);
      continue;
    }
    for (const [px, pz] of [[x, z], ...circle(x, z, radius * .48, 5)]) {
      plant('foliage', parkPalette.planting, px, park.elevation(px, pz) + .28, pz, radius * .55, .62, radius * .55);
    }
  }
  for (const { shape, color, transforms } of groups.values()) {
    const mesh = new THREE.InstancedMesh(primitives[shape](), new THREE.MeshLambertMaterial({ color, flatShading: true }), transforms.length);
    transforms.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
    mesh.userData = { studyGeometry: true, studyMaterial: true };
    parent.add(mesh);
  }
}
