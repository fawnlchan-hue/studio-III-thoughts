import * as THREE from 'three';

const palette = {
  terrain: '#a5d9ae', river: '#287aa9', context: '#d7e8eb', network: '#f0fbf9', deckEdge: '#648dad',
  residential: '#9bb0b9', commercial: '#648fa7', amenities: '#d5c9b8', public: '#bccfab', unassigned: '#bfd0d5',
  detail: '#e5e9de', planting: '#527953', glazing: '#a5cddd',
  amenityLibrary: '#c5dada', amenityMuseum: '#e0cfbb', amenityTrim: '#83817e', amenityCanopy: '#549cab', poolWater: '#419eb9', poolLane: '#ebf5eb',
  splashCourt: '#cfc6b3', splashWalk: '#f4ead1', splashPad: '#69afbf', splashInlay: '#c8e7e6',
  splashGarden: '#6b9364', splashFlowers: '#9a7caa', splashRoof: '#e8d2a1',
  parkGround: '#8db780', planterWall: '#c4c6b4', planterSoil: '#647b58',
};

export const illustrationBackground = '#aee6f2';
export const illustrationDaylight = {
  sun: '#fff3d1', sunIntensity: 2.35, sky: '#cfebff', ground: '#799ac9', ambientIntensity: 1.12,
};
const illustrationColors = Object.fromEntries(Object.entries(palette).map(([role, color]) => [role, new THREE.Color(color)]));

export function createIllustrationPass(renderer, scene) {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    samples: Math.min(4, renderer.capabilities.maxSamples),
  });
  const size = new THREE.Vector2();
  const colors = new Map();
  const finishScene = new THREE.Scene();
  const finishCamera = new THREE.Camera();
  const finish = new THREE.ShaderMaterial({
    uniforms: { frame: { value: target.texture }, frameSize: { value: size } },
    depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    vertexShader: `
      varying vec2 frameUv;
      void main() {
        frameUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D frame;
      uniform vec2 frameSize;
      varying vec2 frameUv;
      vec3 sampleFrame(vec2 uv) {
        return sRGBTransferOETF(texture2D(frame, uv)).rgb;
      }
      void main() {
        vec2 texel = 1.0 / frameSize;
        vec3 raw = sampleFrame(frameUv);
        vec3 weights = vec3(0.24, 0.65, 0.11);
        float luma = dot(raw, weights);
        float right = dot(sampleFrame(frameUv + vec2(texel.x, 0.0)), weights);
        float below = dot(sampleFrame(frameUv - vec2(0.0, texel.y)), weights);
        float edge = max(abs(luma - right), abs(luma - below));
        float ink = min(0.30, max(0.0, edge * 255.0 - 12.0) / 150.0);
        float haze = 0.13 * frameUv.y * frameUv.y;
        vec2 pixel = floor(vec2(frameUv.x, 1.0 - frameUv.y) * frameSize);
        float tooth = (fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715)))) - 0.5) * 9.0;
        float brush = 0.8 * sin(pixel.x * 0.16 + pixel.y * 0.07) + 1.2 * sin(pixel.x * 0.034 - pixel.y * 0.10);
        vec3 color = mix(raw, vec3(205.0, 237.0, 249.0) / 255.0, haze);
        color = mix(color, vec3(24.0, 64.0, 103.0) / 255.0, ink);
        gl_FragColor = vec4(color + (tooth + brush) / 255.0, 1.0);
      }
    `,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), finish);
  screen.frustumCulled = false;
  finishScene.add(screen);

  function refreshMaterials() {
    colors.clear();
    scene.traverse(node => {
      const role = node.userData.renderRole;
      if (!node.isMesh || !Object.hasOwn(illustrationColors, role)) return;
      [].concat(node.material).forEach((material, index) => {
        if (!material.color || material.userData.keepStudyColor || colors.has(material)) return;
        const color = illustrationColors[role === 'network' && index > 0 ? 'deckEdge' : role];
        colors.set(material, { color, original: material.color.clone() });
      });
    });
  }

  function render(camera, finish = true) {
    if (finish) {
      renderer.getDrawingBufferSize(size);
      target.setSize(size.x, size.y);
    }
    for (const [material, { color, original }] of colors) {
      original.copy(material.color);
      material.color.copy(color);
    }
    try {
      if (finish) renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    } finally {
      if (finish) renderer.setRenderTarget(null);
      for (const [material, { original }] of colors) material.color.copy(original);
    }
    if (finish) renderer.render(finishScene, finishCamera);
  }

  return { refreshMaterials, render };
}

export function illustrateView({ renderer, render, camera, outline, width, height }) {
  const size = renderer.getSize(new THREE.Vector2());
  const ratio = renderer.getPixelRatio();
  const scale = 1950 / Math.max(size.x, size.y);
  const canvas = Object.assign(document.createElement('canvas'), {
    width: width ?? Math.max(1, Math.round(size.x * scale)), height: height ?? Math.max(1, Math.round(size.y * scale)),
  });
  const outlineVisible = outline?.visible;
  try {
    if (outline) outline.visible = false;
    renderer.setPixelRatio(1);
    renderer.setSize(canvas.width, canvas.height, false);
    render(camera);
    canvas.getContext('2d').drawImage(renderer.domElement, 0, 0);
  } finally {
    if (outline) outline.visible = outlineVisible;
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
  }
  return canvas;
}
