import * as THREE from 'three';
import { fitOrthographic } from './model-view.mjs';
import { journeyPeople, journeyPosition } from './journeys.mjs';
import { journeyFigure } from './people.mjs';

export const circulationAngle = new THREE.Vector3(-1, .86, 1);
const vector = ({ x, y, z }) => new THREE.Vector3(x, y, z);

export function circulationBounds(routes) {
  const points = routes.flatMap(([, route]) => route.points.map(vector));
  return points.length ? new THREE.Box3().setFromPoints(points).expandByVector(new THREE.Vector3(38, 24, 38)) : null;
}

function stroke(group, points, radius, color, order) {
  const paint = new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false });
  const spans = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), paint, points.length - 1);
  const joins = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5), paint.clone(), points.length);
  const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3(), delta = new THREE.Vector3(), midpoint = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const [i, a] of points.entries()) {
    joins.setMatrixAt(i, matrix.makeScale(radius, radius, radius).setPosition(a));
    if (i === points.length - 1) continue;
    const b = points[i + 1], length = delta.subVectors(b, a).length();
    rotation.setFromUnitVectors(up, delta.multiplyScalar(1 / length));
    midpoint.copy(a).lerp(b, .5);
    spans.setMatrixAt(i, matrix.compose(midpoint, rotation, scale.set(radius, length, radius)));
  }
  for (const mesh of [spans, joins]) {
    mesh.userData.journeyInk = true;
    mesh.renderOrder = order;
    group.add(mesh);
  }
}

export function drawCirculation(group, routes, moments, person) {
  const bounds = circulationBounds(routes);
  if (!bounds) return;
  const { x, z } = bounds.getSize(new THREE.Vector3());
  const unit = Math.max(.9, Math.min(11, Math.hypot(x, z) / 100));
  const draw = routes.map(([id, route]) => ({
    points: route.points.map(point => vector(point).add(new THREE.Vector3(0, .45, 0))),
    color: journeyPeople[id].color, width: unit * (routes.length === 1 ? .68 : { family: .67, elder: .47, solo: .26 }[id]),
  }));
  for (const { points, width } of draw) stroke(group, points, width + unit * .15, '#fff9ec', 5);
  for (const [i, { points, color, width }] of draw.entries()) stroke(group, points, width, color, 6 + i);

  const eye = circulationAngle.clone().normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(eye).normalize();
  const up = new THREE.Vector3().crossVectors(eye, right);
  const positioned = [];
  for (const [i, { point }] of moments.entries()) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff9ec';
    ctx.beginPath(); ctx.arc(32, 32, 30, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = journeyPeople[person].color;
    ctx.beginPath(); ctx.arc(32, 32, 25, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 28px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), 32, 32);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, depthWrite: false }));
    pin.renderOrder = 12;
    const origin = vector(point);
    const center = origin.clone().addScaledVector(up, unit * 1.8);
    const offset = [0, -1, 1, -2, 2].find(step => positioned.every(previous => {
      const delta = center.clone().addScaledVector(right, step * unit * 3.45).sub(previous);
      return Math.hypot(delta.dot(right), delta.dot(up)) >= unit * 3.25;
    })) ?? 0;
    pin.position.copy(center).addScaledVector(right, offset * unit * 3.45);
    positioned.push(pin.position);
    if (offset) {
      const leader = new THREE.Line(new THREE.BufferGeometry().setFromPoints([origin, pin.position]),
        new THREE.LineBasicMaterial({ color: '#fff9ec', depthTest: false, depthWrite: false }));
      leader.renderOrder = 10;
      group.add(leader);
    }
    pin.scale.setScalar(unit * 3);
    group.add(pin);
  }
}

const stopsByPerson = {
  family: ['Leave home', 'Recreation and family time', 'Finish an errand'],
  elder: ['Begin the familiar walk', 'Rest along the way', 'Return home'],
  solo: ['Arrive on the network', 'Pause to explore', 'Discover the next venue'],
};

