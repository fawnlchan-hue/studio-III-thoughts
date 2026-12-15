import * as THREE from 'three';

const material = (color, roughness = .65) => new THREE.MeshStandardMaterial({
  color, roughness, side: THREE.DoubleSide, userData: { keepStudyColor: true },
});

function mesh(parent, geometry, finish, name) {
  const object = new THREE.Mesh(geometry, finish);
  object.name = name;
  parent.add(object);
  return object;
}

function box(parent, x, y, z, width, height, depth, finish, name) {
  const object = mesh(parent, new THREE.BoxGeometry(width, height, depth), finish, name);
  object.position.set(x, y, z);
  return object;
}

function prism(parent, ring, floor, top, finish, name) {
  const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
  const solid = new THREE.ExtrudeGeometry(shape, { depth: top - floor, bevelEnabled: false });
  solid.rotateX(-Math.PI / 2);
  solid.translate(0, floor, 0);
  return mesh(parent, solid, finish, name);
}

const terracePeople = [
  [-20.6, 17.24, -16.3, .6], [-18.7, 17.24, -15.1, -2.0],
  [-9.7, 17.24, -18.9, 2.5], [-14.2, 17.24, -13.6, -.4],
];

export function designTowerPodium(asset) {
  // Match the restored Maya model even when a saved study assigns it a new asset ID.
  const parts = asset.source.children[0].children;
  const named = new Set(parts.filter(part => part.isMesh).map(part => part.name));
  if (!['polySurface506', 'Tower_V1_Column_01', 'Tower_V1_Column_13'].every(name => named.has(name))) return asset;
  const stone = material('#d7d1c2');
  const trim = material('#eee9de');
  const glass = material('#90b4c4', .24);
  const mullion = material('#647e90');
  const brick = material('#ac826c');
  const green = material('#597c56');
  const leaf = material('#71966a');
  const group = new THREE.Group();
  group.name = 'Tower V1 · Occupied podium and roof garden';
  const pavilions = [
    [[-25, -20], [-22, -24.8], [-8.2, -25.5], [-5.7, -15.5], [-7.6, -8.5],
      [-13, -8.4], [-18.8, -8.9], [-23.6, -13.8]],
    [[-5.1, -11.6], [16.1, -11.0], [25.7, 17.8], [24.2, 19.3], [7.2, 23.6],
      [3.0, 13.0], [-.2, 2.6], [-2.8, -4.7], [-6.2, -7.7]],
  ];
  for (const ring of pavilions) {
    prism(group, ring, -1.5, .65, stone, 'Grounded podium plinth');
    prism(group, ring, .65, 6.95, glass, 'Glazed occupied podium');
    prism(group, ring, 3.92, 4.23, trim, 'Podium intermediate floor band');
    prism(group, ring, 6.95, 7.92, stone, 'Podium cornice beneath the original slab');
    for (let i = 0; i < ring.length; i++) {
      const [x, z] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const length = Math.hypot(bx - x, bz - z);
      const bays = Math.max(1, Math.round(length / 2.45));
      for (let j = 0; j < bays; j++) {
        const fraction = j / bays;
        const pier = j === 0 || j % 3 === 0;
        box(group, x + (bx - x) * fraction, 3.84, z + (bz - z) * fraction, pier ? .66 : .13,
          6.75, pier ? .66 : .13, pier ? stone : mullion, pier ? 'Podium stone pier' : 'Glazing mullion');
      }
    }
  }

  const terrace = 17.23;
  for (const [x, z, w, d] of [[-20.7, -22.4, 6, 2.2], [-12.5, -24.5, 6.4, 1.85], [-11.3, -12.1, 4.1, 1.45]]) {
    box(group, x, terrace + .34, z, w, .68, d, brick, 'Raised garden planter');
    box(group, x, terrace + .73, z, w - .24, .13, d - .22, green, 'Planted terrace');
    for (const offset of [-w / 3, 0, w / 3]) {
      const shrub = mesh(group, new THREE.IcosahedronGeometry(.70, 1), leaf, 'Terrace planting');
      shrub.position.set(x + offset, terrace + 1.13, z);
      shrub.scale.y = .78;
    }
  }
  for (const [x, z] of [[-22.3, -22.4], [-12.7, -24.4]]) {
    const trunk = mesh(group, new THREE.CylinderGeometry(.11, .16, 2.15, 7), brick, 'Terrace tree trunk');
    trunk.position.set(x, terrace + 1.73, z);
    const crown = mesh(group, new THREE.IcosahedronGeometry(1.45, 1), green, 'Terrace tree canopy');
    crown.position.set(x, terrace + 3.22, z);
    crown.scale.y = 1.15;
  }
  for (const [x, z] of [[-19.0, -18.8], [-14.5, -17.0]]) {
    box(group, x, terrace + .79, z, 1.38, .13, .95, trim, 'Terrace table');
    box(group, x, terrace + .38, z, .14, .76, .14, mullion, 'Table leg');
    for (const dz of [-.9, .9]) {
      box(group, x, terrace + .43, z + dz, .63, .12, .51, brick, 'Patio seat');
      box(group, x, terrace + .20, z + dz, .32, .40, .30, mullion, 'Patio seat base');
    }
  }
  for (const [x, z] of [[-20.7, -15.0], [-10.5, -19.0]]) {
    box(group, x, terrace + .47, z, 2.65, .17, .57, brick, 'Garden bench');
    for (const dx of [-.98, .98]) box(group, x + dx, terrace + .22, z, .32, .43, .45, stone, 'Bench plinth');
  }
  asset.source.add(group);
  asset.terracePeople = terracePeople;
  return asset;
}
