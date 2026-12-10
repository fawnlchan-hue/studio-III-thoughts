import * as THREE from 'three';

const sceneLight = {
  stroll: ['#ffe1b6', 2.75, .55, -1.00, '#c6d7df'],
  retrieve: ['#ffe4bd', 2.45, .65, -1.24, '#c8d5db'],
  playground: ['#ffe5c0', 2.9, .67, .97, '#cad9df'],
  newspaper: ['#ffe0ae', 2.65, .65, -1.06, '#d3ded9'],
  'duck-pond': ['#ffdb9f', 2.6, .53, 1.36, '#cddbd7'],
  'garden-walk': ['#fff0c6', 2.72, .72, 1.31, '#d0ddd7'],
  directions: ['#ffe4bc', 2.65, .67, -.98, '#d0dadd'],
  'podium-shops': ['#ffe0a8', 2.75, .55, -.89, '#c5d5de'],
  'river-selfie': ['#ffd5a1', 3.0, .38, 1.78, '#c0d2dc'],
};

const finishes = {
  terrain: ['#9ba57b', 1, 0, 2.3, .34], parcels: ['#93996d', .99, 0, 4.5, .39], river: ['#628f9d', .42, .12, 4, .18],
  context: ['#c3c1b4', .92, 0, 1.3, .22],
  network: ['#d0c6ad', .92, 0, 8, .22], deckEdge: ['#a8aca6', .77, .06, 4.8, .18],
  residential: ['#b9927c', .86, 0, 4.3, .24], commercial: ['#a4a08b', .77, .06, 4.6, .21],
  amenities: ['#c4aa8b', .84, 0, 4.3, .22], public: ['#939f76', .98, 0, 2.7, .36],
  detail: ['#d2bfaa', .85, 0, 5.7, .21], planting: ['#7a8861', .97, 0, 9, .35],
  glazing: ['#a1afb0', .35, .16, 1.9, .10],
  amenityLibrary: ['#aab39b', .86, 0, 4, .23], amenityMuseum: ['#bd9d88', .86, 0, 5, .23],
  amenityTrim: ['#93978c', .54, .23, 6, .11], amenityCanopy: ['#79999f', .46, .28, 8, .12],
  poolWater: ['#67adbf', .22, .18, 4, .14], poolLane: ['#dce7df', .65, .05, 6, .08],
  paving: [null, .75, .06, 8, .18], timber: [null, .62, .07, 11, .22],
  foliage: [null, .93, 0, 12, .31], water: [null, .32, .13, 7, .21],
  fabric: [null, .97, 0, 25, .25], skin: [null, .87, 0, 8, .09], default: [null, .87, .02, 8, .16],
};

const finishEffects = [[], ['network', 'paving'], ['river', 'water', 'poolWater'], ['timber'],
  ['terrain', 'parcels', 'public'], ['context', 'residential', 'commercial', 'amenities', 'amenityLibrary', 'amenityMuseum']];
const plantingPlane = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0);
let journeyArtwork;

export function loadJourneyArtwork() {
  journeyArtwork ??= Promise.all(['sky', 'ash', 'birch', 'meadow'].map(async kind => {
    const url = new URL('./data/journey-' + kind + '.webp', import.meta.url);
    const map = await new THREE.TextureLoader().loadAsync(url.href).catch(() => null);
    if (map) map.colorSpace = THREE.SRGBColorSpace;
    return [kind, map];
  })).then(Object.fromEntries);
  return journeyArtwork;
}

