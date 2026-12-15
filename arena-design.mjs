import * as THREE from 'three';
import { studioSky } from './journey-render.mjs';

const material = (color, roughness = .65, options = {}) => new THREE.MeshStandardMaterial({
  color, roughness, side: THREE.DoubleSide, ...options, userData: { keepStudyColor: true },
});

function mesh(parent, geometry, finish, name) {
  const object = new THREE.Mesh(geometry, finish);
  object.name = name;
  parent.add(object);
  return object;
}

function convexPlan(asset) {
  asset.source.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  const unique = new Map();
  asset.source.traverse(node => {
    if (!node.isMesh) return;
    const positions = node.geometry.attributes.position;
    for (let index = 0; index < positions.count; index++) {
      point.fromBufferAttribute(positions, index).applyMatrix4(node.matrixWorld);
      const x = Math.round(point.x * 1000) / 1000;
      const z = Math.round(point.z * 1000) / 1000;
      unique.set(x + ',' + z, [x, z]);
    }
  });
  const sorted = [...unique.values()].sort(([ax, az], [bx, bz]) => ax - bx || az - bz);
  const half = points => {
    const chain = [];
    for (const point of points) {
      while (chain.length > 1) {
        const [a, b] = chain.slice(-2);
        if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) > 0) break;
        chain.pop();
      }
      chain.push(point);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

function annulus(parent, outer, inner, floor, top, finish) {
  const shape = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)));
  shape.holes.push(new THREE.Path(inner.toReversed().map(([x, z]) => new THREE.Vector2(x, -z))));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: top - floor, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, floor, 0);
  mesh(parent, geometry, finish, 'Arena · Raised perimeter concourse');
}

