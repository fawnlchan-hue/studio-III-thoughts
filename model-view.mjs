import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { createFauna } from './fauna.mjs';
import { createPeople } from './people.mjs';

export const groups = {
  network: 'Site network',
  parcels: 'Parcels',
  terrain: 'Terrain',
  river: 'River',
  context: 'Existing buildings',
};

export const programs = {
  original: ['Maya material', null],
  public: ['Green / public space', '#607757'],
  residential: ['Residential', '#9d436a'],
  commercial: ['Commercial', '#75529d'],
  amenities: ['Public amenities', '#65334b'],
  attraction: ['Attraction point', '#dbad46'],
};

export const terrainColor = '#bdbf9f';
const fixedColors = {
  terrain: terrainColor,
  river: '#8cadb8',
  context: '#bdb7b5',
};
const editableGroups = ['parcels', 'network'];

export function meshLabel(path) {
  return path.split('|').at(-2).replaceAll('_', ' ');
}

export function fitOrthographic(camera, box, direction, aspect) {
  const center = box.getCenter(new THREE.Vector3());
  camera.position.copy(center).addScaledVector(direction.clone().normalize(), 3300);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const corner = new THREE.Vector3();
  let w = 0, h = 0;
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    corner.set(x, y, z).sub(center);
    w = Math.max(w, Math.abs(right.dot(corner)));
    h = Math.max(h, Math.abs(up.dot(corner)));
  }
  const radius = Math.max(h, w / aspect) * 1.07;
  Object.assign(camera, { left: -radius * aspect, right: radius * aspect, top: radius, bottom: -radius, zoom: 1 });
  camera.updateProjectionMatrix();
  return radius * 2;
}