function paintedPlantings(subject, camera, artwork) {
  const hidden = [], cards = [], materials = new Map(), plantings = [];
  subject?.traverse(node => { if (node.userData.journeyPlanting && node.visible) plantings.push(node); });
  subject?.updateWorldMatrix(true, true);
  for (const plant of plantings) {
    const { kind, x, y, z, height, width, depth, seed } = plant.userData.journeyPlanting;
    const map = artwork?.[kind];
    if (!map) continue;
    const parent = plant.parent;
    const eyes = parent.worldToLocal(camera.position.clone());
    if (!materials.has(kind)) {
      const cutout = { map, alphaTest: .36, side: THREE.DoubleSide, allowOverride: false };
      materials.set(kind, {
        color: new THREE.MeshLambertMaterial({ ...cutout, color: '#eee9d7', alphaToCoverage: true }),
        depth: new THREE.MeshDepthMaterial({ ...cutout, depthPacking: THREE.RGBADepthPacking }),
      });
    }
    const material = materials.get(kind);
    const patch = height === undefined;
    const pieces = patch ? Math.max(2, Math.min(7, Math.round(width * 4))) : 1;
    for (let i = 0; i < pieces; i++) {
      const dx = patch ? (2 * i / (pieces - 1) - 1) * width * .75 : 0;
      const dz = patch ? depth * .49 * Math.sin(seed + i * 2.4) : 0;
      const growth = patch ? .29 + .14 * Math.cos(seed + i * 1.9) ** 2 : height;
      const card = new THREE.Mesh(plantingPlane, material.color);
      card.position.set(x + dx, y + .01, z + dz);
      card.rotation.y = Math.atan2(eyes.x - card.position.x, eyes.z - card.position.z);
      card.scale.set(growth * map.image.width / map.image.height * (seed % 3 ? 1 : -1), growth, 1);
      card.castShadow = kind !== 'meadow';
      card.receiveShadow = true;
      card.customDepthMaterial = material.depth;
      parent.add(card);
      cards.push(card);
    }
    if (!patch) {
      plant.visible = false;
      hidden.push(plant);
    }
  }
  return { cards, dispose() {
    for (const plant of hidden) plant.visible = true;
    for (const card of cards) card.removeFromParent();
    for (const { color, depth } of materials.values()) {
      color.dispose();
      depth.dispose();
    }
  } };
}

let skyTexture;
function studioSky() {
  if (skyTexture) return skyTexture;
  const sheet = Object.assign(document.createElement('canvas'), { width: 512, height: 256 });
  const ctx = sheet.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, sheet.height);
  gradient.addColorStop(0, '#7199b5');
  gradient.addColorStop(.32, '#bfd8e7');
  gradient.addColorStop(.50, '#e7e8e0');
  gradient.addColorStop(.55, '#c3bdac');
  gradient.addColorStop(1, '#787866');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  for (const [x, y, w, h] of [[95,86,122,16],[185,99,146,13],[314,75,96,10],[393,89,124,13],[464,105,112,12]]) {
    ctx.save(); ctx.translate(x, y); ctx.scale(w, h);
    const cloud = ctx.createRadialGradient(0, 0, .12, 0, 0, 1);
    cloud.addColorStop(0, 'rgba(255,249,232,.74)');
    cloud.addColorStop(1, 'rgba(255,249,232,0)');
    ctx.fillStyle = cloud; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
  }
  skyTexture = new THREE.CanvasTexture(sheet);
  skyTexture.mapping = THREE.EquirectangularReflectionMapping;
  skyTexture.colorSpace = THREE.SRGBColorSpace;
  return skyTexture;
}

