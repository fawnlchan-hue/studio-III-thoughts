import { MathUtils, OrthographicCamera, PerspectiveCamera, Group, Vector3 } from 'three';
import { walkingJourneyFigure } from './people.mjs';

export function presentationFrame(view, bounds, walks, patios = []) {
  const { az, el, halfWidth, halfHeight, perspectiveDistance } = view;
  const target = new Vector3().fromArray(view.target);
  const siteDepth = bounds.getSize(new Vector3()).length() + bounds.getCenter(new Vector3()).distanceTo(target);
  const distance = perspectiveDistance ?? siteDepth;
  const camera = perspectiveDistance
    ? new PerspectiveCamera(MathUtils.radToDeg(2 * Math.atan(halfHeight / distance)), halfWidth / halfHeight, .05, distance + siteDepth)
    : new OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, .05, distance * 2.05);
  camera.position.copy(target).addScaledVector(new Vector3(
    Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)
  ), distance);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const scale = 2400 / Math.max(halfWidth, halfHeight);
  const width = Math.max(1, Math.round(halfWidth * scale)), height = Math.max(1, Math.round(halfHeight * scale));
  const subject = presentationCast(camera, walks, patios, Math.min(halfWidth, halfHeight));
  return { cameraView: camera, width, height, subject, isolateCast: true,
    architecture: { target, presentation: true, halfWidth, halfHeight } };
}

function presentationCast(camera, walks, patios, span) {
  const group = new Group();
  group.name = 'People in the presentation view';
  const positions = [];
  const viewPoint = new Vector3();
  const separation = MathUtils.clamp(span * .22, 3.8, 18);
  function inFrame(position) {
    viewPoint.set(position.x, position.y + .9, position.z).project(camera);
    return Math.abs(viewPoint.x) <= .9 && Math.abs(viewPoint.y) <= .88 && Math.abs(viewPoint.z) <= 1;
  }
  function addPerson(position, heading, person, walking) {
    const actor = walkingJourneyFigure(person);
    actor.group.position.copy(position).y += .025;
    actor.group.rotation.y = heading;
    actor.step(.35 + positions.length * .64, walking);
    group.add(actor.group);
    positions.push(position);
  }
  for (const { x, y, z, angle } of patios) {
    const position = new Vector3(x, y, z);
    if (inFrame(position)) addPerson(position, -angle, positions.length % 3 ? 'visitor' : 'elder', false);
    if (positions.length === 6) break;
  }
  for (const { points } of walks) {
    for (let i = 1; i < points.length; i++) {
      const [x, z, y] = points[i - 1], [endX, endZ, endY] = points[i];
      if (![x, z, y, endX, endZ, endY].every(Number.isFinite)) continue;
      const run = Math.hypot(endX - x, endZ - z);
      if (run < .1) continue;
      const steps = Math.max(1, Math.ceil(run / Math.min(separation, 5)));
      for (let k = 0; k < steps; k++) {
        const t = (k + .5) / steps;
        const position = new Vector3(MathUtils.lerp(x, endX, t), MathUtils.lerp(y, endY, t), MathUtils.lerp(z, endZ, t));
        if (!inFrame(position) || positions.some(other => position.distanceToSquared(other) < separation ** 2)) continue;
        const index = positions.length;
        const person = index % 5 === 0 && span >= 12 ? 'family' : index % 3 === 0 ? 'elder' : 'visitor';
        const heading = -Math.atan2(endZ - z, endX - x) + (index % 2 ? Math.PI : 0);
        addPerson(position, heading, person, true);
        if (positions.length === 18) return group;
      }
    }
  }
  return group;
}