const angularDistance = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function finishTile(sample) {
  const size = 128;
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const offset = (x + y * size) * 4;
    const value = sample(x, y, size);
    rgba.fill(value, offset, offset + 3);
    rgba[offset + 3] = 255;
  }
  const map = new THREE.DataTexture(rgba, size, size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

function grain(x, y) {
  const hash = Math.imul(x + 1, 374761393) ^ Math.imul(y + 17, 668265263);
  return ((Math.imul(hash ^ (hash >>> 13), 1274126177) >>> 24) / 255) - .5;
}

let arenaFinishes;
function arenaMaterials() {
  if (arenaFinishes) return arenaFinishes;
  const aggregate = finishTile((x, y) => 238 + 20 * grain(x, y) + 10 * grain(x >> 2, y >> 2));
  const pavers = finishTile((x, y, size) => {
    const half = size / 2;
    const joint = Math.min(x % half, half - x % half, y % half, half - y % half);
    return 248 + 4 * grain(x >> 6, y >> 6) - 26 * (1 - THREE.MathUtils.smoothstep(joint, 0, 1.5));
  });
  const panelCladding = finishTile((x, y, size) => {
    const seam = 1 - THREE.MathUtils.smoothstep(Math.min(x, size - x), .6, 2.9);
    return 253 + 3 * grain(x, y) - 60 * seam;
  });
  const bronzeGrain = finishTile((x, y) => 246 + 12 * grain(x, 0) + 5 * grain(x, y));
  const envMap = studioSky();
  arenaFinishes = {
    envelope: material('#fbfaf6', .44, { name: 'White enamel aluminum panels', map: panelCladding, side: THREE.FrontSide,
      metalness: .11, envMap, envMapIntensity: .43 }),
    roof: material('#e0e1d9', .38, { name: 'Satin aluminum roof rim', metalness: .30, envMap, envMapIntensity: .62 }),
    seating: material('#bfc5c8', .88, { name: 'Pale precast concrete seating bowl', map: aggregate,
      bumpMap: aggregate, bumpScale: .07 }),
    panels: material('#8b9caa', .56, { name: 'Blue-gray standing panels', metalness: .20, envMap, envMapIntensity: .48 }),
    frame: material('#444e58', .53, { name: 'Charcoal steel frame', metalness: .32, envMap, envMapIntensity: .53 }),
    glazing: material('#789eaf', .22, { name: 'Blue-gray glazing', metalness: .38, envMap, envMapIntensity: .94 }),
    stone: material('#d2c3ab', .89, { name: 'Buff architectural concrete', map: aggregate, bumpMap: aggregate, bumpScale: .06 }),
    paving: material('#d1c9b8', .93, { name: 'Precast concourse pavers', map: pavers }),
    screen: material('#a77a54', .46, { name: 'Satin bronze perforated screen', map: bronzeGrain,
      metalness: .55, envMap, envMapIntensity: .70 }),
    entry: material('#e7d7bc', .80, { name: 'Sandstone portal surround', map: aggregate, bumpMap: aggregate, bumpScale: .06 }),
  };
  return arenaFinishes;
}

function arenaEnvelope(parent, sections, finish) {
  // Unwrap the cladding along the outer edge so the panel joints keep a consistent spacing.
  const loop = [...sections, sections[0]];
  const positions = loop.flat(2);
  const indices = [], uv = [], lengthAt = [0];
  const width = sections[0].length;
  for (let i = 1; i < loop.length; i++) {
    const [x, y, z] = loop[i][3], [px, py, pz] = loop[i - 1][3];
    lengthAt.push(lengthAt[i - 1] + Math.hypot(x - px, y - py, z - pz));
  }
  const perimeter = lengthAt.at(-1);
  const panelCount = Math.max(1, Math.round(perimeter / 3.2));
  loop.forEach((section, i) => {
    const [x0, y0, z0] = section[0];
    for (const [x, y, z] of section) {
      uv.push(panelCount * lengthAt[i] / perimeter, Math.hypot(x - x0, y - y0, z - z0) / 2.6);
    }
  });
  for (let i = 0; i < sections.length; i++) {
    const other = i + 1;
    for (let j = 0; j < width; j++) {
      const next = (j + 1) % width;
      const a = i * width + j, b = other * width + j;
      const c = other * width + next, d = i * width + next;
      indices.push(a, d, b, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.attributes.normal;
  const end = sections.length * width;
  const normal = new THREE.Vector3(), opposite = new THREE.Vector3();
  for (let j = 0; j < width; j++) {
    normal.fromBufferAttribute(normals, j).add(opposite.fromBufferAttribute(normals, end + j)).normalize();
    normals.setXYZ(j, ...normal);
    normals.setXYZ(end + j, ...normal);
  }
  mesh(parent, geometry, finish, 'Arena · Flowing white entrance envelope');
}

export function designArena(asset) {
  const meshes = asset.source.children[0].children.filter(node => node.isMesh);
  const groups = new Set(meshes.flatMap(node => node.name.split(/\s+/)));
  if (!['BaseStrucFrame5', 'TopStruc6', 'RoofRim11'].every(name => groups.has(name))) return asset;

  asset.needsMaterialColors = false;
  const contour = convexPlan(asset);
  const finish = arenaMaterials();
  for (const node of meshes) {
    const name = node.name;
    node.material = /RoofRim/i.test(name) ? finish.roof : /TopStruc/i.test(name) ? finish.seating
      : /Panels|polySurface206/i.test(name) ? finish.panels
      : /Lattice|Frame/i.test(name) ? finish.frame : finish.glazing;
  }
  if (contour.length < 3) return asset;
  const group = new THREE.Group();
  group.name = 'Arena · Public entrances and staff screen';
  const count = 96;
  const threshold = Array.from({ length: count }, (_, index) => {
    const angle = index * Math.PI * 2 / count;
    const dx = Math.sin(angle), dz = Math.cos(angle);
    let radius = Infinity;
    for (let side = 0; side < contour.length; side++) {
      const [x, z] = contour[side];
      const [bx, bz] = contour[(side + 1) % contour.length];
      const ex = bx - x, ez = bz - z, det = dx * ez - dz * ex;
      if (det <= 1e-8) continue;
      radius = Math.min(radius, (x * ez - z * ex) / det);
    }
    return { angle, dx, dz, radius };
  });
  if (!threshold.every(point => Number.isFinite(point.radius) && point.radius > 0)) return asset;
  const portals = [
    { bearing: 0, width: .36 },                 // Main arrival from the study forecourt
    { bearing: Math.PI, width: .26 },
    { bearing: Math.PI * 1.5, width: .24 },       // Secondary public approach
  ];
  const portalAt = angle => portals.some(({ bearing, width }) => angularDistance(angle, bearing) < width);
  const staffAt = angle => angularDistance(angle, Math.PI / 2) < .60;
  const arrivalLift = angle => Math.max(...portals.map(({ bearing, width }) => {
    const distance = angularDistance(angle, bearing);
    return 1 - THREE.MathUtils.smoothstep(distance, width * .27, width + .32);
  }));
  const spine = threshold.map(({ angle, dx, dz, radius }, i) => {
    const smooth = [-2, -1, 0, 1, 2].reduce((sum, step) =>
      sum + threshold[(i + step + count) % count].radius * (3 - Math.abs(step)), 0) / 9;
    return { angle, dx, dz, radius: smooth * .88 + radius * .12, lift: arrivalLift(angle) };
  });
  const ring = delta => spine.map(({ dx, dz, radius }) => [(radius + delta) * dx, (radius + delta) * dz]);
  const outer = spine.map(({ dx, dz, radius, lift }) => [(radius + 3.45 + .70 * lift) * dx, (radius + 3.45 + .70 * lift) * dz]);
  const screen = ring(2.40);
  annulus(group, ring(.75), ring(-3.3), 6.50, 7.04, finish.paving);
  arenaEnvelope(group, spine.map(({ angle, dx, dz, radius, lift }) => {
    const sweep = .42 * Math.sin(angle * 2 - .6);
    // The inner edge folds back into the bowl. The perimeter rises and widens over the public gates.
    const profile = [
      [-2.25, 8.25 + .85 * lift], [-.60, 8.86 + 1.62 * lift], [1.57, 8.40 + 3.55 * lift],
      [3.45 + .70 * lift, 7.26 + 4.22 * lift], [3.30 + .70 * lift, 5.25 + 4.50 * lift],
      [2.42 + .62 * lift, 5.75 + 3.75 * lift], [-.35, 7.39 + 1.18 * lift], [-2.25, 7.82 + .85 * lift],
    ];
    return profile.map(([offset, y]) => [(radius + offset) * dx, y + sweep, (radius + offset) * dz]);
  }), finish.envelope);
  const panels = new Map();
  function panel(a, b, from, to, lower, upper, thickness, finish, label) {
    const ax = THREE.MathUtils.lerp(a[0], b[0], from), az = THREE.MathUtils.lerp(a[1], b[1], from);
    const bx = THREE.MathUtils.lerp(a[0], b[0], to), bz = THREE.MathUtils.lerp(a[1], b[1], to);
    const geometry = new THREE.BoxGeometry(Math.hypot(bx - ax, bz - az), upper - lower, thickness);
    geometry.rotateY(-Math.atan2(bz - az, bx - ax));
    geometry.translate((ax + bx) / 2, (lower + upper) / 2, (az + bz) / 2);
    if (!panels.has(label)) panels.set(label, { finish, positions: [], normals: [], uv: [], indices: [] });
    const { positions, normals, uv, indices } = panels.get(label);
    const start = positions.length / 3;
    positions.push(...geometry.attributes.position.array);
    normals.push(...geometry.attributes.normal.array);
    uv.push(...geometry.attributes.uv.array);
    for (const index of geometry.index.array) indices.push(index + start);
    geometry.dispose();
  }
  for (let index = 0; index < count; index++) {
    const a = screen[index], b = screen[(index + 1) % count];
    const angle = (index + .5) * Math.PI * 2 / count;
    if (portalAt(angle)) {
      const head = 6.22 + 3.74 * arrivalLift(angle);
      if (!portalAt(angle - 2 * Math.PI / count)) panel(a, b, 0, .30, -1.8, head, .75, finish.entry, 'Public portal jamb');
      if (!portalAt(angle + 2 * Math.PI / count)) panel(a, b, .70, 1, -1.8, head, .75, finish.entry, 'Public portal jamb');
      continue;
    }
    const staff = staffAt(angle);
    const serviceDoor = staff && angularDistance(angle, Math.PI / 2) < .065;
    panel(a, b, 0, 1, 6.35, 7.15, .20, staff ? finish.screen : finish.stone,
      staff ? 'Staff screen header' : 'Outer colonnade header');
    if (serviceDoor) continue;
    if (staff) {
      for (const y of [1.9, 3.55, 5.1]) panel(a, b, 0, 1, y, y + .20, .16, finish.screen, 'Perforated staff screen');
      for (const u of [0, .25, .50, .75]) panel(a, b, u, u + .10, -.35, 6.35, .18, finish.screen, 'Perforated staff screen');
    } else {
      panel(a, b, 0, .19, -1.8, 6.35, .38, finish.stone, 'Public arcade pier');
      panel(a, b, .19, 1, -.30, .68, .26, finish.stone, 'Public arcade seat wall');
    }
  }
  for (const [label, { finish, positions, normals, uv, indices }] of panels) {
    const geometry = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
      .setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
      .setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      .setIndex(indices);
    mesh(group, geometry, finish, label);
  }
  // Make room for the outer concourse within the original study parcel.
  const compact = new THREE.Group();
  compact.add(...asset.source.children.slice(), group);
  compact.scale.set(.90, 1, .90);
  asset.source.add(compact);
  asset.outline = [outer.map(([x, z]) => ({ x: x * .90, z: z * .90 }))];
  asset.width = .90 * (Math.max(...outer.map(p => p[0])) - Math.min(...outer.map(p => p[0])));
  asset.depth = .90 * (Math.max(...outer.map(p => p[1])) - Math.min(...outer.map(p => p[1])));
  return asset;
}
