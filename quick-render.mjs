import * as THREE from 'three';

const palette = {
  terrain: '#a5d9ae', river: '#287aa9', context: '#d7e8eb', network: '#f0fbf9', deckEdge: '#648dad',
  residential: '#83a9ca', commercial: '#467da9', amenities: '#d2e9ef', public: '#c5e7d1', unassigned: '#bcd5de',
  detail: '#e4f6ef', planting: '#478760', glazing: '#91d9f5',
  amenityLibrary: '#c5dada', amenityMuseum: '#e0cfbb', amenityTrim: '#83817e', amenityCanopy: '#549cab', poolWater: '#419eb9', poolLane: '#ebf5eb',
};

export function illustrateView({ renderer, scene, camera, sun, ambient, outline, useSolarLighting, width, height }) {
  const size = renderer.getSize(new THREE.Vector2());
  const ratio = renderer.getPixelRatio();
  const scale = 1950 / Math.max(size.x, size.y);
  const canvas = Object.assign(document.createElement('canvas'), {
    width: width ?? Math.max(1, Math.round(size.x * scale)), height: height ?? Math.max(1, Math.round(size.y * scale)),
  });
  const pixels = canvas.getContext('2d', { willReadFrequently: true });
  const colors = new Map();
  const background = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  const sunColor = sun.color.clone(), intensity = sun.intensity, position = sun.position.clone();
  const sky = ambient.color.clone(), ground = ambient.groundColor.clone(), fill = ambient.intensity;
  const shadows = renderer.shadowMap.enabled, cast = sun.castShadow;
  const outlineVisible = outline?.visible;
  try {
    if (outline) outline.visible = false;
    scene.traverseVisible(node => {
      const role = node.userData.renderRole;
      if (!node.isMesh || !Object.hasOwn(palette, role)) return;
      [].concat(node.material).forEach((material, i) => {
        if (!material.color || colors.has(material)) return;
        colors.set(material, material.color.clone());
        material.color.set(role === 'network' && i > 0 ? palette.deckEdge : palette[role]);
      });
    });
    renderer.setClearColor('#aee6f2', 1);
    if (!useSolarLighting) {
      ambient.color.set('#cfebff');
      ambient.groundColor.set('#799ac9');
      ambient.intensity = 1.12;
      if (sun.position.y <= sun.target.position.y + 1) sun.position.copy(sun.target.position).add(new THREE.Vector3(-420, 700, 450));
      sun.color.set('#fff3d1');
      sun.intensity = 2.35;
      sun.castShadow = renderer.shadowMap.enabled = true;
    }
    renderer.shadowMap.needsUpdate = renderer.shadowMap.enabled;
    renderer.setPixelRatio(1);
    renderer.setSize(canvas.width, canvas.height, false);
    renderer.render(scene, camera);
    pixels.drawImage(renderer.domElement, 0, 0);
  } finally {
    if (outline) outline.visible = outlineVisible;
    for (const [material, color] of colors) material.color.copy(color);
    renderer.setClearColor(background, alpha);
    sun.color.copy(sunColor);
    sun.position.copy(position);
    sun.intensity = intensity;
    ambient.color.copy(sky);
    ambient.groundColor.copy(ground);
    ambient.intensity = fill;
    sun.castShadow = cast;
    renderer.shadowMap.enabled = shadows;
    renderer.shadowMap.needsUpdate = shadows;
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
  }
  finishIllustration(pixels, canvas.width, canvas.height);
  return canvas;
}

function finishIllustration(pixels, width, height) {
  const source = pixels.getImageData(0, 0, width, height);
  const result = pixels.createImageData(width, height);
  const raw = source.data, target = result.data;
  const luminance = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < raw.length; i += 4, p++) luminance[p] = .24 * raw[i] + .65 * raw[i + 1] + .11 * raw[i + 2];
  for (let y = 0; y < height; y++) {
    const haze = .13 * (1 - y / height) ** 2;
    for (let x = 0; x < width; x++) {
      const p = y * width + x, i = p * 4;
      const right = luminance[p + (x < width - 1 ? 1 : 0)];
      const below = luminance[p + (y < height - 1 ? width : 0)];
      const edge = Math.max(Math.abs(luminance[p] - right), Math.abs(luminance[p] - below));
      const ink = Math.min(.30, Math.max(0, edge - 12) / 150);
      const tooth = ((Math.imul(p ^ (p >>> 11), 0x45d9f3b) >>> 24) / 255 - .5) * 9;
      const brush = .8 * Math.sin(x * .16 + y * .07) + 1.2 * Math.sin(x * .034 - y * .10);
      target[i] = (raw[i] * (1 - haze) + 205 * haze) * (1 - ink) + 24 * ink + tooth + brush;
      target[i + 1] = (raw[i + 1] * (1 - haze) + 237 * haze) * (1 - ink) + 64 * ink + tooth + brush;
      target[i + 2] = (raw[i + 2] * (1 - haze) + 249 * haze) * (1 - ink) + 103 * ink + tooth + brush;
      target[i + 3] = 255;
    }
  }
  pixels.putImageData(result, 0, 0);
}
