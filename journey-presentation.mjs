import * as THREE from 'three';
import { inJourneyArea, journeyPathLabels, journeyPeople } from './journeys.mjs';
import { organicLoop } from './park-landscape.mjs';
import { communityEntrance, familyJourneyScene, journeyEventFigure, journeyFigure, olderJourneyScene, visitorJourneyScene } from './people.mjs';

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

export const routeColors = { high: '#303c9c', moderate: '#596ee0', low: '#359bd8', access: '#82617c' };
const mappedRoutes = new WeakMap();

export function journeyLegend(routes, selected) {
  return [
    ...Object.entries(journeyPathLabels).filter(([tier]) => tier !== 'access' || routes.some(([, route]) => route.moments.some(moment => moment.parcel)))
      .map(([tier, label]) => ({ label, color: routeColors[tier], type: 'tier' })),
    { label: 'Under another network', color: '#303c9c', type: 'under' },
    ...routes.filter(([id]) => id !== selected).map(([id]) => ({ ...journeyPeople[id], type: 'comparison' })),
    ...(routes.length ? [{ label: 'Pause area', color: journeyPeople[selected].color, type: 'pause' }] : []),
  ];
}

function routeArtwork(route, trace) {
  const cached = mappedRoutes.get(route);
  if (cached && cached.trace === trace) return cached.paths;
  const paths = new Map();
  let tier, line;
  const project = ({ x, y, z }) => [x, y, z];
  function append(kind, a, b) {
    if (kind !== tier) {
      finish();
      tier = kind;
      line = [a];
    }
    line.push(b);
  }
  function finish() {
    if (!line) return;
    if (!paths.has(tier)) paths.set(tier, { visible: '', hidden: '' });
    const part = paths.get(tier), segment = trace(line);
    part.visible += segment.visible;
    part.hidden += segment.hidden;
  }
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1], b = route.points[i];
    const from = project(a), to = project(b);
    if (a.tier === b.tier) append(a.tier, from, to);
    else {
      const transition = from.map((value, axis) => (value + to[axis]) / 2);
      append(a.tier, from, transition);
      append(b.tier, transition, to);
    }
  }
  finish();
  mappedRoutes.set(route, { trace, paths });
  return paths;
}