export function journeyMoments(route, person) {
  if (!route) return [];
  const first = route.legs[0], last = route.legs.at(-1);
  const pause = route.timeline.find(phase => phase.activity === journeyPeople[person].stop.activity);
  const stops = [
    [0, first.from],
    ...(pause ? [[(pause.start + pause.end) / 2 / route.seconds, first.to]] : []),
    [1, last.to],
  ];
  return stops.map(([fraction, location]) => {
    const point = journeyPosition(route, fraction);
    const beforeTime = fraction === 0 || fraction === 1 ? fraction * route.seconds : pause.start;
    const ahead = fraction === 0 ? journeyPosition(route, Math.min(1, 14 / route.seconds)) : point;
    const before = journeyPosition(route, Math.max(0, (beforeTime - 14) / route.seconds));
    const heading = Math.hypot(ahead.x - before.x, ahead.z - before.z) > 2
      ? Math.atan2(ahead.z - before.z, ahead.x - before.x) : point.angle;
    const title = stopsByPerson[person][fraction === 0 ? 0 : fraction === 1 ? 2 : 1];
    return { point, heading, title, location, fraction };
  });
}

export function perspectiveMoment(viewport, moment, person, width = 880, height = 495) {
  const indoors = /\binterior\b/i.test(moment.location);
  const camera = new THREE.PerspectiveCamera(indoors ? 64 : 58, width / height, .24, 4600);
  const { point, heading, fraction } = moment;
  const direction = new THREE.Vector3(Math.cos(heading), 0, Math.sin(heading));
  const side = new THREE.Vector3(-direction.z, 0, direction.x);
  const target = vector(point);
  camera.position.copy(target).addScaledVector(direction, indoors ? -5.2 : -6.6).addScaledVector(side, fraction === 1 ? 1.45 : -1.25);
  camera.position.y += 1.7;
  camera.lookAt(target.clone().addScaledVector(direction, 9).addScaledVector(side, fraction === 1 ? -2 : 1.4)
    .add(new THREE.Vector3(0, indoors ? 2.4 : -.8, 0)));
  const figure = journeyFigure(person);
  figure.position.copy(target);
  figure.rotation.y = -heading;
  return viewport.captureJourney(camera, width, height, { subject: figure });
}

function fitText(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  while (text.length > 1 && ctx.measureText(text + '…').width > width) text = text.slice(0, -1);
  return text + '…';
}

export function journeyBoard(viewport, routes, person, frames, bounds) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1800, height: 1370 });
  const ctx = canvas.getContext('2d');
  const profile = journeyPeople[person];
  const left = 52, width = canvas.width - 2 * left, axonY = 169, axonHeight = 704;
  ctx.fillStyle = '#f8f5f0'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#633b59'; ctx.font = '600 22px system-ui';
  ctx.fillText('WEST VILLAGE  /  CIRCULATION STUDY', left, 55);
  ctx.font = '600 54px Georgia'; ctx.fillStyle = '#30252c'; ctx.fillText(profile.label, left, 121);
  ctx.font = '600 23px system-ui'; ctx.fillText(profile.convergence, 1210, 88);
  ctx.font = '20px system-ui'; ctx.fillText(profile.preference, 1210, 121);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 12000);
  fitOrthographic(camera, bounds, circulationAngle, width / axonHeight);
  ctx.drawImage(viewport.captureJourney(camera, width, axonHeight, { diagram: true }), left, axonY);
  ctx.font = '600 22px system-ui';
  let x = left;
  for (const [id] of routes) {
    const { color, label, convergence } = journeyPeople[id];
    ctx.fillStyle = color; ctx.fillRect(x, 904, 35, 6);
    ctx.fillStyle = '#30252c';
    const text = `${label} · ${convergence.toLowerCase()}`;
    ctx.fillText(text, x + 49, 915);
    x += ctx.measureText(text).width + 100;
  }

  const gap = 20, cardWidth = (width - (frames.length - 1) * gap) / frames.length;
  const imageHeight = 297, imageY = 952;
  for (const [i, { image, moment }] of frames.entries()) {
    x = left + i * (cardWidth + gap);
    const crop = Math.min(image.height, image.width / cardWidth * imageHeight);
    const cropWidth = crop / imageHeight * cardWidth;
    ctx.drawImage(image, (image.width - cropWidth) / 2, (image.height - crop) / 2, cropWidth, crop, x, imageY, cardWidth, imageHeight);
    ctx.fillStyle = profile.color;
    ctx.beginPath(); ctx.arc(x + 15, 1281, 15, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '600 17px system-ui'; ctx.textAlign = 'center'; ctx.fillText(String(i + 1), x + 15, 1287); ctx.textAlign = 'left';
    ctx.fillStyle = '#30252c'; ctx.font = '600 27px system-ui';
    ctx.fillText(fitText(ctx, moment.title, cardWidth - 41), x + 39, 1290);
    ctx.font = '20px system-ui'; ctx.fillStyle = '#544752';
    ctx.fillText(fitText(ctx, moment.location, cardWidth), x, 1330);
  }
  return canvas;
}
