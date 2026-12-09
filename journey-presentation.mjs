import * as THREE from 'three';
import { inJourneyArea, journeyPeople } from './journeys.mjs';
import { organicLoop } from './park-landscape.mjs';
import { familyJourneyScene, journeyFigure, olderJourneyScene, visitorJourneyScene } from './people.mjs';

const ns = 'http://www.w3.org/2000/svg';
const vector = ({ x, y, z }) => new THREE.Vector3(x, y, z);
const outline = points => points.map(({ x, z }) => x.toFixed(4) + ',' + z.toFixed(4)).join(' ');

function svg(tag, attributes, text) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
}

export function focusPlanBounds(ring) {
  const xs = ring.map(point => point.x), zs = ring.map(point => point.z);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2;
  const outer = Math.max(...ring.map(point => Math.hypot(point.x - x, point.z - z)));
  const radius = outer + Math.max(3, outer * .09);
  return [x - radius, z - radius, 2 * radius, 2 * radius];
}

export function areaCirculation(area, routes, selected, highlight) {
  const layer = svg('g', { 'data-layer': 'journeys', 'pointer-events': 'none' });
  if (!area) return layer;
  const shape = outline(area.ring), clip = svg('clipPath', { id: 'journey-focus-clip' });
  clip.append(svg('polygon', { points: shape, 'clip-rule': 'evenodd' }));
  const defs = svg('defs', {});
  defs.append(clip);
  const shown = svg('g', { 'clip-path': 'url(#journey-focus-clip)' });
  layer.append(defs, shown);
  layer.append(svg('polygon', { points: shape, 'stroke-width': 1.3, fill: 'none', stroke: '#9b8f9e',
    'stroke-dasharray': '3 4', 'vector-effect': 'non-scaling-stroke', 'data-journey-area': area.id }));

  const [, , w, h] = focusPlanBounds(area.ring);
  const symbolUnit = Math.max(.35, Math.min(w, h) / 75);
  const pauseLayer = svg('g', { 'data-journey-pauses': '' }), lines = svg('g', { 'data-journey-lines': '' });
  shown.append(pauseLayer, lines);
  for (const [id, route] of routes) for (const [index, pause] of route.moments.entries()) {
    if (!pause.seconds) continue;
    const active = id === selected && index === highlight;
    const { point, seconds, angle } = pause;
    const radius = symbolUnit * (2.6 + Math.sqrt(seconds) * .34);
    const blob = organicLoop(point.x, point.z, radius, 1.36, angle, .16)
      .map(([x, z]) => x.toFixed(4) + ',' + z.toFixed(4)).join(' ');
    pauseLayer.append(svg('polygon', {
      points: blob, fill: journeyPeople[id].color, 'fill-opacity': active ? .43 : .25,
      stroke: active ? journeyPeople[id].color : 'none', 'stroke-width': 1.15, 'vector-effect': 'non-scaling-stroke',
      'data-journey-stop': id, 'data-stop-index': index,
    }));
  }
  const widths = { family: 10, elder: 7, solo: 4 };
  function addLine(points, stroke, width, attributes = {}) {
    lines.append(svg('polyline', { points, fill: 'none', stroke, 'stroke-width': width,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke', ...attributes }));
  }
  for (const [id, route] of routes) addLine(outline(route.points), '#fff', (routes.length === 1 ? 6 : widths[id]) + 1.7);
  for (const [id, route] of routes) addLine(outline(route.points), journeyPeople[id].color, routes.length === 1 ? 6 : widths[id],
    { 'data-journey-focus-route': id });
  for (const [id, route] of routes) if (id === selected) {
    for (const [i, moment] of route.moments.entries()) {
      const { x, z } = moment.point;
      const size = symbolUnit * 1.55;
      if (!moment.seconds && highlight === i) shown.append(svg('circle', { cx: x, cy: z, r: size, fill: '#fff',
        stroke: journeyPeople[id].color, 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' }));
      shown.append(svg('text', { x: x - Math.sin(moment.angle) * size * 1.5, y: z + Math.cos(moment.angle) * size * 1.5,
        fill: journeyPeople[id].color, stroke: '#fff', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke',
        'paint-order': 'stroke', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-family': 'system-ui',
        'font-weight': 750, 'font-size': size, 'data-journey-moment-pin': i }, String(i + 1)));
    }
  }
  return layer;
}

const compositions = {
  stroll: { lens: 48, eye: [-2.15, 1.36, 4.85], focus: [.38, .95, .08] },
  retrieve: { lens: 47, eye: [-1.09, .49, 3.28], focus: [.62, .71, -.10] },
  playground: { lens: 50, eye: [-3.6, 1.43, 5.4], focus: [.46, 1.08, -.80], footprint: [-3.5, 3.7, -3, 2.3] },
  newspaper: { lens: 42, eye: [2.58, 1.32, 2.95], focus: [-.55, .76, 0], footprint: [-1.7, 1.05, -.95, .95] },
  'duck-pond': { lens: 47, eye: [2.33, 1.22, 4.06], focus: [1.14, .49, -.48], footprint: [-1.54, 4.85, -2.2, 1.48] },
  'garden-walk': { lens: 57, eye: [-4.92, 1.52, -1.26], focus: [2.28, 1.20, .09], footprint: [-5.4, 5.4, -3.12, 3.12] },
  directions: { lens: 49, eye: [-.12, 1.40, 3.90], focus: [.08, 1.08, -.40], footprint: [-3.2, 3.25, -3.9, 4.1] },
  'podium-shops': { lens: 61, eye: [-4.45, 1.67, 3.60], focus: [.18, 2.03, -.96], footprint: [-5.45, 5.45, -4.2, 3.7] },
  'river-selfie': { lens: 44, eye: [2.50, 2.04, 1.20], focus: [-.25, 1.44, -.68] },
};

export function riverViewpoint(point, ring, triangles, water, ground) {
  let best, bestCost = Infinity;
  for (const { p } of triangles) for (let i = 0; i < 9; i += 3) {
    const j = (i + 3) % 9, dx = p[j] - p[i], dz = p[j + 2] - p[i + 2];
    const length = Math.hypot(dx, dz);
    if (length < .25) continue;
    const fraction = Math.max(.025, Math.min(.975, ((point.x - p[i]) * dx + (point.z - p[i + 2]) * dz) / length ** 2));
    const x = p[i] + fraction * dx, z = p[i + 2] + fraction * dz;
    for (const side of [-1, 1]) {
      const nx = -side * dz / length, nz = side * dx / length;
      if (![4, 13, 25].every(step => Number.isFinite(water(x - nx * step, z - nz * step)))) continue;
      for (const offset of [2.8, 3.4, 5.2, 7.6]) {
        const stand = { x: x + nx * offset, z: z + nz * offset };
        if (Number.isFinite(water(stand.x, stand.z))) continue;
        const y = ground(stand.x, stand.z);
        const [eyeX, , eyeZ] = compositions['river-selfie'].eye;
        const cameraGround = ground(stand.x + nx * eyeX - nz * eyeZ, stand.z + nz * eyeX + nx * eyeZ);
        const foreground = ground(x + nx * 1.4, z + nz * 1.4);
        if (!Number.isFinite(y) || !Number.isFinite(cameraGround) || Math.abs(cameraGround - y) > 2 || foreground > y + .5) continue;
        const cost = Math.hypot(point.x - stand.x, point.z - stand.z) + (inJourneyArea(stand, ring) ? 0 : 48)
          + offset * .8 + Math.abs(cameraGround - y) * 6;
        if (cost < bestCost) {
          best = { point: { ...stand, y }, angle: Math.atan2(nz, nx) };
          bestCost = cost;
        }
      }
    }
  }
  return best;
}

function stagedPerspective(moment, person, environment, width, height) {
  const { staging } = moment;
  const { point, angle } = (staging === 'river-selfie' && environment?.riverView?.(moment.point)) || moment;
  const composition = compositions[staging];
  const ground = environment?.ground ?? (() => undefined);
  const anchor = vector(point), heading = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
  const side = new THREE.Vector3(-heading.z, 0, heading.x);
  const onStage = (x, z) => anchor.clone().addScaledVector(heading, x).addScaledVector(side, z);
  let fieldScale = 1;
  if (composition.footprint && environment) {
    // Keep the camera and temporary cast clear of buildings and overhead paths.
    let choice;
    const offsets = [0, 4, -4, 8, -8, 12, -12, 17, -17, 22, -22, 28, -28];
    const [minX, maxX, minZ, maxZ] = composition.footprint;
    const corners = [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]];
    const samples = [[0, 0], ...corners];
    if (staging === 'garden-walk' || person === 'solo') samples.push([minX, 0], [maxX, 0], [0, minZ], [0, maxZ]);
    if (staging === 'garden-walk') samples.push([minX / 2, 0], [maxX / 2, 0]);
    const compact = staging === 'garden-walk' || staging === 'directions';
    for (const scale of compact ? [1, .80, .65] : [1]) {
      let best = Infinity;
      for (const forward of offsets) for (const across of offsets) {
        const probes = samples.map(([x, z]) => onStage(forward + x * scale, across + z * scale));
        if (!probes.every(probe => inJourneyArea(probe, environment.ring))) continue;
        const open = probes.map(({ x, z }) => environment.openGround(x, z, staging));
        if (!open.every(Boolean)) continue;
        const heights = open.map(item => item.y);
        const relief = Math.max(...heights) - Math.min(...heights);
        if (relief > .85) continue;
        const cost = Math.hypot(forward, across) + relief * 5 + Math.abs(heights[0] - point.y) * 2 - (open[0].green ? 12 : 0);
        if (cost < best) {
          choice = onStage(forward, across).setY(Math.max(...heights));
          fieldScale = scale;
          best = cost;
        }
      }
      if (choice) break;
    }
    if (choice) anchor.copy(choice);
  }
  const world = ([x, y, z]) => onStage(x * fieldScale, z * fieldScale).add(new THREE.Vector3(0, y, 0));
  const camera = new THREE.PerspectiveCamera(composition.lens, width / height, .10, 4600);
  camera.position.copy(world(composition.eye));
  const cameraGrade = ground(camera.position.x, camera.position.z, anchor.y);
  if (Number.isFinite(cameraGrade) && cameraGrade < anchor.y + 1.9) camera.position.y = Math.max(camera.position.y, cameraGrade + .42);
  const target = world(composition.focus);
  camera.lookAt(target);
  const level = (x, z) => {
    const at = onStage(x, z), height = ground(at.x, at.z, anchor.y);
    return Number.isFinite(height) && Math.abs(height - anchor.y) < .9 ? height - anchor.y : 0;
  };
  const subject = person === 'elder' ? olderJourneyScene(staging, fieldScale)
    : person === 'family' ? familyJourneyScene(staging, staging === 'playground' ? () => 0 : level)
      : visitorJourneyScene(staging, staging === 'podium-shops' ? () => .06 : level, fieldScale);
  subject.position.copy(anchor);
  subject.rotation.y = -angle;
  return { camera, subject, architecture: { staging, target } };
}

const olderResidentArtwork = {
  newspaper: 'journey-elder-newspaper.webp',
  'duck-pond': 'journey-elder-pond.webp',
  'garden-walk': 'journey-elder-garden.webp',
};

export async function perspectiveMoment(prepareViewport, moment, person, environment, width = 1280, height = 720) {
  const artwork = person === 'elder' && olderResidentArtwork[moment.staging];
  if (artwork) {
    const image = new Image();
    image.alt = moment.activity;
    image.src = new URL('./data/' + artwork, import.meta.url).href;
    const ready = await image.decode().then(() => true, () => false);
    if (ready) return image;
  }
  const viewport = await prepareViewport();
  if (!viewport) throw new Error('The 3D viewport is unavailable.');
  if (Object.hasOwn(compositions, moment.staging)) {
    const { camera, subject, architecture } = stagedPerspective(moment, person, environment, width, height);
    return viewport.illustration({ cameraView: camera, width, height, subject, architecture, isolateCast: true, showRiver: moment.staging === 'river-selfie' });
  }
  const camera = new THREE.PerspectiveCamera(58, width / height, .24, 4600);
  const { point, angle } = moment;
  const direction = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
  const side = new THREE.Vector3(-direction.z, 0, direction.x);
  const target = vector(point);
  camera.position.copy(target).addScaledVector(direction, -5.1).addScaledVector(side, -1.15).y += 1.62;
  camera.lookAt(target.clone().addScaledVector(direction, 8).addScaledVector(side, .9).add(new THREE.Vector3(0, .18, 0)));
  const figure = journeyFigure(person);
  figure.position.copy(target);
  figure.rotation.y = -angle;
  return viewport.illustration({ cameraView: camera, width, height, subject: figure, architecture: { target } });
}

function fitText(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  while (text.length > 1 && ctx.measureText(text + '…').width > width) text = text.slice(0, -1);
  return text + '…';
}

async function planImage(plan, area, width, height) {
  const copy = svg('svg', { width, height, viewBox: focusPlanBounds(area.ring).join(' '), 'font-family': 'system-ui' });
  copy.append(...[...plan.children].filter(node => !node.hasAttribute('data-journey-area-draft')).map(node => node.cloneNode(true)));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally { URL.revokeObjectURL(url); }
}

function wrappedText(ctx, text, width, x, y, leading) {
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > width) {
      ctx.fillText(line, x, y);
      line = word;
      y += leading;
    } else line = next;
  }
  if (line) ctx.fillText(line, x, y);
  return y;
}

export async function journeyBoard(plan, area, person, routes, frames) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1920, height: 1080 });
  const ctx = canvas.getContext('2d'), profile = journeyPeople[person];
  const left = 78, right = 1030, mapSize = 705, mapX = 146, mapY = 289;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#705873'; ctx.font = '700 22px system-ui'; ctx.fillText('JOURNEYS', left, 74);
  ctx.font = '600 75px Georgia'; ctx.fillStyle = '#2e2530'; ctx.fillText(profile.label, left, 153);
  ctx.font = '600 26px system-ui'; ctx.fillStyle = '#624d66';
  const subtitle = [profile.convergence, area.name].filter(Boolean).join(' · ');
  ctx.fillText(fitText(ctx, subtitle, 860), left, 196);
  ctx.font = '22px system-ui'; ctx.fillStyle = '#2e2530';
  wrappedText(ctx, profile.description, 825, left, 231, 29);

  const local = await planImage(plan, area, mapSize, mapSize);
  ctx.save();
  ctx.beginPath(); ctx.arc(mapX + mapSize / 2, mapY + mapSize / 2, mapSize / 2, 0, 2 * Math.PI); ctx.clip();
  ctx.drawImage(local, mapX, mapY);
  ctx.restore();
  ctx.beginPath(); ctx.arc(mapX + mapSize / 2, mapY + mapSize / 2, mapSize / 2, 0, 2 * Math.PI);
  ctx.strokeStyle = '#bbb1c0'; ctx.lineWidth = 1.7; ctx.stroke();

  ctx.font = '600 19px system-ui';
  let x = left;
  for (const [id] of routes) {
    const { color, label } = journeyPeople[id];
    ctx.fillStyle = color; ctx.fillRect(x, 1026, 29, 5);
    ctx.fillStyle = '#30252c'; ctx.fillText(label, x + 38, 1036);
    x += ctx.measureText(label).width + 73;
  }
  ctx.globalAlpha = .25; ctx.fillStyle = profile.color;
  ctx.beginPath(); ctx.ellipse(x + 14, 1029, 14, 8, 0, 0, 2 * Math.PI); ctx.fill();
  ctx.globalAlpha = 1; ctx.fillStyle = '#30252c'; ctx.fillText('Pause area', x + 36, 1036);
  if (!frames.length) return canvas;

  ctx.strokeStyle = '#e5dfe5'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(987, 56); ctx.lineTo(987, 1025); ctx.stroke();
  ctx.fillStyle = '#624d66'; ctx.font = '600 29px system-ui';
  ctx.fillText('Perspective moments', right, 78);
  const imageX = 1303, imageW = 554, imageH = 271;
  for (const [i, { image, moment }] of frames.entries()) {
    const y = 111 + 306 * i;
    if (image instanceof HTMLImageElement) {
      const scale = Math.min(imageW / image.naturalWidth, imageH / image.naturalHeight);
      const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
      ctx.drawImage(image, imageX + (imageW - width) / 2, y + (imageH - height) / 2, width, height);
    } else {
      const crop = Math.min(image.height, image.width / imageW * imageH), cropWidth = crop / imageH * imageW;
      ctx.drawImage(image, (image.width - cropWidth) / 2, (image.height - crop) / 2, cropWidth, crop, imageX, y, imageW, imageH);
    }
    ctx.fillStyle = profile.color;
    ctx.beginPath(); ctx.arc(right + 16, y + 89, 16, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '600 19px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), right + 16, y + 96); ctx.textAlign = 'left';
    ctx.fillStyle = '#30252c'; ctx.font = '600 28px system-ui';
    const after = wrappedText(ctx, moment.activity, 235, right, y + 136, 32);
    ctx.font = '20px system-ui'; ctx.fillStyle = '#645565';
    wrappedText(ctx, moment.description ?? (moment.seconds ? moment.seconds + ' s pause' : 'Walking moment'), 235, right, after + 34, 24);
  }
  return canvas;
}
