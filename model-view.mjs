import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { createFauna } from './fauna.mjs';
import { communityEntrance, createPeople, journeyEventFigure, walkingJourneyFigure } from './people.mjs';
import { createIllustrationPass, illustrateView, illustrationBackground, illustrationDaylight } from './quick-render.mjs';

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
export const focalLengthRange = [12, 200];
export function cameraFocalLength(value) {
  return Number.isFinite(value) ? THREE.MathUtils.clamp(value, ...focalLengthRange) : 35;
}

const fixedColors = {
  terrain: terrainColor,
  river: '#8cadb8',
  context: '#bdb7b5',
};
const editableGroups = ['parcels', 'network'];

export function meshLabel(path) {
  return path.split('|').at(-2).replaceAll('_', ' ');
}

function fitOrthographic(camera, box, direction, aspect) {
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
  // Perspective views need to resolve thin slabs even when the camera frames the entire site.
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatioLimit));
  renderer.localClippingEnabled = true;
  renderer.setClearColor(illustrationBackground);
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
  const orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 12000);
  const perspective = new THREE.PerspectiveCamera(45, 1, orthographic.near, orthographic.far);
  let camera = orthographic;
  let focalLength = cameraFocalLength();
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.zoomToCursor = true;
  controls.minZoom = 0.07;
  controls.maxZoom = 1000;
  controls.minDistance = .01;
  controls.maxDistance = orthographic.far * .9;

  const sun = new THREE.DirectionalLight(illustrationDaylight.sun, illustrationDaylight.sunIntensity);
  sun.position.set(-420, 700, 450);
  const ambient = new THREE.HemisphereLight(illustrationDaylight.sky, illustrationDaylight.ground, illustrationDaylight.ambientIntensity);
  scene.add(sun, sun.target, ambient);
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  sun.castShadow = renderer.shadowMap.enabled = renderer.shadowMap.needsUpdate = true;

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
  const illustration = createIllustrationPass(renderer, scene);
  illustration.refreshMaterials();

  let studyObjects, studyOutline, splashActivities = [];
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
  let journey;
  const journeyCamera = new THREE.PerspectiveCamera(56, 1, .06, 1700);
  const cameraRay = new THREE.Raycaster(), cameraDirection = new THREE.Vector3(), cameraSubject = new THREE.Vector3();
  const followEye = new THREE.Vector3(), desiredAim = new THREE.Vector3();
  const cameraObstacles = new Set(['context', 'residential', 'commercial', 'amenities', 'unassigned']);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const available = () => !renderer.getContext().isContextLost();
  const renderHost = () => journey?.host ?? stage;
  const visible = () => !renderHost().hidden && renderHost().clientWidth > 0 && !document.hidden && available();
  function render() {
    const start = performance.now();
    if (journey) illustration.render(journeyCamera, false);
    else illustration.render(camera);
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
      sun.color.set(illustrationDaylight.sun);
      sun.intensity = illustrationDaylight.sunIntensity;
      ambient.color.set(illustrationDaylight.sky);
      ambient.groundColor.set(illustrationDaylight.ground);
      ambient.intensity = illustrationDaylight.ambientIntensity;
      delete renderer.domElement.dataset.sunAltitude;
      delete renderer.domElement.dataset.sunAzimuth;
    }
    sun.castShadow = renderer.shadowMap.enabled = !solar || Boolean(shadows && solar.beam > .001);
    renderer.shadowMap.needsUpdate = sun.castShadow;
    renderer.domElement.dataset.sunShadows = String(sun.castShadow);
    repaint();
  }
  function updateSplash(time, animate) {
    if (!splashActivities.length) return;
    const active = splashActivities.reduce((sum, effect) => sum + effect.step(time, animate), 0);
    renderer.domElement.dataset.activeSplashJets = active;
  }
  const hasActivity = () => fauna?.group.visible || people?.group.visible || splashActivities.length;
  function moveFauna(time) {
    animalFrame = 0;
    if (journey || !hasActivity() || !visible() || reducedMotion.matches) {
      lastAnimalFrame = 0;
      return;
    }
    if (!lastAnimalFrame || time - lastAnimalFrame >= Math.max(65, drawCost * 3)) {
      wildlifeTime += lastAnimalFrame ? Math.min(.12, (time - lastAnimalFrame) / 1000) : 0;
      lastAnimalFrame = time;
      if (fauna?.group.visible) fauna.step(wildlifeTime, true);
      if (people?.group.visible) people.step(wildlifeTime, true);
      updateSplash(time / 1000, true);
      repaint();
    }
    animalFrame = requestAnimationFrame(moveFauna);
  }
  function wakeFauna() {
    if (hasActivity() && !animalFrame) animalFrame = requestAnimationFrame(moveFauna);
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
  function setStudyPaths(paths, lanes, destinations, siteRoutes) {
    if (!people) return;
    people.setStudyPaths(paths, lanes, destinations, siteRoutes);
    renderer.domElement.dataset.mobility = people.group.userData.mobility.join(', ');
    renderer.domElement.dataset.roamingRoutes = people.group.userData.roamingRoutes;
    renderer.domElement.dataset.roamingVisits = people.group.userData.roamingVisits;
    people.step(wildlifeTime, false);
    repaint();
  }
  document.addEventListener('visibilitychange', wakeFauna);
  document.addEventListener('visibilitychange', repaint);
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) { updateSplash(.65, false); repaint(); }
    else wakeFauna();
  });
  function cameraState() {
    return { view, frame, size, zoom: camera.zoom, position: camera.position.toArray(), target: controls.target.toArray(),
      projection: camera.isPerspectiveCamera ? 'perspective' : 'orthographic', focalLength,
      aspect: camera.isPerspectiveCamera ? camera.aspect : (camera.right - camera.left) / (camera.top - camera.bottom) };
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
    if (distance < controls.minDistance - 1e-8 || distance > controls.maxDistance + 1e-8 || saved.size > span * 20
      || !bounds.clone().expandByScalar(span * .25).containsPoint(target)) return false;
    if (['axo', 'plan', 'elevation'].includes(saved.view)) view = saved.view;
    if (['project', 'site'].includes(saved.frame)) frame = saved.frame;
    camera = controls.object = saved.projection === 'perspective' ? perspective : orthographic;
    focalLength = cameraFocalLength(saved.focalLength);
    size = saved.size;
    camera.zoom = saved.zoom;
    camera.position.copy(position);
    controls.target.copy(target);
    commitCamera();
    return true;
  }

  const viewportAspect = () => Math.max(stage.clientWidth, 1) / Math.max(stage.clientHeight, 1);
  const filmHeight = () => perspective.filmGauge / Math.max(1, viewportAspect());
  const cameraDistance = height => THREE.MathUtils.clamp(height * focalLength / filmHeight(), controls.minDistance, controls.maxDistance);
  const drawSize = new THREE.Vector2();

  function setCameraLens(projection, length) {
    const next = projection === 'perspective' ? perspective : orthographic;
    const nextLength = cameraFocalLength(length);
    if (next !== camera) {
      const offset = camera.position.clone().sub(controls.target);
      // Match the size of objects at the aim point when changing projection.
      const height = camera.isPerspectiveCamera
        ? offset.length() * filmHeight() / (focalLength * camera.zoom) : size / camera.zoom;
      focalLength = nextLength;
      next.zoom = 1;
      if (next === perspective) {
        next.position.copy(controls.target).addScaledVector(offset.normalize(), cameraDistance(height));
      } else {
        next.position.copy(camera.position);
        size = height;
      }
      camera = controls.object = next;
    }
    focalLength = nextLength;
    commitCamera();
  }

  function commitCamera() {
    resize();
    if (!controls.update()) onCameraChange?.(cameraState());
  }

  function resize() {
    const host = renderHost();
    const width = Math.max(host.clientWidth, 1);
    const height = Math.max(host.clientHeight, 1);
    const aspect = width / height;
    if (journey) {
      journeyCamera.aspect = aspect;
      journeyCamera.updateProjectionMatrix();
    } else if (camera.isPerspectiveCamera) {
      camera.aspect = aspect;
      camera.setFocalLength(focalLength);
    } else {
      const radius = size / 2;
      Object.assign(camera, { left: -radius * aspect, right: radius * aspect, top: radius, bottom: -radius });
      camera.updateProjectionMatrix();
    }
    // Lens and position edits usually leave the drawing buffer dimensions unchanged.
    renderer.getSize(drawSize);
    if (drawSize.x !== width || drawSize.y !== height) renderer.setSize(width, height, false);
    repaint();
    wakeFauna();
  }
  const viewSize = new ResizeObserver(resize);
  viewSize.observe(stage);

  function followJourney(host, person, moments) {
    const actor = walkingJourneyFigure(person);
    if (journey) {
      journey.actor.group.removeFromParent();
      journey.event?.group.removeFromParent();
      journey.setting.removeFromParent();
    }
    else {
      host.append(renderer.domElement);
      viewSize.observe(host);
      controls.enabled = false;
      renderer.domElement.setAttribute('aria-label', '3D journey through West Village');
    }
    const obstacles = [];
    scene.updateMatrixWorld(true);
    scene.traverseVisible(mesh => {
      if (!mesh.isMesh || mesh.isInstancedMesh || !cameraObstacles.has(mesh.userData.renderRole)) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      obstacles.push({ mesh, bounds: mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld) });
    });
    const setting = new THREE.Group();
    for (const { point } of moments) if (point.door) setting.add(communityEntrance(point.door));
    journey = { host, person, actor, setting, obstacles, events: new Map() };
    scene.add(actor.group, setting);
    resize();
  }

  function moveJourney(pose, anchor, bearing, ceiling, { delta, ahead, snapCamera }) {
    if (!journey) return;
    const { actor } = journey;
    const { x, y, z, angle, distance, walking } = pose;
    const blend = delta ? 1 - Math.exp(-10 * delta) : 1;
    const turn = (from, to) => from + blend * Math.atan2(Math.sin(to - from), Math.cos(to - from));
    actor.group.rotation.y = turn(actor.group.rotation.y, -angle);
    actor.group.position.set(x, y + .035, z);
    actor.step(distance, walking);
    const eventKey = pose.staging;
    if (journey.eventKey !== eventKey) {
      journey.event?.group.removeFromParent();
      journey.eventKey = eventKey;
      if (eventKey && !journey.events.has(eventKey)) {
        journey.events.set(eventKey, journeyEventFigure(journey.person, eventKey, pose));
      }
      journey.event = journey.events.get(eventKey);
      if (journey.event) scene.add(journey.event.group);
    }
    const event = journey.event;
    actor.group.visible = !event;
    if (event) {
      event.group.position.copy(actor.group.position);
      event.group.rotation.y = -angle;
      event.step?.(pose.eventTime);
    }
    const snap = snapCamera || journey.bearing === undefined;
    if (!snap && !delta) { repaint(); return; }
    const damp = seconds => snap ? 1 : -Math.expm1(-delta / seconds);
    const headingChange = bearing - (journey.bearing ?? bearing);
    journey.bearing = snap ? bearing
      : journey.bearing + Math.atan2(Math.sin(headingChange), Math.cos(headingChange)) * damp(.5);
    const dx = Math.cos(journey.bearing), dz = Math.sin(journey.bearing);
    const roof = ceiling(x, y, z);
    const side = roof < y + 3 ? (event ? 1 : .2) : (event ? 3.6 : .52);
    let eyeX = anchor.x + dz * side, eyeZ = anchor.z - dx * side;
    if (pose.setting === 'reading-bench' || pose.setting === 'park-pond') {
      const cx = Math.cos(angle), cz = Math.sin(angle);
      const front = pose.setting === 'reading-bench' ? 2 : -2.35;
      eyeX = x + cx * front - cz * 2.35;
      eyeZ = z + cz * front + cx * 2.35;
    }
    // Lower the camera on approach to a deck, before its edge can force a sudden drop.
    const aheadRoof = ceiling(ahead.x, ahead.y, ahead.z);
    const focusReach = pose.water ? Math.min(.8, pose.water.reach * .22) : .2;
    const focusX = pose.water ? Math.cos(angle) : dx, focusZ = pose.water ? Math.sin(angle) : dz;
    desiredAim.set(x + focusX * focusReach, Math.max(y + .60, Math.min(y + .91, roof - .24)), z + focusZ * focusReach);
    cameraSubject.lerp(desiredAim, damp(.13));
    // Orbit the subject through reversals. Blending eye positions directly can swing through the character.
    const wantedYaw = Math.atan2(eyeZ - z, eyeX - x);
    const yawChange = wantedYaw - (journey.yaw ?? wantedYaw);
    const yawLimit = delta * 1.15;
    journey.yaw = snap ? wantedYaw : journey.yaw + THREE.MathUtils.clamp(
      Math.atan2(Math.sin(yawChange), Math.cos(yawChange)) * damp(.5), -yawLimit, yawLimit);
    const wantedRadius = Math.max(3.2, Math.hypot(eyeX - x, eyeZ - z));
    journey.radius = snap ? wantedRadius : THREE.MathUtils.lerp(journey.radius, wantedRadius, damp(.38));
    followEye.x = cameraSubject.x + Math.cos(journey.yaw) * journey.radius;
    followEye.z = cameraSubject.z + Math.sin(journey.yaw) * journey.radius;
    const height = Math.min(anchor.y + (event ? 2.7 : 2.23), roof - .23, aheadRoof - .23,
      ceiling(followEye.x, anchor.y, followEye.z) - .23);
    followEye.y = THREE.MathUtils.lerp(followEye.y, Math.max(anchor.y + .44, height), damp(.32));
    followEye.y = Math.min(followEye.y, ceiling(followEye.x, anchor.y, followEye.z) - .17);
    cameraDirection.subVectors(followEye, cameraSubject);
    const range = cameraDirection.length();
    cameraRay.set(cameraSubject, cameraDirection.multiplyScalar(1 / Math.max(.001, range)));
    cameraRay.near = .24;
    cameraRay.far = range;
    const candidates = journey.obstacles.filter(({ bounds }) => bounds.distanceToPoint(cameraSubject) < range && cameraRay.ray.intersectsBox(bounds));
    const wall = cameraRay.intersectObjects(candidates.map(({ mesh }) => mesh), false)[0];
    const clear = wall && wall.distance > .65 ? (wall.distance - .19) / range : 1;
    // Recover gradually once the obstruction clears so short openings do not pop the camera out.
    journey.clearance = snap ? clear : Math.min(clear, THREE.MathUtils.lerp(journey.clearance, 1, damp(.65)));
    journeyCamera.position.lerpVectors(cameraSubject, followEye, journey.clearance);
    journeyCamera.lookAt(cameraSubject);
    repaint();
  }

  function endJourney() {
    if (!journey) return;
    viewSize.unobserve(journey.host);
    journey.actor.group.removeFromParent();
    journey.event?.group.removeFromParent();
    journey.setting.removeFromParent();
    journey = null;
    stage.append(renderer.domElement);
    renderer.domElement.setAttribute('aria-label', 'West Village model');
    controls.enabled = true;
    resize();
  }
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
    if (view !== 'axo') camera = controls.object = orthographic;
    size = fitOrthographic(orthographic, box, direction, viewportAspect());
    if (camera.isPerspectiveCamera) {
      const depth = box.getSize(new THREE.Vector3()).length() / 2;
      const distance = Math.min(controls.maxDistance, cameraDistance(size) + depth);
      camera.zoom = 1;
      camera.position.copy(controls.target).addScaledVector(direction.clone().normalize(), distance);
    }
    commitCamera();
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
        material.userData.keepStudyColor = Boolean(assigned || configured?.keepStudyColor);
        if (id === selected) material.color.lerp(selectColor, 0.42);
        material.clippingPlanes = clip;
      }
    }
    if (outline) outline.material.clippingPlanes = clip;
    illustration.refreshMaterials();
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
    if (!journey && event.button === 0 && event.isPrimary) pointerStart = [event.clientX, event.clientY];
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


  return {
    meshes, bounds, apply, select, setView, exportObj, showFauna, showPeople, setStudyPaths, cameraState, restoreCamera, setCameraLens, available, setSolar,
    followJourney, moveJourney, endJourney,
    setStudyObjects(objects) {
      studyObjects?.removeFromParent();
      studyObjects = objects;
      splashActivities = objects.userData.splashActivities ?? [];
      const counts = renderer.domElement.dataset;
      if (splashActivities.length) {
        counts.splashJets = splashActivities.reduce((sum, effect) => sum + effect.jets, 0);
        counts.splashChildren = splashActivities.reduce((sum, effect) => sum + (effect.visitors.visible ? effect.children : 0), 0);
        updateSplash(.65, false);
      } else {
        delete counts.splashJets;
        delete counts.splashChildren;
        delete counts.activeSplashJets;
      }
      objects.traverse(node => {
        if (!node.isMesh) return;
        node.receiveShadow = !node.userData.noShadow;
        node.castShadow = !node.userData.glazing && !node.userData.noShadow;
      });
      scene.add(objects);
      illustration.refreshMaterials();
      if (sun.castShadow) renderer.shadowMap.needsUpdate = true;
      repaint();
      wakeFauna();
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
    requestRender: repaint,
    png(callback) {
      render();
      renderer.domElement.toBlob(callback);
    },
    async illustration({ cameraView = camera, width, height, subject, isolateCast = false, showRiver = false, architecture } = {}) {
      const journey = architecture ? await import('./journey-render.mjs') : null;
      const renderImage = journey?.architecturalJourney ?? illustrateView;
      if (!available()) throw new Error('The 3D viewport is unavailable.');
      const hiddenActors = [
        (subject || isolateCast) && fauna?.group,
        isolateCast && people?.group,
        ...(architecture?.presentation ? splashActivities.map(effect => effect.visitors) : []),
      ].filter(actor => actor?.visible);
      if (isolateCast) scene.traverse(actor => {
        if (actor.userData.terraceVisitors && actor.visible) hiddenActors.push(actor);
      });
      const hiddenRiver = showRiver ? [...meshes.values()].filter(({ group, mesh }) => group === 'river' && !mesh.visible) : [];
      try {
        if (subject) scene.add(subject);
        for (const actor of hiddenActors) actor.visible = false;
        for (const { mesh } of hiddenRiver) mesh.visible = true;
        return renderImage({ renderer, scene, render: illustration.render, camera: cameraView, sun, ambient, outline: studyOutline,
          width, height, architecture });
      } finally {
        if (subject) {
          scene.remove(subject);
          if (architecture) subject.traverse(node => { if (node.isInstancedMesh) node.dispose(); });
        }
        for (const actor of hiddenActors) actor.visible = true;
        for (const { mesh } of hiddenRiver) mesh.visible = false;
        repaint();
      }
    },
  };
}