export function createViewport(stage, data, onSelect, {
  pickGroups = editableGroups, roamingTracks = [], onCameraChange, onMiss, onContextLost,
  preserveDrawingBuffer = true, pixelRatioLimit = 2, projectBounds,
} = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatioLimit));
  renderer.localClippingEnabled = true;
  renderer.setClearColor('#e9e5df');
  renderer.domElement.setAttribute('aria-label', 'West Village model');
  stage.append(renderer.domElement);

  const scene = new THREE.Scene();
  const fauna = roamingTracks.length ? createFauna(data, roamingTracks) : null;
  const people = roamingTracks.length ? createPeople(data, roamingTracks) : null;
  renderer.domElement.dataset.fauna = fauna?.group.userData.population ?? 0;
  renderer.domElement.dataset.riverGuests = fauna?.group.userData.riverGuests?.join(', ') ?? '';
  renderer.domElement.dataset.people = people?.group.userData.population ?? 0;
  renderer.domElement.dataset.bicycles = people?.group.userData.bicycles ?? 0;
  if (fauna) scene.add(fauna.group);
  if (people) scene.add(people.group);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 12000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.zoomToCursor = true;
  controls.minZoom = 0.07;
  controls.maxZoom = 1000;

  const sun = new THREE.DirectionalLight('#fff6ed', 1.75);
  sun.position.set(-420, 700, 450);
  const ambient = new THREE.HemisphereLight('#fff8f4', '#a29caa', 1.5);
  const daylight = { sun: sun.color.clone(), sky: ambient.color.clone(), ground: ambient.groundColor.clone() };
  scene.add(sun, sun.target, ambient);
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const clipPlane = new THREE.Plane();
  const clipPlanes = [clipPlane];
  const meshes = new Map();
  const pickable = [];
  const selectColor = new THREE.Color('#c55391');

  for (const object of data.objects) {
    const flatShading = object.group === 'terrain' || object.group === 'context';
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(object.positions, 3));
    geometry.computeBoundingBox();
    const anchor = geometry.boundingBox.getCenter(new THREE.Vector3());
    anchor.y = geometry.boundingBox.min.y;
    geometry.translate(-anchor.x, -anchor.y, -anchor.z);
    if (object.group === 'network' || object.group === 'terrain') {
      const uv = [];
      const scale = object.group === 'network' ? 6 : 1;
      for (let i = 0; i < object.positions.length; i += 3) uv.push(object.positions[i] / scale, object.positions[i + 2] / scale);
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    }
    const colors = [];
    const indices = [];
    const materials = object.parts.map((part, index) => {
      geometry.addGroup(indices.length, part.triangles.length, index);
      for (const entry of part.triangles) indices.push(entry);
      const fixed = fixedColors[object.group];
      const color = fixed ? new THREE.Color(fixed)
        : part.color ? new THREE.Color(...part.color)
        : new THREE.Color('#a59da1');
      colors.push(color);
      return new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, flatShading });
    });
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    const mesh = new THREE.Mesh(geometry, materials);
    mesh.name = object.path;
    mesh.userData.renderRole = object.group;
    mesh.position.copy(anchor);
    mesh.castShadow = !['parcels', 'river'].includes(object.group);
    mesh.receiveShadow = true;

    const editable = editableGroups.includes(object.group);
    const record = { mesh, colors, anchor, group: object.group, editable, label: meshLabel(object.path) };
    meshes.set(object.path, record);
    if (pickGroups.includes(object.group)) pickable.push(mesh);
    scene.add(mesh);
  }

  scene.updateMatrixWorld(true);
  const bounds = new THREE.Box3();
  for (const { mesh } of meshes.values()) bounds.expandByObject(mesh);
  const shadowCenter = bounds.getCenter(new THREE.Vector3());
  const shadowRadius = bounds.getSize(new THREE.Vector3()).length() * .6;
  const frustum = sun.shadow.camera;
  Object.assign(frustum, { left: -shadowRadius, right: shadowRadius, top: shadowRadius, bottom: -shadowRadius, far: 4 * shadowRadius });
  frustum.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048);
  const shadowTexel = 2 * shadowRadius / sun.shadow.mapSize.x;
  sun.shadow.normalBias = shadowTexel * .9;
  sun.shadow.bias = -shadowTexel * .8 / frustum.far;
  sun.shadow.radius = .7;

  let studyObjects, studyOutline, journeyObjects;
  let view = 'axo';
  let frame = 'project';
  let size = 100;
  let selected = '';
  let currentState;
  let outline;
  let queued = false;
  let animalFrame = 0;
  let lastAnimalFrame = 0;
  let wildlifeTime = 0;
  let drawCost = 0;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const available = () => !renderer.getContext().isContextLost();
  const visible = () => !stage.hidden && stage.clientWidth > 0 && !document.hidden && available();
  function render() {
    const start = performance.now();
    renderer.render(scene, camera);
    drawCost = Math.max(performance.now() - start, drawCost * .8);
  }
  function repaint() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (visible()) render();
    });
  }
  function setSolar(solar, shadows) {
    if (solar) {
      sun.target.position.copy(shadowCenter);
      sun.position.fromArray(solar.direction).multiplyScalar(2 * shadowRadius).add(shadowCenter);
      sun.color.set('#ffd084');
      sun.intensity = 3.05 * solar.beam / 1050;
      ambient.color.set('#bac6ff');
      ambient.groundColor.set('#8271ac');
      ambient.intensity = solar.altitude > 0 ? 1.03 : .37;
      renderer.domElement.dataset.sunAltitude = solar.altitude.toFixed(2);
      renderer.domElement.dataset.sunAzimuth = solar.azimuth.toFixed(2);
    } else {
      sun.target.position.set(0, 0, 0);
      sun.position.set(-420, 700, 450);
      sun.color.copy(daylight.sun);
      sun.intensity = 1.75;
      ambient.color.copy(daylight.sky);
      ambient.groundColor.copy(daylight.ground);
      ambient.intensity = 1.5;
      delete renderer.domElement.dataset.sunAltitude;
      delete renderer.domElement.dataset.sunAzimuth;
    }
    sun.castShadow = renderer.shadowMap.enabled = Boolean(shadows && solar?.beam > .001);
    renderer.shadowMap.needsUpdate = sun.castShadow;
    renderer.domElement.dataset.sunShadows = String(sun.castShadow);
    repaint();
  }
  function moveFauna(time) {
    animalFrame = 0;
    if (!(fauna?.group.visible || people?.group.visible) || !visible() || reducedMotion.matches) {
      lastAnimalFrame = 0;
      return;
    }
    if (!lastAnimalFrame || time - lastAnimalFrame >= Math.max(65, drawCost * 3)) {
      wildlifeTime += lastAnimalFrame ? Math.min(.12, (time - lastAnimalFrame) / 1000) : 0;
      lastAnimalFrame = time;
      if (fauna?.group.visible) fauna.step(wildlifeTime, true);
      if (people?.group.visible) people.step(wildlifeTime, true);
      repaint();
    }
    animalFrame = requestAnimationFrame(moveFauna);
  }
  function wakeFauna() {
    if ((fauna?.group.visible || people?.group.visible) && !animalFrame) animalFrame = requestAnimationFrame(moveFauna);
  }
  function showFauna(visible) {
    if (!fauna) return;
    fauna.group.visible = visible;
    repaint();
    wakeFauna();
  }
  function showPeople(visible) {
    if (!people) return;
    people.group.visible = visible;
    repaint();
    wakeFauna();
  }
  function setStudyPaths(paths, lanes, destinations) {
    if (!people) return;
    people.setStudyPaths(paths, lanes, destinations);
    renderer.domElement.dataset.mobility = people.group.userData.mobility.join(', ');
    people.step(wildlifeTime, false);
    repaint();
  }
  document.addEventListener('visibilitychange', wakeFauna);
  document.addEventListener('visibilitychange', repaint);
  reducedMotion.addEventListener('change', wakeFauna);
  function cameraState() {
    return { view, frame, size, zoom: camera.zoom, position: camera.position.toArray(), target: controls.target.toArray() };
  }
  controls.addEventListener('change', () => {
    repaint();
    onCameraChange?.(cameraState());
  });

  function restoreCamera(saved) {
    const validPoint = point => Array.isArray(point) && point.length === 3 && point.every(Number.isFinite);
    if (!validPoint(saved?.position) || !validPoint(saved.target)
      || !Number.isFinite(saved.size) || saved.size <= 0 || !Number.isFinite(saved.zoom)
      || saved.zoom < controls.minZoom || saved.zoom > controls.maxZoom) return false;
    const position = new THREE.Vector3().fromArray(saved.position);
    const target = new THREE.Vector3().fromArray(saved.target);
    const distance = position.distanceTo(target);
    const span = bounds.getSize(new THREE.Vector3()).length();
    if (distance < .01 || distance > camera.far * .9 || saved.size > span * 20
      || !bounds.clone().expandByScalar(span * .25).containsPoint(target)) return false;
    if (['axo', 'plan', 'elevation'].includes(saved.view)) view = saved.view;
    if (['project', 'site'].includes(saved.frame)) frame = saved.frame;
    size = saved.size;
    camera.zoom = saved.zoom;
    camera.position.copy(position);
    controls.target.copy(target);
    camera.lookAt(controls.target);
    resize();
    controls.update();
    return true;
  }

  function resize() {
    const width = Math.max(stage.clientWidth, 1);
    const height = Math.max(stage.clientHeight, 1);
    const radius = size / 2;
    const aspect = width / height;
    camera.left = -radius * aspect;
    camera.right = radius * aspect;
    camera.top = radius;
    camera.bottom = -radius;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    repaint();
    wakeFauna();
  }
  new ResizeObserver(resize).observe(stage);
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    renderer.shadowMap.needsUpdate = sun.castShadow;
    resize();
  });
  renderer.domElement.addEventListener('webglcontextlost', () => onContextLost?.());

  function setView(nextView, nextFrame = frame, focusBox, focusDirection) {
    view = nextView;
    frame = nextFrame;
    const box = focusBox ?? (frame === 'site' ? bounds : projectBounds ?? bounds);
    const direction = focusDirection ?? {
      axo: new THREE.Vector3(-0.42, 0.72, 1),
      plan: new THREE.Vector3(0, 1, 0.00001),
      elevation: new THREE.Vector3(0, 0, 1),
    }[view];
    box.getCenter(controls.target);
    const aspect = Math.max(stage.clientWidth, 1) / Math.max(stage.clientHeight, 1);
    size = fitOrthographic(camera, box, direction, aspect);
    resize();
    controls.update();
  }

  function apply(state) {
    currentState = state;
    const { axis, level, flipped } = state.cut;
    const clip = axis === 'off' ? [] : clipPlanes;
    clipPlane.normal.set(0, 0, 0);
    if (axis !== 'off') clipPlane.normal[axis] = flipped ? -1 : 1;
    clipPlane.constant = -level * (flipped ? -1 : 1);

    for (const [id, record] of meshes) {
      const { mesh, anchor, group, colors } = record;
      const edit = state.edits[id];
      mesh.visible = state.layers[group];
      mesh.position.set(anchor.x + (edit?.offsetX ?? 0), anchor.y + (edit?.lift ?? 0), anchor.z + (edit?.offsetZ ?? 0));
      mesh.scale.set((edit?.width ?? 100) / 100, (edit?.height ?? 100) / 100, (edit?.depth ?? 100) / 100);
      mesh.rotation.y = THREE.MathUtils.degToRad(edit?.rotation ?? 0);
      const assigned = programs[edit?.program]?.[1];
      for (const [index, material] of mesh.material.entries()) {
        const configured = state.materials?.[id]?.[index];
        if (assigned || configured?.color) material.color.set(assigned ?? configured.color);
        else material.color.copy(colors[index]);
        if (material.map !== (configured?.map ?? null)) {
          material.map = configured?.map ?? null;
          material.needsUpdate = true;
        }
        material.alphaTest = configured?.alphaTest ?? 0;
        if (id === selected) material.color.lerp(selectColor, 0.42);
        material.clippingPlanes = clip;
      }
    }
    if (outline) outline.material.clippingPlanes = clip;
    if (sun.castShadow) renderer.shadowMap.needsUpdate = true;
    repaint();
  }

  function select(id) {
    if (outline) {
      outline.removeFromParent();
      outline.geometry.dispose();
      outline.material.dispose();
      outline = undefined;
    }
    selected = id;
    const mesh = meshes.get(id)?.mesh;
    if (mesh) {
      const edges = new THREE.EdgesGeometry(mesh.geometry, 28);
      outline = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({
        color: '#8c285c', clippingPlanes: currentState.cut.axis === 'off' ? [] : clipPlanes,
      }));
      mesh.add(outline);
    }
    apply(currentState);
  }

  let pointerStart;
  const ray = new THREE.Raycaster();
  renderer.domElement.addEventListener('pointerdown', event => {
    if (event.button === 0 && event.isPrimary) pointerStart = [event.clientX, event.clientY];
  });
  renderer.domElement.addEventListener('pointerup', event => {
    if (event.button !== 0 || !event.isPrimary || !pointerStart) return;
    const movement = Math.hypot(event.clientX - pointerStart[0], event.clientY - pointerStart[1]);
    pointerStart = undefined;
    if (movement > 4) return;
    const rect = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(
      (event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2,
    ), camera);
    scene.updateMatrixWorld(true);
    const studyGround = studyObjects?.children.filter(mesh => mesh.userData.studyGround) ?? [];
    const hits = ray.intersectObjects([...pickable.filter(mesh => mesh.visible), ...studyGround], false);
    const hit = hits.find(item => {
      if (currentState.cut.axis !== 'off' && clipPlane.distanceToPoint(item.point) < 0) return false;
      const { material } = item.object;
      const face = Array.isArray(material) ? material[item.face?.materialIndex] : material;
      const { map, alphaTest } = face ?? {};
      return !alphaTest || !item.uv || !map?.userData.alphaAt ||
        map.userData.alphaAt(map.transformUv(item.uv.clone())) >= alphaTest;
    });
    if (hit) onSelect(hit.object.name, hit.point);
    else onMiss?.();
  });
  renderer.domElement.addEventListener('pointercancel', () => { pointerStart = undefined; });

  function exportObj() {
    scene.updateMatrixWorld(true);
    const lines = ['# West Village | Studio III', '# Units: meters. Up: Y. Visible geometry, before section clipping.'];
    const point = new THREE.Vector3();
    let offset = 1;
    for (const [id, { mesh }] of meshes) {
      if (!mesh.visible) continue;
      lines.push('o ' + id.slice(1).replaceAll(/[^a-z0-9_-]/gi, '_'));
      const vertices = mesh.geometry.attributes.position;
      for (let vertex = 0; vertex < vertices.count; vertex++) {
        point.fromBufferAttribute(vertices, vertex).applyMatrix4(mesh.matrixWorld);
        lines.push('v ' + point.toArray().map(value => value.toFixed(5)).join(' '));
      }
      const indices = mesh.geometry.index.array;
      for (let face = 0; face < indices.length; face += 3) {
        lines.push('f ' + [indices[face], indices[face + 1], indices[face + 2]].map(index => index + offset).join(' '));
      }
      offset += vertices.count;
    }
    return new Blob([lines.join('\n'), '\n'], { type: 'text/plain' });
  }

  function captureJourney(cameraView, width, height, { diagram = false, subject } = {}) {
    if (!available()) throw new Error('The 3D viewport is unavailable.');
    const target = new THREE.WebGLRenderTarget(width, height, { samples: 2, colorSpace: THREE.SRGBColorSpace });
    const previousTarget = renderer.getRenderTarget();
    const background = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    const colors = new Map();
    const temporarilyHidden = [studyOutline, diagram ? people?.group : journeyObjects, fauna?.group,
      diagram ? journeyObjects?.getObjectByName('journey-playhead') : null].filter(object => object?.visible);
    try {
      for (const object of temporarilyHidden) object.visible = false;
      if (subject) scene.add(subject);
      if (diagram) {
        const paper = new THREE.Color('#ede9e3');
        scene.traverseVisible(node => {
          if (!node.isMesh || node.userData.journeyInk) return;
          for (const material of [].concat(node.material ?? [])) {
            if (!material.color || colors.has(material)) continue;
            colors.set(material, material.color.clone());
            material.color.lerp(paper, .62);
          }
        });
        renderer.setClearColor('#f3f0eb', 1);
      } else renderer.setClearColor('#e6ebed', 1);
      renderer.setRenderTarget(target);
      renderer.render(scene, cameraView);
      const pixels = new Uint8Array(width * height * 4);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      const ctx = canvas.getContext('2d');
      const bitmap = ctx.createImageData(width, height);
      const stride = width * 4;
      for (let y = 0; y < height; y++) bitmap.data.set(pixels.subarray(y * stride, (y + 1) * stride), (height - y - 1) * stride);
      ctx.putImageData(bitmap, 0, 0);
      return canvas;
    } finally {
      if (subject) scene.remove(subject);
      for (const object of temporarilyHidden) object.visible = true;
      for (const [material, color] of colors) material.color.copy(color);
      renderer.setClearColor(background, alpha);
      renderer.setRenderTarget(previousTarget);
      target.dispose();
    }
  }

  return {
    meshes, bounds, apply, select, setView, exportObj, showFauna, showPeople, setStudyPaths, cameraState, restoreCamera, available, setSolar, captureJourney,
    setStudyObjects(objects) {
      studyObjects?.removeFromParent();
      studyObjects = objects;
      objects.traverse(node => {
        if (!node.isMesh) return;
        node.receiveShadow = true;
        node.castShadow = !node.userData.glazing;
      });
      scene.add(objects);
      if (sun.castShadow) renderer.shadowMap.needsUpdate = true;
      repaint();
    },
    setStudyOutline(outline) {
      if (studyOutline) {
        studyOutline.removeFromParent();
        studyOutline.geometry.dispose();
        studyOutline.material.dispose();
      }
      studyOutline = outline;
      if (studyOutline) scene.add(studyOutline);
      repaint();
    },
    setJourneyObjects(objects) {
      if (journeyObjects) {
        journeyObjects.removeFromParent();
        journeyObjects.traverse(node => {
          if (node.userData.retainGeometry) return;
          node.geometry?.dispose();
          node.material?.map?.dispose();
          node.material?.dispose();
        });
      }
      journeyObjects = objects;
      if (objects) scene.add(objects);
      repaint();
    },
    requestRender: repaint,
    png(callback) {
      render();
      renderer.domElement.toBlob(callback);
    },
    async illustration({ useSolarLighting = false } = {}) {
      const { illustrateView } = await import('./quick-render.mjs');
      if (!available()) throw new Error('The 3D viewport is unavailable.');
      try {
        return illustrateView({ renderer, scene, camera, sun, ambient, outline: studyOutline, useSolarLighting });
      } finally {
        repaint();
      }
    },
  };
}
