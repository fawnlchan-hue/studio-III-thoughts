import { MathUtils, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';

export function presentationFrame(view, bounds, finish) {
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
  return { cameraView: camera, width, height, isolateCast: true,
    architecture: { target, presentation: true, whiteModel: finish === 'white-model', halfWidth, halfHeight } };
}