export function areaCirculation(area, routes, selected, highlight, trace, parcelLabel = () => '') {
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
  function addLine(d, stroke, width, attributes = {}) {
    lines.append(svg('path', { d, fill: 'none', stroke, 'stroke-width': width,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke', ...attributes }));
  }
  const activeLast = routes.toSorted(([a], [b]) => Number(a === selected) - Number(b === selected));
  for (const [id, route] of activeLast) {
    const active = id === selected, paths = routeArtwork(route, trace);
    for (const [kind, { hidden }] of paths) {
      if (!hidden) continue;
      const color = active ? routeColors[kind] : journeyPeople[id].color;
      const width = active ? 4 : 2.1;
      const dash = { 'stroke-dasharray': '6 4', 'stroke-linecap': 'butt' };
      addLine(hidden, '#fff', width + 1.6, dash);
      addLine(hidden, color, width, { ...dash, 'data-journey-focus-route': id, 'data-journey-tier': kind, 'data-journey-underpass': '' });
    }
    for (const { visible } of paths.values()) if (visible) addLine(visible, '#fff', active ? 8 : 4.1);
    for (const [kind, { visible }] of paths) {
      if (!visible) continue;
      addLine(visible, active ? routeColors[kind] : journeyPeople[id].color, active ? 6 : 2.6,
        { 'data-journey-focus-route': id, 'data-journey-tier': kind });
    }
  }
  for (const [id, route] of routes) if (id === selected) {
    for (const [i, moment] of route.moments.entries()) {
      const { x, z } = moment.point;
      const size = symbolUnit * 1.55;
      if (!moment.seconds && highlight === i) shown.append(svg('circle', { cx: x, cy: z, r: size, fill: '#fff',
        stroke: journeyPeople[id].color, 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' }));
      const pin = svg('g', { 'data-journey-moment-pin': i, 'data-event': moment.staging,
        ...(moment.parcel && { 'data-parcel': moment.parcel }) });
      const label = parcelLabel(moment.parcel);
      pin.append(svg('title', {}, [moment.activity, label].filter(Boolean).join(' · ')),
        svg('circle', { cx: x, cy: z, r: size * .72, fill: '#fff', stroke: journeyPeople[id].color,
          'stroke-width': 1.4, 'vector-effect': 'non-scaling-stroke' }),
        svg('text', { x, y: z, fill: journeyPeople[id].color, 'text-anchor': 'middle', 'dominant-baseline': 'central',
          'font-family': 'system-ui', 'font-weight': 750, 'font-size': size }, String(moment.order ?? i + 1)));
      shown.append(pin);
    }
  }
  return layer;
}

const compositions = {
  stroll: { lens: 46, eye: [-4.75, 2.05, 6.20], focus: [2.05, 1.03, -.52] },
  retrieve: { lens: 52, eye: [-.42, .45, 2.58], focus: [.52, .63, -.28] },
  playground: { lens: 46, eye: [.51, 1.05, 2.40], focus: [1.25, .78, -.40], footprint: [-3.5, 3.7, -3, 2.7] },
  newspaper: { lens: 42, eye: [2.58, 1.32, 2.95], focus: [-.55, .76, 0], footprint: [-1.7, 1.05, -.95, .95] },
  'duck-pond': { lens: 47, eye: [2.33, 1.22, 4.06], focus: [1.14, .49, -.48], footprint: [-1.54, 4.85, -2.2, 1.48] },
  'garden-walk': { lens: 57, eye: [-4.92, 1.52, -1.26], focus: [2.28, 1.20, .09], footprint: [-5.4, 5.4, -3.12, 3.12] },
  directions: { lens: 40, eye: [-.10, 1.61, 2.04], focus: [.17, 1.35, -.07], footprint: [-3.2, 3.25, -3.9, 2.30] },
  'podium-shops': { lens: 47, eye: [-.86, 1.60, 4.42], focus: [.22, 1.51, -.79], footprint: [-5.45, 5.45, -4.2, 4.5] },
  'river-selfie': { lens: 39, eye: [2.15, 1.70, -.56], focus: [-.43, 1.35, -.12] },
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
  const { point, angle } = (!moment.parcel && staging === 'river-selfie' && environment?.riverView?.(moment.point)) || moment;
  const composition = compositions[staging];
  const ground = environment?.ground ?? (() => undefined);
  const anchor = vector(point), heading = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
  const side = new THREE.Vector3(-heading.z, 0, heading.x);
  const onStage = (x, z) => anchor.clone().addScaledVector(heading, x).addScaledVector(side, z);
  let fieldScale = 1;
  if (!moment.parcel && composition.footprint && environment) {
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
  const stagedEvent = moment.parcel && journeyEventFigure(person, staging, { ...point, parcel: moment.parcel });
  stagedEvent?.step?.(point.water ? 3.1 : 1.8);
  const subject = stagedEvent?.group ?? (moment.parcel ? journeyFigure(person) : person === 'elder' ? olderJourneyScene(staging, fieldScale)
    : person === 'family' ? familyJourneyScene(staging, staging === 'playground' ? () => 0 : level)
      : visitorJourneyScene(staging, staging === 'podium-shops' ? () => .06 : level, fieldScale));
  subject.position.copy(anchor);
  subject.rotation.y = -angle;
  return { camera, subject, architecture: { staging, target, storyboard: person !== 'elder' } };
}

export async function perspectiveMoment(prepareViewport, moment, person, environment, width = 1280, height = 720) {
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
  const subject = new THREE.Group();
  subject.add(figure);
  if (point.door) subject.add(communityEntrance(point.door));
  return viewport.illustration({ cameraView: camera, width, height, subject, architecture: { target } });
}

function fitText(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  while (text.length > 1 && ctx.measureText(text + '…').width > width) text = text.slice(0, -1);
  return text + '…';
}

async function planImage(plan, area, width, height) {
  const copy = svg('svg', { width, height, viewBox: focusPlanBounds(area.ring).join(' '), 'font-family': 'system-ui' });
  copy.append(...[...plan.children].filter(node => !node.matches('[data-journey-area-draft], [data-journey-playhead]')).map(node => node.cloneNode(true)));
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
  let x = left, rowY = 1020;
  for (const { color, label, type } of journeyLegend(routes, person)) {
    const width = ctx.measureText(label).width + 58;
    if (x + width > 970) { x = left; rowY += 29; }
    ctx.save();
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.beginPath();
    if (type === 'pause') {
      ctx.globalAlpha = .25;
      ctx.ellipse(x + 14, rowY, 14, 8, 0, 0, 2 * Math.PI);
      ctx.fill();
    } else {
      ctx.lineWidth = type === 'comparison' ? 3 : 5;
      if (type === 'under') ctx.setLineDash([6, 4]);
      ctx.moveTo(x, rowY); ctx.lineTo(x + 29, rowY);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#30252c'; ctx.fillText(label, x + 38, rowY + 6);
    x += width;
  }
  if (!frames.length) return canvas;

  ctx.strokeStyle = '#e5dfe5'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(987, 56); ctx.lineTo(987, 1025); ctx.stroke();
  ctx.fillStyle = '#624d66'; ctx.font = '600 29px system-ui';
  ctx.fillText('Perspective moments', right, 78);
  const row = Math.min(306, 928 / frames.length), imageH = Math.min(288, row - 14), imageW = imageH * 16 / 9;
  const imageX = 1580 - imageW / 2;
  for (const [i, { image, moment }] of frames.entries()) {
    const y = 111 + row * i, base = y + (frames.length > 3 ? 45 : 89);
    ctx.drawImage(image, imageX, y, imageW, imageH);
    ctx.fillStyle = profile.color;
    ctx.beginPath(); ctx.arc(right + 16, base, 16, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '600 19px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(String(moment.order ?? i + 1), right + 16, base + 7); ctx.textAlign = 'left';
    ctx.fillStyle = '#30252c'; ctx.font = '600 28px system-ui';
    const after = wrappedText(ctx, moment.activity, Math.min(290, imageX - right - 20), right, base + 47, 32);
    ctx.font = '20px system-ui'; ctx.fillStyle = '#645565';
    if (moment.parcelLabel) ctx.fillText(moment.parcelLabel, right, after + 30);
    wrappedText(ctx, moment.description ?? (moment.seconds ? moment.seconds + ' s pause' : 'Walking moment'),
      235, right, after + (moment.parcelLabel ? 57 : 34), 24);
  }
  return canvas;
}