function detailMaterial(source, finish) {
  const role = Object.hasOwn(finishes, finish) ? finish : 'default';
  const [tone, roughness, metalness, frequency, amount] = finishes[role];
  const color = source.color.clone();
  if (tone) color.lerp(new THREE.Color(tone), .78);
  const material = new THREE.MeshStandardMaterial({
    color, roughness, metalness, map: source.map, transparent: source.transparent,
    opacity: source.opacity, depthWrite: source.depthWrite, alphaTest: source.alphaTest,
    side: source.side, vertexColors: source.vertexColors, clippingPlanes: source.clippingPlanes,
    flatShading: source.flatShading, envMapIntensity: ['glazing', 'water', 'river'].includes(role) ? .93 : .46,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.finishFrequency = { value: frequency };
    shader.uniforms.finishStrength = { value: amount };
    shader.uniforms.finishEffect = { value: finishEffects.findIndex(roles => roles.includes(role)) };
    shader.vertexShader = `varying vec3 finishAt;\n${shader.vertexShader}`.replace('#include <project_vertex>', `
      #include <project_vertex>
      vec4 finishPosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        finishPosition = instanceMatrix * finishPosition;
      #endif
      finishAt = (modelMatrix * finishPosition).xyz;
    `);
    shader.fragmentShader = `varying vec3 finishAt;
      uniform float finishFrequency;
      uniform float finishStrength;
      uniform int finishEffect;
      float grainAt(vec3 cell) { return fract(sin(dot(cell, vec3(12.9898, 78.233, 43.552))) * 43758.5453); }
      float surfaceGrain(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f*f*(3.0-2.0*f);
        vec2 a = mix(vec2(grainAt(i), grainAt(i+vec3(0,0,1))), vec2(grainAt(i+vec3(1,0,0)), grainAt(i+vec3(1,0,1))),f.x);
        vec2 b = mix(vec2(grainAt(i+vec3(0,1,0)), grainAt(i+vec3(0,1,1))), vec2(grainAt(i+vec3(1,1,0)), grainAt(i+vec3(1,1,1))),f.x);
        return mix(mix(a.x,b.x,f.y),mix(a.y,b.y,f.y),f.z);
      }
      ${shader.fragmentShader}`.replace('#include <color_fragment>', `
      #include <color_fragment>
      float wear = surfaceGrain(finishAt * finishFrequency) * 0.58 + surfaceGrain(finishAt * 0.71) * 0.42;
      diffuseColor.rgb *= 1.0 + (wear - 0.49) * finishStrength;
      if (finishEffect == 1) {
        vec2 tiles = vec2(finishAt.x * 0.9, finishAt.z * 1.58);
        tiles.x += mod(floor(tiles.y),2.0) * 0.50;
        vec2 seam = min(fract(tiles), 1.0 - fract(tiles));
        vec2 aa = max(fwidth(tiles), vec2(0.004));
        float joint = min(smoothstep(0.007,0.017+aa.x,seam.x),smoothstep(0.008,0.022+aa.y,seam.y));
        diffuseColor.rgb *= mix(0.87, 1.0, mix(joint, 1.0, clamp(max(aa.x,aa.y)*2.3,0.0,1.0)));
      } else if (finishEffect == 2) {
        float ripple = sin(finishAt.x * 7.9 + finishAt.z * 13.2 + sin(finishAt.x * 2.3)*1.25);
        diffuseColor.rgb *= 0.96 + .065 * ripple * (1.0-clamp(fwidth(ripple),0.0,1.0));
      } else if (finishEffect == 3) {
        diffuseColor.rgb *= 0.93 + .11 * surfaceGrain(finishAt * vec3(3.0,19.0,28.0));
      } else if (finishEffect == 4) {
        float wash = surfaceGrain(finishAt * .29) * .48 + surfaceGrain(finishAt * 1.12) * .35 + wear * .17;
        float grass = smoothstep(.25,.78,wash);
        diffuseColor.rgb *= mix(vec3(.70,.67,.45), vec3(1.10,1.18,1.02), grass);
      } else if (finishEffect == 5) {
        vec3 normalAt = normalize(cross(dFdx(finishAt), dFdy(finishAt)));
        float wall = 1.0 - smoothstep(.24,.90,abs(normalAt.y));
        float seam = dot(finishAt.xz, vec2(normalAt.z,-normalAt.x)) * 4.6;
        float joints = smoothstep(.025,.11 + fwidth(seam),abs(fract(seam)-.5));
        float readable = 1.0 - smoothstep(.12,.55,fwidth(seam));
        diffuseColor.rgb *= 1.0 - wall * readable * .15 * (1.0 - joints);
      }
    `);
  };
  material.customProgramCacheKey = () => 'journey-material';
  return material;
}

function applyFinishes(scene, materials, restored) {
  scene.traverseVisible(node => {
    if (!node.isMesh || node.material === undefined) return;
    const finish = node.userData.journeyFinish ?? node.userData.renderRole;
    const replace = (source, i) => {
      if (!source.color || source.isShaderMaterial || source.isMeshBasicMaterial) return source;
      const role = finish === 'network' && i > 0 ? 'deckEdge' : finish ?? (source.transparent ? 'glazing' : 'default');
      if (!materials.has(source)) materials.set(source, new Map());
      const variants = materials.get(source);
      if (!variants.has(role)) variants.set(role, detailMaterial(source, role));
      return variants.get(role);
    };
    restored.set(node, node.material);
    node.material = Array.isArray(node.material) ? node.material.map(replace) : replace(node.material, 0);
  });
}

function depthPreview(renderer, scene, camera, canvas, cards) {
  const width = Math.ceil(canvas.width / 3), height = Math.ceil(canvas.height / 3);
  const map = new THREE.WebGLRenderTarget(width, height);
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  const pixels = new Uint8Array(width * height * 4);
  try {
    scene.background = null;
    scene.overrideMaterial = material;
    renderer.shadowMap.enabled = false;
    renderer.setClearColor('#ffffff', 1);
    renderer.setRenderTarget(map);
    const original = cards.map(card => card.material);
    cards.forEach(card => { card.material = card.customDepthMaterial; });
    try { renderer.render(scene, camera); }
    finally { cards.forEach((card, index) => { card.material = original[index]; }); }
    renderer.readRenderTargetPixels(map, 0, 0, width, height, pixels);
    return { width, height, pixels };
  } finally {
    renderer.setRenderTarget(null);
    map.dispose(); material.dispose();
  }
}

export function architecturalJourney({ renderer, scene, camera, sun, ambient, outline, width, height, architecture, artwork, subject }) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const oldSize = renderer.getSize(new THREE.Vector2());
  const oldRatio = renderer.getPixelRatio();
  const state = {
    background: scene.background, environment: scene.environment, fog: scene.fog, override: scene.overrideMaterial,
    intensity: scene.environmentIntensity, tone: renderer.toneMapping, exposure: renderer.toneMappingExposure,
    color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), shadows: renderer.shadowMap.enabled,
    shadowUpdate: renderer.shadowMap.needsUpdate, sun: sun.visible, ambient: ambient.visible, outline: outline?.visible,
  };
  const [warmth, intensity, elevation, bearing, haze] = sceneLight[architecture.staging] ?? sceneLight.stroll;
  const target = architecture.target;
  const front = camera.position.clone().sub(target).setY(0).normalize();
  front.applyAxisAngle(new THREE.Vector3(0, 1, 0), bearing);
  const key = new THREE.DirectionalLight(warmth, intensity * .64);
  key.position.copy(target).addScaledVector(front, 36).add(new THREE.Vector3(0, elevation * 36, 0));
  key.target.position.copy(target);
  key.castShadow = true;
  key.shadow.mapSize.set(1536, 1536);
  Object.assign(key.shadow.camera, { left: -26, right: 26, top: 25, bottom: -25, near: .8, far: 130 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias = -.00024;
  key.shadow.normalBias = .039;
  key.shadow.radius = 3.2;
  const bounce = new THREE.HemisphereLight('#e2e9e6', '#c2b39a', 1.64);
  const fill = new THREE.DirectionalLight('#d5e6f4', architecture.staging === 'podium-shops' ? 1.05 : .57);
  fill.position.copy(camera.position).add(new THREE.Vector3(0, 4, 0));
  fill.target.position.copy(target);
  const originals = new Map(), materials = new Map();
  let depth, planting;
  try {
    if (outline) outline.visible = false;
    sun.visible = ambient.visible = false;
    scene.add(key, key.target, bounce, fill, fill.target);
    scene.background = artwork?.sky ?? studioSky();
    scene.environment = studioSky();
    scene.environmentIntensity = .52;
    scene.fog = new THREE.FogExp2(haze, architecture.staging === 'river-selfie' ? .008 : .013);
    applyFinishes(scene, materials, originals);
    planting = paintedPlantings(subject, camera, artwork);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = renderer.shadowMap.needsUpdate = true;
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.render(scene, camera);
    context.drawImage(renderer.domElement, 0, 0);
    depth = depthPreview(renderer, scene, camera, canvas, planting.cards);
  } finally {
    planting?.dispose();
    scene.remove(key, key.target, bounce, fill, fill.target);
    key.shadow.dispose();
    for (const [node, material] of originals) node.material = material;
    for (const variants of materials.values()) for (const material of variants.values()) material.dispose();
    scene.background = state.background;
    scene.environment = state.environment;
    scene.environmentIntensity = state.intensity;
    scene.fog = state.fog;
    scene.overrideMaterial = state.override;
    renderer.toneMapping = state.tone;
    renderer.toneMappingExposure = state.exposure;
    renderer.setClearColor(state.color, state.alpha);
    renderer.shadowMap.enabled = state.shadows;
    renderer.shadowMap.needsUpdate = state.shadows || state.shadowUpdate;
    renderer.setPixelRatio(oldRatio);
    renderer.setSize(oldSize.x, oldSize.y, false);
    ambient.visible = state.ambient;
    sun.visible = state.sun;
    if (outline) outline.visible = state.outline;
  }
  finishFrame(canvas, context, depth, camera, architecture.storyboard);
  return canvas;
}

function finishFrame(canvas, context, depth, camera, storyboard) {
  const { width, height } = canvas;
  const blur = Object.assign(document.createElement('canvas'), { width, height });
  const soft = blur.getContext('2d', { willReadFrequently: true });
  soft.filter = `blur(${Math.max(1.5, width / 510).toFixed(1)}px)`;
  soft.drawImage(canvas, 0, 0);
  const smooth = soft.getImageData(0, 0, width, height).data;
  const frame = context.getImageData(0, 0, width, height);
  const pixels = frame.data;
  const tooth = seed => (Math.imul(seed ^ (seed >>> 11), 0x45d9f3b) >>> 24) / 255 - .5;
  const tint = [15, 11, 7];
  const horizon = [240, 235, 223];
  for (let y = 0; y < height; y++) {
    const depthRow = (depth.height - 1 - Math.floor(y * depth.height / height)) * depth.width;
    const py = (y / height - .51) * 2;
    for (let x = 0; x < width; x++) {
      const p = y * width + x, i = p * 4;
      const d = (depthRow + Math.floor(x * depth.width / width)) * 4;
      const fraction = (depth.pixels[d] + depth.pixels[d+1] / 256 + depth.pixels[d+2] / 65536) / 256;
      const distance = camera.near * camera.far / (camera.far - fraction * (camera.far - camera.near));
      const haze = Math.min(1, Math.max(0, (distance - 14) / 94));
      const defocus = .32 + .19 * haze;
      const px = (x / width - .5) * 2;
      const shade = 1 - .017 * (px * px + py * py);
      const luma = pixels[i] * .2126 + pixels[i + 1] * .7152 + pixels[i + 2] * .0722;
      const pigment = Math.max(0, 1 - luma / 255);
      const fibre = tooth(Math.imul(Math.floor((x + y * .33) / 3), 17077) + Math.imul(Math.floor((y - x * .23) / 2), 77773));
      const grain = (tooth(p) * 9 + fibre * 7) * (.53 + pigment * .70);
      const dryEdge = Math.min(5, Math.max(0, smooth[i + 1] - pixels[i + 1] - 8) * .14) * (1 - haze);
      const right = i + (x < width - 1 ? 4 : 0), below = i + (y < height - 1 ? width * 4 : 0);
      const edge = Math.max(Math.abs(pixels[i + 1] - pixels[right + 1]), Math.abs(pixels[i + 1] - pixels[below + 1]));
      const ink = storyboard ? Math.min(17, Math.max(0, edge - 12) * .30) * (1 - .76 * haze) : 0;
      for (let channel = 0; channel < 3; channel++) {
        const base = pixels[i + channel] * (1 - defocus) + smooth[i + channel] * defocus;
        const wash = (.90 * base + .10 * luma) * .94 + tint[channel];
        pixels[i + channel] = (wash * (1 - haze * .09) + horizon[channel] * haze * .09) * shade + grain - dryEdge - ink;
      }
    }
  }
  context.putImageData(frame, 0, 0);
}
